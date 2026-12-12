\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare v_tag uuid; v_tx uuid; v_revision bigint; response jsonb;
begin
 response:=public.create_finance_tag('27000000-0000-4000-8000-000000000001','Important');
 v_tag:=(response->>'tag_id')::uuid;
 response:=public.create_finance_tag('27000000-0000-4000-8000-000000000001','Important');
 if not (response->>'replayed')::boolean then raise exception 'Tag create replay failed'; end if;
 begin
  perform public.create_finance_tag(gen_random_uuid(),'important');
  raise exception 'Duplicate tag accepted';
 exception when unique_violation then null; end;
 select id,revision into v_tx,v_revision from public.finance_transactions where user_id=auth.uid() and status='posted' limit 1;
 response:=public.set_finance_transaction_tags('27000000-0000-4000-8000-000000000002',v_tx,v_revision,array[v_tag]);
 if (response->>'revision')::bigint<>v_revision+1 then raise exception 'Tagging revision failed'; end if;
 response:=public.set_finance_transaction_tags('27000000-0000-4000-8000-000000000002',v_tx,v_revision,array[v_tag]);
 if not (response->>'replayed')::boolean then raise exception 'Tagging replay failed'; end if;
 if (select count(*) from public.finance_transaction_tags where transaction_id=v_tx)<>1
   or not exists(select 1 from public.finance_transaction_audit where transaction_id=v_tx and revision=v_revision+1 and reason='Tags updated')
   then raise exception 'Tag link or audit missing'; end if;
 begin
  perform public.set_finance_transaction_tags(gen_random_uuid(),v_tx,v_revision,array[v_tag]);
  raise exception 'Stale tag revision accepted';
 exception when serialization_failure then null; end;
 raise notice 'Tag duplicate, replay, conflict and audit assertions passed';
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from public.finance_tags)<>0 or (select count(*) from public.finance_transaction_tags)<>0 then
  raise exception 'Foreign tag rows visible'; end if;
end $$;
rollback;
