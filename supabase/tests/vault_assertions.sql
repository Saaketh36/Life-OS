\set ON_ERROR_STOP on
insert into auth.users(id,email) values
  ('30000000-0000-4000-8000-000000000001','vault-owner-a@example.test'),
  ('30000000-0000-4000-8000-000000000002','vault-owner-b@example.test')
on conflict(id) do nothing;

-- Simulate an unrelated permissive policy on Supabase's shared Storage table.
-- Vault's restrictive guards must still enforce owner and lifecycle checks.
create policy vault_test_broad_storage_all on storage.objects for all to authenticated using(true) with check(true);
create policy vault_test_broad_storage_anon on storage.objects for all to anon using(true) with check(true);

set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',false);
select public.initialize_vault(
  encode(decode(repeat('01',16),'hex'),'base64'),
  replace(encode(decode(repeat('02',60),'hex'),'base64'),E'\n',''),
  replace(encode(decode(repeat('03',60),'hex'),'base64'),E'\n','')
);
select public.set_vault_quota(150);
select public.create_vault_folder('31000000-0000-4000-8000-000000000001',null,
  encode(decode(repeat('04',29),'hex'),'base64')) as folder_result \gset
select (:'folder_result'::jsonb->>'id') as vault_folder_id \gset

select (public.reserve_vault_entry(
  '32000000-0000-4000-8000-000000000001','33000000-0000-4000-8000-000000000001','document',3,:'vault_folder_id'::uuid,
  encode(decode(repeat('05',29),'hex'),'base64'),replace(encode(decode(repeat('06',60),'hex'),'base64'),E'\n','')
)->>'storage_key') as vault_storage_key \gset
select public.reserve_vault_entry(
  '32000000-0000-4000-8000-000000000001','33000000-0000-4000-8000-000000000001','document',3,:'vault_folder_id'::uuid,
  encode(decode(repeat('05',29),'hex'),'base64'),replace(encode(decode(repeat('06',60),'hex'),'base64'),E'\n','')) as identical_reservation_replay;

do $$
begin
  begin
    perform public.reserve_vault_entry('32000000-0000-4000-8000-000000000001','33000000-0000-4000-8000-000000000001','document',4,null,
      encode(decode(repeat('05',29),'hex'),'base64'),replace(encode(decode(repeat('06',60),'hex'),'base64'),E'\n',''));
    raise exception 'VAULT_ASSERT: changed idempotency payload was accepted';
  exception when unique_violation then
    if sqlerrm not like '%IDEMPOTENCY_CONFLICT%' then raise; end if;
  end;
  begin
    perform public.reserve_vault_entry('32000000-0000-4000-8000-000000000002','33000000-0000-4000-8000-000000000002','document',1,null,
      encode(decode(repeat('05',29),'hex'),'base64'),replace(encode(decode(repeat('06',60),'hex'),'base64'),E'\n',''));
    raise exception 'VAULT_ASSERT: over-quota reservation was accepted';
  exception when check_violation then
    if sqlerrm not like '%VAULT_QUOTA_EXCEEDED%' then raise; end if;
  end;
end $$;

-- A multipart permission probe includes framing in Content-Length and rolls back.
begin;
insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault',:'vault_storage_key',
  '{"contentLength":276,"mimetype":"application/octet-stream"}'::jsonb) returning name;
rollback;
begin;
insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault',:'vault_storage_key',
  '{"mimetype":"application/octet-stream"}'::jsonb) returning name;
rollback;

-- Pending uploads keep their active destination until finalized or cancelled.
do $$
begin
  begin
    perform public.update_vault_folder('31000000-0000-4000-8000-000000000001',1,null,
      encode(decode(repeat('04',29),'hex'),'base64'),true);
    raise exception 'VAULT_ASSERT: an upload destination was archived with a pending reservation';
  exception when foreign_key_violation then
    if sqlerrm<>'FOLDER_NOT_EMPTY' then raise; end if;
  end;
end $$;

-- Final object metadata is written by the elevated Storage service transaction.
reset role;
select set_config('request.jwt.claim.sub','',false);
select set_config('vault.storage_key',:'vault_storage_key',false);
do $$
begin
  begin
    insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault',current_setting('vault.storage_key'),
      '{"contentLength":31,"mimetype":"application/octet-stream"}'::jsonb);
    set constraints storage.lifeos_vault_check_storage_commit immediate;
    raise exception 'VAULT_ASSERT: commit accepted uploaded metadata without a stored size';
  exception when invalid_parameter_value then
    if sqlerrm<>'UPLOADED_OBJECT_METADATA_INVALID' then raise; end if;
  end;
  begin
    insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault',current_setting('vault.storage_key'),
      '{"size":32,"mimetype":"application/octet-stream"}'::jsonb);
    set constraints storage.lifeos_vault_check_storage_commit immediate;
    raise exception 'VAULT_ASSERT: commit accepted a stored size different from the reservation';
  exception when invalid_parameter_value then
    if sqlerrm<>'UPLOADED_OBJECT_SIZE_MISMATCH' then raise; end if;
  end;
end $$;
insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault',:'vault_storage_key','{"size":31,"mimetype":"application/octet-stream"}'::jsonb);
do $$
begin
  if (select accounted_bytes from public.vault_project_storage_inventory())<>31 then
    raise exception 'VAULT_ASSERT: project Storage inventory counted an uploaded pending path more than once';
  end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',false);
select public.complete_vault_entry('32000000-0000-4000-8000-000000000001');
do $$
declare v_usage jsonb;
begin
  v_usage:=public.get_vault_usage();
  if (v_usage->>'committed_bytes')::bigint<>120 or (v_usage->>'reserved_bytes')::bigint<>0 then
    raise exception 'VAULT_ASSERT: accounted usage did not move from reserved to committed exactly once';
  end if;
end $$;
select public.update_vault_entry('32000000-0000-4000-8000-000000000001',1,:'vault_folder_id'::uuid,
  encode(decode(repeat('07',40),'hex'),'base64'),replace(encode(decode(repeat('06',60),'hex'),'base64'),E'\n','')) as updated_entry;

select set_config('vault.storage_key',:'vault_storage_key',false);
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists(select 1 from public.list_vault_entries()) or exists(select 1 from public.vault_entries)
    or exists(select 1 from storage.objects where bucket_id='lifeos-vault') then
    raise exception 'VAULT_ASSERT: another owner can see private Vault data';
  end if;
end $$;
delete from storage.objects where bucket_id='lifeos-vault' and name=:'vault_storage_key';
update storage.objects set metadata='{"size":"999","mimetype":"application/octet-stream"}'::jsonb
  where bucket_id='lifeos-vault' and name=:'vault_storage_key';
do $$
begin
  begin
    insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault','foreign/unauthorized','{"size":"1"}'::jsonb);
    raise exception 'VAULT_ASSERT: broad Storage policy bypassed upload guard';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',false);
do $$
begin
  if not exists(select 1 from storage.objects where bucket_id='lifeos-vault' and name=current_setting('vault.storage_key',true)
    and metadata->>'size'='31') then
    raise exception 'VAULT_ASSERT: broad Storage policy bypassed owner/lifecycle mutation guards';
  end if;
end $$;

reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$
begin
  if exists(select 1 from storage.objects where bucket_id='lifeos-vault') then
    raise exception 'VAULT_ASSERT: anonymous caller can see private Vault objects';
  end if;
end $$;
delete from storage.objects where bucket_id='lifeos-vault' and name=current_setting('vault.storage_key',true);
update storage.objects set metadata='{"size":"999"}'::jsonb
  where bucket_id='lifeos-vault' and name=current_setting('vault.storage_key',true);
do $$
begin
  begin
    insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault','anonymous/unauthorized','{"size":"1"}'::jsonb);
    raise exception 'VAULT_ASSERT: broad anonymous Storage policy bypassed upload guard';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000001',false);
do $$
begin
  if not exists(select 1 from storage.objects where bucket_id='lifeos-vault' and name=current_setting('vault.storage_key',true)
    and metadata->>'size'='31') then
    raise exception 'VAULT_ASSERT: anonymous broad Storage policy bypassed restrictive guards';
  end if;
end $$;

select public.begin_delete_vault_entry('32000000-0000-4000-8000-000000000001',2);
do $$
declare v_item jsonb; v_found boolean:=false;
begin
  for v_item in select * from public.reconcile_vault_uploads() loop
    if v_item->>'entry_id'='32000000-0000-4000-8000-000000000001' and v_item->>'operation'='entry_delete' then
      if v_item->>'storage_key'<>current_setting('vault.storage_key',true) then raise exception 'VAULT_ASSERT: reconciliation returned an unexpected owner path'; end if;
      delete from storage.objects where bucket_id='lifeos-vault' and name=v_item->>'storage_key';
      perform public.finish_delete_vault_entry((v_item->>'entry_id')::uuid);
      v_found:=true;
    end if;
  end loop;
  if not v_found then raise exception 'VAULT_ASSERT: interrupted entry deletion was not reconciled'; end if;
end $$;
do $$
declare v_usage jsonb;
begin
  v_usage:=public.get_vault_usage();
  if (v_usage->>'committed_bytes')::bigint<>0 or (v_usage->>'reserved_bytes')::bigint<>0 then
    raise exception 'VAULT_ASSERT: delete did not release accounted usage';
  end if;
end $$;

select public.set_vault_quota(500);
select (public.reserve_vault_entry(
  '32000000-0000-4000-8000-000000000004','33000000-0000-4000-8000-000000000004','note',5,null,
  encode(decode(repeat('0a',29),'hex'),'base64'),replace(encode(decode(repeat('0b',60),'hex'),'base64'),E'\n',''))->>'storage_key') as original_note_key \gset
insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault',:'original_note_key','{"size":"33","mimetype":"application/octet-stream"}'::jsonb);
select public.complete_vault_entry('32000000-0000-4000-8000-000000000004');
do $$
begin
  begin
    perform public.reserve_vault_note_revision('32000000-0000-4000-8000-000000000006','33000000-0000-4000-8000-000000000006',
      '32000000-0000-4000-8000-000000000004',2,7,null,encode(decode(repeat('0c',29),'hex'),'base64'),replace(encode(decode(repeat('0d',60),'hex'),'base64'),E'\n',''));
    raise exception 'VAULT_ASSERT: stale note revision was accepted';
  exception when serialization_failure then null;
  end;
end $$;
select (public.reserve_vault_note_revision('32000000-0000-4000-8000-000000000005','33000000-0000-4000-8000-000000000005',
  '32000000-0000-4000-8000-000000000004',1,7,null,encode(decode(repeat('0e',29),'hex'),'base64'),replace(encode(decode(repeat('0f',60),'hex'),'base64'),E'\n',''))->>'storage_key') as revised_note_key \gset
insert into storage.objects(bucket_id,name,metadata) values('lifeos-vault',:'revised_note_key','{"size":"35","mimetype":"application/octet-stream"}'::jsonb);
select public.complete_vault_entry('32000000-0000-4000-8000-000000000005');
do $$
declare v_item jsonb; v_found boolean:=false; v_usage jsonb;
begin
  if not exists(select 1 from public.vault_entries where id='32000000-0000-4000-8000-000000000004' and state='deleting')
    or not exists(select 1 from public.vault_entries where id='32000000-0000-4000-8000-000000000005' and state='active') then
    raise exception 'VAULT_ASSERT: note revision did not atomically replace the active row';
  end if;
  for v_item in select * from public.reconcile_vault_uploads() loop
    if v_item->>'entry_id'='32000000-0000-4000-8000-000000000004' and v_item->>'operation'='entry_delete' then
      delete from storage.objects where bucket_id='lifeos-vault' and name=v_item->>'storage_key';
      perform public.finish_delete_vault_entry((v_item->>'entry_id')::uuid);
      v_found:=true;
    end if;
  end loop;
  if not v_found then raise exception 'VAULT_ASSERT: replaced note cleanup was not recoverable'; end if;
  v_usage:=public.get_vault_usage();
  if (v_usage->>'committed_bytes')::bigint<>124 then raise exception 'VAULT_ASSERT: note replacement quota was not reconciled'; end if;
end $$;

select public.reserve_vault_entry(
  '32000000-0000-4000-8000-000000000003','33000000-0000-4000-8000-000000000003','note',1,null,
  encode(decode(repeat('08',29),'hex'),'base64'),replace(encode(decode(repeat('09',60),'hex'),'base64'),E'\n',''));
select public.cancel_vault_upload('32000000-0000-4000-8000-000000000003');
do $$
declare v_usage jsonb;
begin
  v_usage:=public.get_vault_usage();
  if (v_usage->>'reserved_bytes')::bigint<>0 then raise exception 'VAULT_ASSERT: cancelled reservation remained charged'; end if;
end $$;

reset role;
begin;
insert into auth.users(id,email) values('30000000-0000-4000-8000-000000000099','vault-limits@example.invalid');
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000099',true);
select public.initialize_vault(encode(decode(repeat('01',16),'hex'),'base64'),
  replace(encode(decode(repeat('02',60),'hex'),'base64'),E'\n',''),replace(encode(decode(repeat('03',60),'hex'),'base64'),E'\n',''));
insert into public.vault_folders(id,user_id,encrypted_name,archived_at)
  select ('34000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,auth.uid(),decode(repeat('04',29),'hex'),now()
  from generate_series(1,500) n;
insert into public.vault_entries(id,user_id,kind,object_key,plaintext_bytes,ciphertext_bytes,accounted_bytes,encrypted_metadata,wrapped_data_key)
  select ids.id,auth.uid(),'note',auth.uid()::text||'/'||ids.id,1,29,118,decode(repeat('06',29),'hex'),decode(repeat('07',60),'hex')
  from generate_series(1,1000) n cross join lateral (select ('35000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid id) ids;
set local role authenticated;
do $$
declare v_meta text:=encode(decode(repeat('06',29),'hex'),'base64');
  v_wrap text:=replace(encode(decode(repeat('07',60),'hex'),'base64'),E'\n',''); v_result jsonb;
begin
  begin
    perform public.create_vault_folder('34000000-0000-4000-8000-000000000501',null,v_meta);
    raise exception 'VAULT_ASSERT: folder creation exceeded backup capacity';
  exception when check_violation then if sqlerrm<>'VAULT_FOLDER_LIMIT' then raise; end if;
  end;
  begin
    perform public.reserve_vault_entry('35000000-0000-4000-8000-000000001001','35000000-0000-4000-8000-000000001001','note',1,null,v_meta,v_wrap);
    raise exception 'VAULT_ASSERT: new item reservation exceeded backup capacity';
  exception when check_violation then if sqlerrm<>'VAULT_ENTRY_LIMIT' then raise; end if;
  end;
  v_result:=public.reserve_vault_note_revision('35000000-0000-4000-8000-000000001001','35000000-0000-4000-8000-000000001001',
    '35000000-0000-4000-8000-000000000001',1,1,null,v_meta,v_wrap);
  if v_result->>'state'<>'pending' or v_result->>'replacement'<>'true' then
    raise exception 'VAULT_ASSERT: a note replacement could not reuse its active slot';
  end if;
  if (select count(*) from public.list_vault_entries())<>1000 or (select count(*) from public.list_vault_folders())<>500 then
    raise exception 'VAULT_ASSERT: the inventory was not preserved at capacity';
  end if;
end $$;
rollback;

do $$
declare v_count integer;
begin
  select count(*) into v_count from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('vault_key_envelopes','vault_settings','vault_usage','vault_folders','vault_entries','vault_upload_reservations','vault_audit') and c.relrowsecurity;
  if v_count<>7 then raise exception 'VAULT_ASSERT: not all vault tables enforce RLS'; end if;
  if has_function_privilege('anon','public.initialize_vault(text,text,text)','execute') then raise exception 'VAULT_ASSERT: anon can initialize a vault'; end if;
  if not has_function_privilege('authenticated','public.reserve_vault_entry(uuid,uuid,text,bigint,uuid,text,text)','execute') then raise exception 'VAULT_ASSERT: authenticated cannot execute the reservation RPC'; end if;
  if not has_function_privilege('authenticated','public.reserve_vault_note_revision(uuid,uuid,uuid,bigint,bigint,uuid,text,text)','execute') then raise exception 'VAULT_ASSERT: authenticated cannot execute the note revision RPC'; end if;
  if has_table_privilege('authenticated','public.vault_entries','insert') or has_table_privilege('authenticated','public.vault_entries','update') or has_table_privilege('authenticated','public.vault_entries','delete') then
    raise exception 'VAULT_ASSERT: authenticated received direct vault write privileges'; end if;
  if (select publicflag from (select public as publicflag from storage.buckets where id='lifeos-vault') b) then raise exception 'VAULT_ASSERT: vault bucket is public'; end if;
  if (select file_size_limit from storage.buckets where id='lifeos-vault')<>10000028 then raise exception 'VAULT_ASSERT: ciphertext file limit mismatch'; end if;
end $$;
select 'PASS: Vault RLS, RPC permissions, Storage permission probes and commit guards, quota, inventory bounds, object ownership and deletion lifecycle';
