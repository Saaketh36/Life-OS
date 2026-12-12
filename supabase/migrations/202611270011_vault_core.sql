-- Additive LifeOS Vault v1 schema. No plaintext document metadata is stored.
-- The application limits encrypted payloads to 10,000,028 bytes and the private
-- bucket is constrained to ciphertext-only MIME. Do not apply to production
-- until the owner approves deployment and quota preflight passes.

do $bucket$
declare v_bucket record;
begin
  select b.name,b.public,b.file_size_limit,b.allowed_mime_types,
    coalesce(to_jsonb(b)->>'versioning_status','DISABLED') as versioning_status into v_bucket
  from storage.buckets b where b.id='lifeos-vault';
  if found then
    if v_bucket.name is distinct from 'lifeos-vault' or v_bucket.public is distinct from false
      or v_bucket.file_size_limit is distinct from 10000028 or v_bucket.versioning_status<>'DISABLED'
      or v_bucket.allowed_mime_types is distinct from array['application/octet-stream']::text[] then
      raise exception 'VAULT_BUCKET_CONFIGURATION_CONFLICT';
    end if;
  else
    insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values('lifeos-vault','lifeos-vault',false,10000028,array['application/octet-stream']::text[]);
  end if;
end
$bucket$;

create table if not exists public.vault_key_envelopes (
  user_id uuid primary key references auth.users(id) on delete restrict,
  crypto_version smallint not null default 1 check(crypto_version=1),
  kdf text not null default 'pbkdf2-sha256' check(kdf='pbkdf2-sha256'),
  kdf_iterations integer not null default 600000 check(kdf_iterations=600000),
  salt bytea not null check(octet_length(salt)=16),
  passphrase_wrap bytea not null check(octet_length(passphrase_wrap)=60),
  recovery_wrap bytea not null check(octet_length(recovery_wrap)=60),
  revision bigint not null default 1 check(revision>0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.vault_settings (
  user_id uuid primary key references auth.users(id) on delete restrict,
  quota_bytes bigint not null default 800000000 check(quota_bytes between 1 and 800000000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.vault_usage (
  user_id uuid primary key references auth.users(id) on delete restrict,
  committed_bytes bigint not null default 0 check(committed_bytes>=0),
  reserved_bytes bigint not null default 0 check(reserved_bytes>=0), updated_at timestamptz not null default now()
);
create table if not exists public.vault_folders (
  id uuid not null, user_id uuid not null references auth.users(id) on delete restrict,
  parent_id uuid, encrypted_name bytea not null check(octet_length(encrypted_name) between 29 and 16412),
  revision bigint not null default 1 check(revision>0), archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key(user_id,id), foreign key(user_id,parent_id) references public.vault_folders(user_id,id) on delete restrict,
  check(parent_id is null or parent_id<>id)
);
create table if not exists public.vault_entries (
  id uuid not null, user_id uuid not null references auth.users(id) on delete restrict,
  folder_id uuid, kind text not null check(kind in ('document','note')),
  object_key text not null unique, plaintext_bytes bigint not null check(plaintext_bytes between 1 and 10000000),
  ciphertext_bytes bigint not null check(ciphertext_bytes=plaintext_bytes+28),
  accounted_bytes bigint not null check(accounted_bytes>=ciphertext_bytes+89),
  encrypted_metadata bytea not null check(octet_length(encrypted_metadata) between 29 and 16412),
  wrapped_data_key bytea not null check(octet_length(wrapped_data_key)=60),
  state text not null default 'active' check(state in ('active','deleting')),
  revision bigint not null default 1 check(revision>0), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key(user_id,id), foreign key(user_id,folder_id) references public.vault_folders(user_id,id) on delete restrict
);
create table if not exists public.vault_upload_reservations (
  id uuid primary key, user_id uuid not null references auth.users(id) on delete restrict,
  operation_id uuid not null, request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'), object_key text not null unique,
  folder_id uuid, kind text not null check(kind in ('document','note')),
  plaintext_bytes bigint not null check(plaintext_bytes between 1 and 10000000),
  ciphertext_bytes bigint not null check(ciphertext_bytes=plaintext_bytes+28),
  accounted_bytes bigint not null check(accounted_bytes>=ciphertext_bytes+89),
  encrypted_metadata bytea not null check(octet_length(encrypted_metadata) between 29 and 16412),
  wrapped_data_key bytea not null check(octet_length(wrapped_data_key)=60),
  replaces_entry_id uuid, replaces_revision bigint,
  state text not null default 'pending' check(state in ('pending','complete','deleting','cancelled')),
  expires_at timestamptz not null default(now()+interval '30 minutes'), created_at timestamptz not null default now(), completed_at timestamptz,
  unique(user_id,operation_id), foreign key(user_id,folder_id) references public.vault_folders(user_id,id) on delete restrict,
  -- Keep the replaced UUID as an idempotency/audit reference after the old row is purged.
  check((replaces_entry_id is null and replaces_revision is null) or
    (kind='note' and replaces_entry_id is not null and replaces_revision is not null and replaces_revision>0))
);
create table if not exists public.vault_audit (
  id bigint generated always as identity primary key, user_id uuid not null references auth.users(id) on delete restrict,
  entry_id uuid, event text not null check(event in ('vault_initialized','entry_created','entry_updated','entry_deleted','folder_created','folder_updated','quota_changed','key_rotated')),
  created_at timestamptz not null default now()
);

create index if not exists vault_entries_owner_state_updated_idx on public.vault_entries(user_id,state,updated_at desc);
create index if not exists vault_reservations_owner_state_expiry_idx on public.vault_upload_reservations(user_id,state,expires_at);
create unique index if not exists vault_note_replacement_pending_idx on public.vault_upload_reservations(user_id,replaces_entry_id)
  where replaces_entry_id is not null and state in ('pending','deleting');
create index if not exists vault_storage_pending_paths_idx on public.vault_upload_reservations(object_key) where state='pending';
create index if not exists vault_folders_owner_parent_idx on public.vault_folders(user_id,parent_id,archived_at);
create index if not exists vault_audit_owner_created_idx on public.vault_audit(user_id,created_at desc);

alter table public.vault_key_envelopes enable row level security;
alter table public.vault_settings enable row level security;
alter table public.vault_usage enable row level security;
alter table public.vault_folders enable row level security;
alter table public.vault_entries enable row level security;
alter table public.vault_upload_reservations enable row level security;
alter table public.vault_audit enable row level security;

drop policy if exists vault_key_envelopes_owner_read on public.vault_key_envelopes;
create policy vault_key_envelopes_owner_read on public.vault_key_envelopes for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists vault_settings_owner_read on public.vault_settings;
create policy vault_settings_owner_read on public.vault_settings for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists vault_usage_owner_read on public.vault_usage;
create policy vault_usage_owner_read on public.vault_usage for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists vault_folders_owner_read on public.vault_folders;
create policy vault_folders_owner_read on public.vault_folders for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists vault_entries_owner_read on public.vault_entries;
create policy vault_entries_owner_read on public.vault_entries for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists vault_reservations_owner_read on public.vault_upload_reservations;
create policy vault_reservations_owner_read on public.vault_upload_reservations for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists vault_audit_owner_read on public.vault_audit;
create policy vault_audit_owner_read on public.vault_audit for select to authenticated using(user_id=(select auth.uid()));

revoke all on public.vault_key_envelopes,public.vault_settings,public.vault_usage,public.vault_folders,
  public.vault_entries,public.vault_upload_reservations,public.vault_audit from public,anon,authenticated;
grant select on public.vault_key_envelopes,public.vault_settings,public.vault_usage,public.vault_folders,
  public.vault_entries,public.vault_upload_reservations,public.vault_audit to authenticated;

create or replace function public.vault_storage_can_upload(p_bucket text,p_name text,p_metadata jsonb)
returns boolean language sql stable security definer set search_path='' as $$
  -- The authorization probe may include multipart framing in contentLength.
  -- Check only finalized size; the deferred trigger requires it at commit.
  select auth.uid() is not null and p_bucket='lifeos-vault'
    and exists(select 1 from public.vault_upload_reservations r where r.user_id=auth.uid() and r.object_key=p_name
      and r.state='pending' and r.expires_at>now() and case
        when p_metadata->>'size' is null then true
        when p_metadata->>'size' ~ '^[0-9]{1,12}$' then
          r.ciphertext_bytes=(p_metadata->>'size')::bigint
        else false end)
$$;
create or replace function public.vault_storage_can_read(p_bucket text,p_name text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and p_bucket='lifeos-vault' and (
    exists(select 1 from public.vault_entries e where e.user_id=auth.uid() and e.object_key=p_name and e.state in ('active','deleting')) or
    exists(select 1 from public.vault_upload_reservations r where r.user_id=auth.uid() and r.object_key=p_name
      and (r.state='deleting' or (r.state='pending' and r.expires_at>now()))))
$$;
create or replace function public.vault_storage_can_delete(p_bucket text,p_name text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and p_bucket='lifeos-vault' and (
    exists(select 1 from public.vault_entries e where e.user_id=auth.uid() and e.object_key=p_name and e.state='deleting') or
    exists(select 1 from public.vault_upload_reservations r where r.user_id=auth.uid() and r.object_key=p_name and r.state='deleting'))
$$;
revoke all on function public.vault_storage_can_upload(text,text,jsonb),public.vault_storage_can_read(text,text),public.vault_storage_can_delete(text,text) from public,anon;
grant execute on function public.vault_storage_can_upload(text,text,jsonb),public.vault_storage_can_read(text,text),public.vault_storage_can_delete(text,text) to authenticated;

create or replace function public.vault_project_storage_inventory()
returns table(unverifiable_objects bigint,accounted_bytes numeric) language sql stable set search_path='' as $$
  -- Count each path once in one snapshot: either a stored object or an
  -- outstanding reservation for its physical bytes.
  select actual.unverifiable_objects,actual.object_bytes+outstanding.reserved_bytes
  from (select count(*) filter(where coalesce(metadata->>'size','') !~ '^[0-9]{1,12}$') as unverifiable_objects,
      coalesce(sum(case when coalesce(metadata->>'size','') ~ '^[0-9]{1,12}$' then (metadata->>'size')::bigint else 0 end),0) as object_bytes
    from storage.objects) actual
  cross join (select coalesce(sum(r.ciphertext_bytes),0) as reserved_bytes from public.vault_upload_reservations r
    where r.state='pending' and not exists(select 1 from storage.objects o where o.bucket_id='lifeos-vault' and o.name=r.object_key)) outstanding
$$;
revoke all on function public.vault_project_storage_inventory() from public,anon,authenticated;

create or replace function public.vault_check_storage_commit()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_res public.vault_upload_reservations%rowtype; v_accounted numeric; v_bad bigint;
begin
  if tg_op='UPDATE' then
    if old.bucket_id is distinct from new.bucket_id or old.name is distinct from new.name
      or old.metadata is distinct from new.metadata
      or (to_jsonb(old)->>'version') is distinct from (to_jsonb(new)->>'version') then
      raise exception using errcode='55000',message='VAULT_STORAGE_OBJECT_IS_IMMUTABLE';
    end if;
    return new;
  end if;

  -- Supabase rolls back its caller permission probes and can finalize through
  -- a privileged role. Validate the actual insert here, under the same locks
  -- as completion and cancellation, before the Storage row can commit.
  perform pg_advisory_xact_lock(178055,11);
  select * into v_res from public.vault_upload_reservations where object_key=new.name for update;
  if not found or v_res.state<>'pending' or v_res.expires_at<=clock_timestamp() then
    raise exception using errcode='55000',message='UPLOAD_RESERVATION_CLOSED';
  end if;
  if coalesce(new.metadata->>'size','') !~ '^[0-9]{1,12}$'
    or (new.metadata->>'mimetype') is distinct from 'application/octet-stream' then
    raise exception using errcode='22023',message='UPLOADED_OBJECT_METADATA_INVALID';
  end if;
  if (new.metadata->>'size')::bigint<>v_res.ciphertext_bytes then
    raise exception using errcode='22023',message='UPLOADED_OBJECT_SIZE_MISMATCH';
  end if;
  select unverifiable_objects,accounted_bytes into v_bad,v_accounted from public.vault_project_storage_inventory();
  if v_bad>0 then raise exception using errcode='55000',message='STORAGE_USAGE_UNVERIFIABLE'; end if;
  if v_accounted>800000000 then raise exception using errcode='23514',message='PROJECT_STORAGE_HEADROOM'; end if;
  return new;
end $$;
revoke all on function public.vault_check_storage_commit() from public,anon,authenticated;

create constraint trigger lifeos_vault_check_storage_commit after insert or update on storage.objects
  deferrable initially deferred for each row when(new.bucket_id='lifeos-vault')
  execute function public.vault_check_storage_commit();

drop policy if exists lifeos_vault_insert_reserved_object on storage.objects;
create policy lifeos_vault_insert_reserved_object on storage.objects for insert to authenticated
  with check(bucket_id='lifeos-vault' and public.vault_storage_can_upload(bucket_id,name,metadata));
drop policy if exists lifeos_vault_read_committed_object on storage.objects;
-- A caller INSERT RETURNING probe also needs SELECT on its owner-scoped path.
create policy lifeos_vault_read_committed_object on storage.objects for select to authenticated
  using(bucket_id='lifeos-vault' and public.vault_storage_can_read(bucket_id,name));
drop policy if exists lifeos_vault_delete_marked_object on storage.objects;
create policy lifeos_vault_delete_marked_object on storage.objects for delete to authenticated
  using(bucket_id='lifeos-vault' and public.vault_storage_can_delete(bucket_id,name));

-- PostgreSQL combines applicable permissive policies with OR. These guards
-- constrain this bucket even if another Storage policy is broad, while leaving
-- all other buckets untouched. Client-side replacement/update is intentionally
-- disallowed; Vault data is changed only through the reservation lifecycle.
drop policy if exists lifeos_vault_guard_insert on storage.objects;
create policy lifeos_vault_guard_insert on storage.objects as restrictive for insert to authenticated
  with check(bucket_id is distinct from 'lifeos-vault' or public.vault_storage_can_upload(bucket_id,name,metadata));
drop policy if exists lifeos_vault_guard_select on storage.objects;
create policy lifeos_vault_guard_select on storage.objects as restrictive for select to authenticated
  using(bucket_id is distinct from 'lifeos-vault' or public.vault_storage_can_read(bucket_id,name));
drop policy if exists lifeos_vault_guard_update on storage.objects;
create policy lifeos_vault_guard_update on storage.objects as restrictive for update to authenticated
  using(bucket_id is distinct from 'lifeos-vault')
  with check(bucket_id is distinct from 'lifeos-vault');
drop policy if exists lifeos_vault_guard_delete on storage.objects;
create policy lifeos_vault_guard_delete on storage.objects as restrictive for delete to authenticated
  using(bucket_id is distinct from 'lifeos-vault' or public.vault_storage_can_delete(bucket_id,name));

-- An unrelated policy may also target the anonymous role. Its guard denies
-- every direct operation on this private bucket without exposing the helper
-- routines to unauthenticated callers.
drop policy if exists lifeos_vault_guard_anon_insert on storage.objects;
create policy lifeos_vault_guard_anon_insert on storage.objects as restrictive for insert to anon
  with check(bucket_id is distinct from 'lifeos-vault');
drop policy if exists lifeos_vault_guard_anon_select on storage.objects;
create policy lifeos_vault_guard_anon_select on storage.objects as restrictive for select to anon
  using(bucket_id is distinct from 'lifeos-vault');
drop policy if exists lifeos_vault_guard_anon_update on storage.objects;
create policy lifeos_vault_guard_anon_update on storage.objects as restrictive for update to anon
  using(bucket_id is distinct from 'lifeos-vault')
  with check(bucket_id is distinct from 'lifeos-vault');
drop policy if exists lifeos_vault_guard_anon_delete on storage.objects;
create policy lifeos_vault_guard_anon_delete on storage.objects as restrictive for delete to anon
  using(bucket_id is distinct from 'lifeos-vault');

create or replace function public.initialize_vault(p_salt text,p_passphrase_wrap text,p_recovery_wrap text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_salt bytea; v_pass bytea; v_recovery bytea;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_salt is null or p_passphrase_wrap is null or p_recovery_wrap is null or p_salt !~ '^[A-Za-z0-9+/]{22}==$' or p_passphrase_wrap !~ '^[A-Za-z0-9+/]{80}$' or p_recovery_wrap !~ '^[A-Za-z0-9+/]{80}$' then
    raise exception using errcode='22023',message='INVALID_VAULT_ENVELOPE'; end if;
  v_salt:=decode(p_salt,'base64'); v_pass:=decode(p_passphrase_wrap,'base64'); v_recovery:=decode(p_recovery_wrap,'base64');
  if octet_length(v_salt)<>16 or octet_length(v_pass)<>60 or octet_length(v_recovery)<>60 then raise exception using errcode='22023',message='INVALID_VAULT_ENVELOPE'; end if;
  insert into public.vault_settings(user_id) values(v_user) on conflict(user_id) do nothing;
  insert into public.vault_usage(user_id) values(v_user) on conflict(user_id) do nothing;
  insert into public.vault_key_envelopes(user_id,salt,passphrase_wrap,recovery_wrap) values(v_user,v_salt,v_pass,v_recovery) on conflict(user_id) do nothing;
  if not found then raise exception using errcode='23505',message='VAULT_ALREADY_INITIALIZED'; end if;
  insert into public.vault_audit(user_id,event) values(v_user,'vault_initialized');
  return jsonb_build_object('revision',1,'crypto_version',1,'kdf','pbkdf2-sha256','iterations',600000);
end $$;

create or replace function public.get_vault_envelope()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('version',crypto_version,'kdf',kdf,'iterations',kdf_iterations,'salt',replace(encode(salt,'base64'),E'\n',''),
    'passphraseWrap',replace(encode(passphrase_wrap,'base64'),E'\n',''),'recoveryWrap',replace(encode(recovery_wrap,'base64'),E'\n',''),'revision',revision)
  from public.vault_key_envelopes where user_id=auth.uid()
$$;

create or replace function public.update_vault_envelope(p_expected_revision bigint,p_salt text,p_passphrase_wrap text,p_recovery_wrap text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_key_envelopes%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_expected_revision is null or p_salt is null or p_passphrase_wrap is null or p_recovery_wrap is null or p_salt !~ '^[A-Za-z0-9+/]{22}==$' or p_passphrase_wrap !~ '^[A-Za-z0-9+/]{80}$' or p_recovery_wrap !~ '^[A-Za-z0-9+/]{80}$' then raise exception using errcode='22023',message='INVALID_VAULT_ENVELOPE'; end if;
  select * into v_row from public.vault_key_envelopes where user_id=v_user for update;
  if not found then raise exception using errcode='P0002',message='VAULT_NOT_INITIALIZED'; end if;
  if v_row.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  update public.vault_key_envelopes set salt=decode(p_salt,'base64'),passphrase_wrap=decode(p_passphrase_wrap,'base64'),recovery_wrap=decode(p_recovery_wrap,'base64'),revision=revision+1,updated_at=now() where user_id=v_user;
  insert into public.vault_audit(user_id,event) values(v_user,'key_rotated');
  return jsonb_build_object('revision',v_row.revision+1);
end $$;

create or replace function public.get_vault_usage()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_settings public.vault_settings%rowtype; v_usage public.vault_usage%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  select * into v_settings from public.vault_settings where user_id=v_user;
  select * into v_usage from public.vault_usage where user_id=v_user;
  if not found or v_settings.user_id is null then return jsonb_build_object('configured',false); end if;
  return jsonb_build_object('configured',true,'quota_bytes',v_settings.quota_bytes,'committed_bytes',v_usage.committed_bytes,
    'reserved_bytes',v_usage.reserved_bytes,'available_bytes',greatest(0,v_settings.quota_bytes-v_usage.committed_bytes-v_usage.reserved_bytes));
end $$;

create or replace function public.set_vault_quota(p_quota_bytes bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_usage public.vault_usage%rowtype; v_settings public.vault_settings%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_quota_bytes is null or p_quota_bytes not between 1 and 800000000 then raise exception using errcode='22023',message='INVALID_VAULT_QUOTA'; end if;
  select * into v_settings from public.vault_settings where user_id=v_user for update;
  if not found then raise exception using errcode='P0002',message='VAULT_NOT_INITIALIZED'; end if;
  select * into v_usage from public.vault_usage where user_id=v_user for update;
  if v_usage.committed_bytes+v_usage.reserved_bytes>p_quota_bytes then raise exception using errcode='23514',message='QUOTA_BELOW_USAGE'; end if;
  update public.vault_settings set quota_bytes=p_quota_bytes,updated_at=now() where user_id=v_user;
  insert into public.vault_audit(user_id,event) values(v_user,'quota_changed'); return jsonb_build_object('quota_bytes',p_quota_bytes);
end $$;

create or replace function public.create_vault_folder(p_folder_id uuid,p_parent_id uuid,p_encrypted_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_name bytea;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_folder_id is null or p_encrypted_name is null or p_encrypted_name !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  v_name:=decode(p_encrypted_name,'base64'); if octet_length(v_name) not between 29 and 16412 then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  if not exists(select 1 from public.vault_key_envelopes where user_id=v_user) then raise exception using errcode='P0002',message='VAULT_NOT_INITIALIZED'; end if;
  perform pg_advisory_xact_lock(178055,11);
  if p_parent_id is not null and not exists(select 1 from public.vault_folders where user_id=v_user and id=p_parent_id and archived_at is null) then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  if (select count(*) from public.vault_folders where user_id=v_user)>=500 then raise exception using errcode='23514',message='VAULT_FOLDER_LIMIT'; end if;
  insert into public.vault_folders(id,user_id,parent_id,encrypted_name) values(p_folder_id,v_user,p_parent_id,v_name);
  insert into public.vault_audit(user_id,event) values(v_user,'folder_created'); return jsonb_build_object('id',p_folder_id,'revision',1);
end $$;

create or replace function public.update_vault_folder(p_folder_id uuid,p_expected_revision bigint,p_parent_id uuid,p_encrypted_name text,p_archived boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_folders%rowtype; v_name bytea;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_expected_revision is null or p_archived is null or p_encrypted_name is null or p_encrypted_name !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  v_name:=decode(p_encrypted_name,'base64'); if octet_length(v_name) not between 29 and 16412 or p_parent_id=p_folder_id then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  -- Serialize parent changes and placement checks with other Vault mutations.
  perform pg_advisory_xact_lock(178055,11);
  select * into v_row from public.vault_folders where user_id=v_user and id=p_folder_id for update;
  if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
  if v_row.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  if p_parent_id is not null and not exists(select 1 from public.vault_folders where user_id=v_user and id=p_parent_id and archived_at is null) then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  if p_archived and (exists(select 1 from public.vault_entries where user_id=v_user and folder_id=p_folder_id and state='active')
    or exists(select 1 from public.vault_upload_reservations where user_id=v_user and folder_id=p_folder_id and state='pending')
    or exists(select 1 from public.vault_folders where user_id=v_user and parent_id=p_folder_id and archived_at is null)) then raise exception using errcode='23503',message='FOLDER_NOT_EMPTY'; end if;
  if p_parent_id is not null and exists(with recursive descendants(id) as (
      select p_folder_id union select f.id from public.vault_folders f join descendants d on f.parent_id=d.id where f.user_id=v_user
    ) select 1 from descendants where id=p_parent_id) then raise exception using errcode='22023',message='FOLDER_CYCLE'; end if;
  update public.vault_folders set parent_id=p_parent_id,encrypted_name=v_name,archived_at=case when p_archived then coalesce(archived_at,now()) else null end,revision=revision+1,updated_at=now() where user_id=v_user and id=p_folder_id;
  insert into public.vault_audit(user_id,event) values(v_user,'folder_updated'); return jsonb_build_object('id',p_folder_id,'revision',v_row.revision+1);
end $$;

create or replace function public.list_vault_folders()
returns setof jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',id,'parent_id',parent_id,'encrypted_name',replace(encode(encrypted_name,'base64'),E'\n',''),'revision',revision,'archived',archived_at is not null)
  from public.vault_folders where user_id=auth.uid() order by created_at,id
$$;

create or replace function private.reserve_vault_entry_core(p_entry_id uuid,p_operation_id uuid,p_kind text,p_plaintext_bytes bigint,
  p_folder_id uuid,p_encrypted_metadata text,p_wrapped_data_key text,p_replaces_entry_id uuid,p_replaces_revision bigint)
returns jsonb language plpgsql set search_path='' as $$
declare
  v_user uuid:=auth.uid(); v_meta bytea; v_key bytea; v_cipher bigint; v_accounted bigint; v_hash text;
  v_old public.vault_upload_reservations%rowtype; v_quota public.vault_settings%rowtype; v_usage public.vault_usage%rowtype;
  v_accounted_global numeric; v_bad bigint; v_path text; v_new public.vault_upload_reservations%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_entry_id is null or p_operation_id is null or p_kind is null or p_kind not in ('document','note') or p_plaintext_bytes is null or p_plaintext_bytes not between 1 and 10000000
    or p_encrypted_metadata is null or p_encrypted_metadata !~ '^[A-Za-z0-9+/]+={0,2}$' or p_wrapped_data_key is null or p_wrapped_data_key !~ '^[A-Za-z0-9+/]{80}$' then raise exception using errcode='22023',message='INVALID_VAULT_UPLOAD'; end if;
  v_meta:=decode(p_encrypted_metadata,'base64'); v_key:=decode(p_wrapped_data_key,'base64');
  if octet_length(v_meta) not between 29 and 16412 or octet_length(v_key)<>60 then raise exception using errcode='22023',message='INVALID_VAULT_UPLOAD'; end if;
  if not exists(select 1 from public.vault_key_envelopes where user_id=v_user) then raise exception using errcode='P0002',message='VAULT_NOT_INITIALIZED'; end if;
  perform pg_advisory_xact_lock(178055,11);
  v_cipher:=p_plaintext_bytes+28; v_accounted:=v_cipher+octet_length(v_meta)+octet_length(v_key);
  v_hash:=encode(extensions.digest(convert_to(jsonb_build_array(p_entry_id,p_kind,p_plaintext_bytes,p_folder_id,p_encrypted_metadata,
    p_wrapped_data_key,p_replaces_entry_id,p_replaces_revision)::text,'utf8'),'sha256'),'hex');
  insert into public.vault_settings(user_id) values(v_user) on conflict(user_id) do nothing;
  insert into public.vault_usage(user_id) values(v_user) on conflict(user_id) do nothing;
  select * into v_old from public.vault_upload_reservations where user_id=v_user and operation_id=p_operation_id for update;
  if found then
    if v_old.request_hash<>v_hash or v_old.id<>p_entry_id then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
    if v_old.state in ('pending','complete') then return jsonb_build_object('entry_id',v_old.id,'storage_key',v_old.object_key,'ciphertext_bytes',v_old.ciphertext_bytes,'state',v_old.state,'replayed',true); end if;
    raise exception using errcode='55000',message='UPLOAD_RESERVATION_CLOSED';
  end if;
  if p_folder_id is not null and not exists(select 1 from public.vault_folders where user_id=v_user and id=p_folder_id and archived_at is null) then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  -- The client and backup format need an inventory that fits in one verified list.
  -- An encrypted note replacement occupies the same logical slot as its current revision.
  if p_replaces_entry_id is null and (
    (select count(*) from public.vault_entries where user_id=v_user and state='active') +
    (select count(*) from public.vault_upload_reservations where user_id=v_user and state='pending' and replaces_entry_id is null)
  )>=1000 then raise exception using errcode='23514',message='VAULT_ENTRY_LIMIT'; end if;
  select * into v_quota from public.vault_settings where user_id=v_user for update;
  select * into v_usage from public.vault_usage where user_id=v_user for update;
  if v_usage.committed_bytes+v_usage.reserved_bytes+v_accounted>v_quota.quota_bytes then raise exception using errcode='23514',message='VAULT_QUOTA_EXCEEDED'; end if;
  select unverifiable_objects,accounted_bytes into v_bad,v_accounted_global from public.vault_project_storage_inventory();
  if v_bad>0 then raise exception using errcode='55000',message='STORAGE_USAGE_UNVERIFIABLE'; end if;
  if v_accounted_global+v_cipher>800000000 then raise exception using errcode='23514',message='PROJECT_STORAGE_HEADROOM'; end if;
  v_path:=v_user::text||'/'||p_entry_id::text;
  insert into public.vault_upload_reservations(id,user_id,operation_id,request_hash,object_key,folder_id,kind,plaintext_bytes,ciphertext_bytes,accounted_bytes,encrypted_metadata,wrapped_data_key,replaces_entry_id,replaces_revision)
    values(p_entry_id,v_user,p_operation_id,v_hash,v_path,p_folder_id,p_kind,p_plaintext_bytes,v_cipher,v_accounted,v_meta,v_key,p_replaces_entry_id,p_replaces_revision) returning * into v_new;
  update public.vault_usage set reserved_bytes=reserved_bytes+v_accounted,updated_at=now() where user_id=v_user;
  return jsonb_build_object('entry_id',v_new.id,'storage_key',v_new.object_key,'ciphertext_bytes',v_new.ciphertext_bytes,'state','pending','replayed',false);
end $$;
revoke all on function private.reserve_vault_entry_core(uuid,uuid,text,bigint,uuid,text,text,uuid,bigint) from public,anon,authenticated;

create or replace function public.reserve_vault_entry(p_entry_id uuid,p_operation_id uuid,p_kind text,p_plaintext_bytes bigint,p_folder_id uuid,p_encrypted_metadata text,p_wrapped_data_key text)
returns jsonb language sql security definer set search_path='' as $$
  select private.reserve_vault_entry_core(p_entry_id,p_operation_id,p_kind,p_plaintext_bytes,p_folder_id,p_encrypted_metadata,p_wrapped_data_key,null,null)
$$;

create or replace function public.reserve_vault_note_revision(p_entry_id uuid,p_operation_id uuid,p_existing_entry_id uuid,p_expected_revision bigint,
  p_plaintext_bytes bigint,p_folder_id uuid,p_encrypted_metadata text,p_wrapped_data_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_old public.vault_entries%rowtype; v_res public.vault_upload_reservations%rowtype; v_result jsonb;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_entry_id is null or p_operation_id is null or p_existing_entry_id is null or p_entry_id=p_existing_entry_id or p_expected_revision is null then
    raise exception using errcode='22023',message='INVALID_VAULT_ENTRY'; end if;
  perform pg_advisory_xact_lock(178055,11);
  select * into v_res from public.vault_upload_reservations where user_id=v_user and id=p_entry_id and operation_id=p_operation_id for update;
  if found and v_res.state='complete' then
    return private.reserve_vault_entry_core(p_entry_id,p_operation_id,'note',p_plaintext_bytes,p_folder_id,p_encrypted_metadata,
      p_wrapped_data_key,p_existing_entry_id,p_expected_revision)||jsonb_build_object('replacement',true);
  end if;
  select * into v_old from public.vault_entries where user_id=v_user and id=p_existing_entry_id for update;
  if not found or v_old.kind<>'note' or v_old.state<>'active' then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
  if v_old.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  if exists(select 1 from public.vault_upload_reservations r where r.user_id=v_user and r.replaces_entry_id=p_existing_entry_id
    and r.id<>p_entry_id and r.state in ('pending','deleting')) then
    raise exception using errcode='55000',message='NOTE_REPLACEMENT_IN_PROGRESS'; end if;
  v_result:=private.reserve_vault_entry_core(p_entry_id,p_operation_id,'note',p_plaintext_bytes,p_folder_id,p_encrypted_metadata,
    p_wrapped_data_key,p_existing_entry_id,p_expected_revision);
  return v_result||jsonb_build_object('replacement',true);
end $$;

create or replace function public.complete_vault_entry(p_entry_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_upload_reservations%rowtype; v_old public.vault_entries%rowtype; v_size bigint;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock(178055,11);
  select * into v_row from public.vault_upload_reservations where user_id=v_user and id=p_entry_id for update;
  if not found then raise exception using errcode='P0002',message='UPLOAD_RESERVATION_NOT_FOUND'; end if;
  if v_row.state='complete' then return jsonb_build_object('entry_id',p_entry_id,'state','complete','replayed',true); end if;
  if v_row.state<>'pending' or v_row.expires_at<=now() then raise exception using errcode='55000',message='UPLOAD_RESERVATION_EXPIRED'; end if;
  select case when coalesce(metadata->>'size','') ~ '^[0-9]{1,12}$' then (metadata->>'size')::bigint else null end into v_size
    from storage.objects where bucket_id='lifeos-vault' and name=v_row.object_key;
  if not found or v_size is distinct from v_row.ciphertext_bytes then raise exception using errcode='22023',message='UPLOADED_OBJECT_SIZE_MISMATCH'; end if;
  if v_row.replaces_entry_id is not null then
    select * into v_old from public.vault_entries where user_id=v_user and id=v_row.replaces_entry_id for update;
    if not found or v_old.kind<>'note' or v_old.state<>'active' or v_old.revision<>v_row.replaces_revision then
      raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  end if;
  insert into public.vault_entries(id,user_id,folder_id,kind,object_key,plaintext_bytes,ciphertext_bytes,accounted_bytes,encrypted_metadata,wrapped_data_key)
    values(v_row.id,v_user,v_row.folder_id,v_row.kind,v_row.object_key,v_row.plaintext_bytes,v_row.ciphertext_bytes,v_row.accounted_bytes,v_row.encrypted_metadata,v_row.wrapped_data_key);
  if v_row.replaces_entry_id is not null then
    update public.vault_entries set state='deleting',revision=revision+1,updated_at=now()
      where user_id=v_user and id=v_row.replaces_entry_id;
    insert into public.vault_audit(user_id,entry_id,event) values(v_user,v_row.replaces_entry_id,'entry_updated');
  end if;
  update public.vault_upload_reservations set state='complete',completed_at=now() where user_id=v_user and id=p_entry_id;
  update public.vault_usage set reserved_bytes=reserved_bytes-v_row.accounted_bytes,committed_bytes=committed_bytes+v_row.accounted_bytes,updated_at=now() where user_id=v_user;
  insert into public.vault_audit(user_id,entry_id,event) values(v_user,p_entry_id,'entry_created');
  return jsonb_build_object('entry_id',p_entry_id,'state','complete','replayed',false);
end $$;

create or replace function public.list_vault_entries()
returns setof jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',id,'folder_id',folder_id,'kind',kind,'storage_key',object_key,'plaintext_bytes',plaintext_bytes,
    'ciphertext_bytes',ciphertext_bytes,'accounted_bytes',accounted_bytes,'encrypted_metadata',replace(encode(encrypted_metadata,'base64'),E'\n',''),
    'wrapped_data_key',replace(encode(wrapped_data_key,'base64'),E'\n',''),'revision',revision,'created_at',created_at,'updated_at',updated_at)
  from public.vault_entries where user_id=auth.uid() and state='active' order by updated_at desc,id
$$;

create or replace function public.update_vault_entry(p_entry_id uuid,p_expected_revision bigint,p_folder_id uuid,p_encrypted_metadata text,p_wrapped_data_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_entries%rowtype; v_meta bytea; v_key bytea; v_usage public.vault_usage%rowtype; v_settings public.vault_settings%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_expected_revision is null or p_encrypted_metadata is null or p_encrypted_metadata !~ '^[A-Za-z0-9+/]+={0,2}$' or p_wrapped_data_key is null or p_wrapped_data_key !~ '^[A-Za-z0-9+/]{80}$' then raise exception using errcode='22023',message='INVALID_VAULT_ENTRY'; end if;
  v_meta:=decode(p_encrypted_metadata,'base64'); v_key:=decode(p_wrapped_data_key,'base64');
  if octet_length(v_meta) not between 29 and 16412 or octet_length(v_key)<>60 then raise exception using errcode='22023',message='INVALID_VAULT_ENTRY'; end if;
  perform pg_advisory_xact_lock(178055,11);
  if p_folder_id is not null and not exists(select 1 from public.vault_folders where user_id=v_user and id=p_folder_id and archived_at is null) then raise exception using errcode='22023',message='INVALID_VAULT_FOLDER'; end if;
  select * into v_row from public.vault_entries where user_id=v_user and id=p_entry_id and state='active' for update;
  if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
  if v_row.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  select * into v_settings from public.vault_settings where user_id=v_user for update;
  select * into v_usage from public.vault_usage where user_id=v_user for update;
  if v_usage.committed_bytes-v_row.accounted_bytes+v_row.ciphertext_bytes+octet_length(v_meta)+octet_length(v_key)+v_usage.reserved_bytes>v_settings.quota_bytes then
    raise exception using errcode='23514',message='VAULT_QUOTA_EXCEEDED'; end if;
  update public.vault_entries set folder_id=p_folder_id,encrypted_metadata=v_meta,wrapped_data_key=v_key,
    accounted_bytes=ciphertext_bytes+octet_length(v_meta)+octet_length(v_key),revision=revision+1,updated_at=now() where user_id=v_user and id=p_entry_id;
  update public.vault_usage set committed_bytes=committed_bytes-v_row.accounted_bytes+v_row.ciphertext_bytes+octet_length(v_meta)+octet_length(v_key),updated_at=now() where user_id=v_user;
  insert into public.vault_audit(user_id,entry_id,event) values(v_user,p_entry_id,'entry_updated'); return jsonb_build_object('entry_id',p_entry_id,'revision',v_row.revision+1);
end $$;

create or replace function public.begin_delete_vault_entry(p_entry_id uuid,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_entries%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  select * into v_row from public.vault_entries where user_id=v_user and id=p_entry_id for update;
  if not found then return jsonb_build_object('state','deleted','replayed',true); end if;
  if v_row.state='deleting' then return jsonb_build_object('state','deleting','storage_key',v_row.object_key,'replayed',true); end if;
  if p_expected_revision is null or v_row.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  update public.vault_entries set state='deleting',updated_at=now() where user_id=v_user and id=p_entry_id;
  return jsonb_build_object('state','deleting','storage_key',v_row.object_key,'replayed',false);
end $$;

create or replace function public.finish_delete_vault_entry(p_entry_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_entries%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock(178055,11);
  select * into v_row from public.vault_entries where user_id=v_user and id=p_entry_id for update;
  if not found then return jsonb_build_object('state','deleted','replayed',true); end if;
  if v_row.state<>'deleting' then raise exception using errcode='55000',message='DELETE_NOT_STARTED'; end if;
  if exists(select 1 from storage.objects where bucket_id='lifeos-vault' and name=v_row.object_key) then raise exception using errcode='55000',message='STORAGE_DELETE_NOT_CONFIRMED'; end if;
  delete from public.vault_entries where user_id=v_user and id=p_entry_id;
  update public.vault_usage set committed_bytes=committed_bytes-v_row.accounted_bytes,updated_at=now() where user_id=v_user;
  insert into public.vault_audit(user_id,entry_id,event) values(v_user,p_entry_id,'entry_deleted'); return jsonb_build_object('state','deleted','replayed',false);
end $$;

create or replace function public.cancel_vault_upload(p_entry_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_upload_reservations%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock(178055,11);
  select * into v_row from public.vault_upload_reservations where user_id=v_user and id=p_entry_id for update;
  if not found or v_row.state='cancelled' then return jsonb_build_object('state','cancelled','replayed',true); end if;
  if v_row.state='complete' then raise exception using errcode='55000',message='UPLOAD_ALREADY_COMPLETE'; end if;
  if v_row.state='pending' then update public.vault_upload_reservations set state='deleting' where user_id=v_user and id=p_entry_id; end if;
  if exists(select 1 from storage.objects where bucket_id='lifeos-vault' and name=v_row.object_key) then return jsonb_build_object('state','deleting','storage_key',v_row.object_key,'replayed',false); end if;
  update public.vault_upload_reservations set state='cancelled' where user_id=v_user and id=p_entry_id;
  update public.vault_usage set reserved_bytes=reserved_bytes-v_row.accounted_bytes,updated_at=now() where user_id=v_user;
  return jsonb_build_object('state','cancelled','replayed',false);
end $$;

create or replace function public.finish_cancel_vault_upload(p_entry_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_upload_reservations%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock(178055,11);
  select * into v_row from public.vault_upload_reservations where user_id=v_user and id=p_entry_id for update;
  if not found or v_row.state='cancelled' then return jsonb_build_object('state','cancelled','replayed',true); end if;
  if v_row.state<>'deleting' or exists(select 1 from storage.objects where bucket_id='lifeos-vault' and name=v_row.object_key) then raise exception using errcode='55000',message='UPLOAD_CLEANUP_NOT_CONFIRMED'; end if;
  update public.vault_upload_reservations set state='cancelled' where user_id=v_user and id=p_entry_id;
  update public.vault_usage set reserved_bytes=reserved_bytes-v_row.accounted_bytes,updated_at=now() where user_id=v_user;
  return jsonb_build_object('state','cancelled','replayed',false);
end $$;

create or replace function public.reconcile_vault_uploads()
returns setof jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_row public.vault_upload_reservations%rowtype; v_entry public.vault_entries%rowtype;
begin
  if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock(178055,11);
  for v_row in select * from public.vault_upload_reservations where user_id=v_user
    and (state='deleting' or (state='pending' and expires_at<=now())) order by created_at for update skip locked
  loop
    if v_row.state='pending' and not exists(select 1 from storage.objects where bucket_id='lifeos-vault' and name=v_row.object_key) then
      update public.vault_upload_reservations set state='cancelled' where user_id=v_user and id=v_row.id;
      update public.vault_usage set reserved_bytes=reserved_bytes-v_row.accounted_bytes,updated_at=now() where user_id=v_user;
      continue;
    end if;
    if v_row.state='pending' then update public.vault_upload_reservations set state='deleting' where user_id=v_user and id=v_row.id; end if;
    return next jsonb_build_object('entry_id',v_row.id,'storage_key',v_row.object_key,'state','deleting','operation','upload_cancel');
  end loop;
  -- A delete can be interrupted after its metadata is marked but before Storage
  -- confirms object removal. Return owner-scoped tombstones so the next session
  -- can finish cleanup and release quota rather than leaving an item stuck.
  for v_entry in select * from public.vault_entries where user_id=v_user and state='deleting'
    order by updated_at,id for update skip locked
  loop
    return next jsonb_build_object('entry_id',v_entry.id,'storage_key',v_entry.object_key,'state','deleting','operation','entry_delete');
  end loop;
end $$;

create or replace function public.get_vault_audit(p_limit integer default 50)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  if p_limit is null or p_limit not between 1 and 100 then raise exception using errcode='22023',message='INVALID_AUDIT_LIMIT'; end if;
  return query select jsonb_build_object('event',event,'entry_id',entry_id,'created_at',created_at)
    from public.vault_audit where user_id=auth.uid() order by created_at desc,id desc limit p_limit;
end $$;

do $grants$
declare v_function record;
begin
  for v_function in
    select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('initialize_vault','get_vault_envelope','update_vault_envelope','get_vault_usage','set_vault_quota',
      'create_vault_folder','update_vault_folder','list_vault_folders','reserve_vault_entry','reserve_vault_note_revision','complete_vault_entry','list_vault_entries',
      'update_vault_entry','begin_delete_vault_entry','finish_delete_vault_entry','cancel_vault_upload','finish_cancel_vault_upload','reconcile_vault_uploads','get_vault_audit')
  loop
    execute format('revoke all on function %s from public,anon,authenticated',v_function.signature);
    execute format('grant execute on function %s to authenticated',v_function.signature);
  end loop;
end
$grants$;
