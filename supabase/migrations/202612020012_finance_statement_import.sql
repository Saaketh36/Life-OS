-- Local-first statement import. Additive schema and owner-scoped atomic writes.
create table private.finance_import_owner_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ledger_generation bigint not null default 0 check (ledger_generation >= 0),
  source_hmac_key bytea not null default extensions.gen_random_bytes(32)
    check (octet_length(source_hmac_key) = 32)
);
revoke all on private.finance_import_owner_state from public, anon, authenticated;

create table public.finance_import_batches (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  zone text not null,
  committed_at timestamptz not null default now(),
  rolled_back_at timestamptz,
  rollback_operation_id uuid,
  created_count integer not null check (created_count >= 0),
  linked_count integer not null check (linked_count >= 0),
  excluded_count integer not null check (excluded_count >= 0),
  primary key(user_id,id),
  foreign key(user_id,id) references public.finance_operations(user_id,id) on delete restrict,
  foreign key(user_id,rollback_operation_id) references public.finance_operations(user_id,id) on delete restrict,
  check ((rolled_back_at is null) = (rollback_operation_id is null))
);
create index finance_import_batches_owner_history
  on public.finance_import_batches(user_id,committed_at desc,id desc);

create table public.finance_import_sources (
  user_id uuid not null,
  batch_id uuid not null,
  source_no smallint not null check (source_no between 1 and 2),
  account_id uuid not null,
  format text not null check (format in ('csv','xlsx','pdf')),
  source_key bytea not null check (octet_length(source_key)=32),
  period_start date not null,
  period_end_exclusive date not null,
  reconciliation_mode text not null check (reconciliation_mode in ('verified','unverified')),
  released_at timestamptz,
  primary key(user_id,batch_id,source_no),
  foreign key(user_id,batch_id) references public.finance_import_batches(user_id,id) on delete restrict,
  foreign key(user_id,account_id) references public.finance_accounts(user_id,id) on delete restrict,
  check (period_end_exclusive > period_start and period_end_exclusive <= period_start + 366),
  unique(user_id,batch_id,account_id)
);
create unique index finance_import_sources_live_key
  on public.finance_import_sources(user_id,source_key) where released_at is null;

create table public.finance_import_rows (
  user_id uuid not null,
  batch_id uuid not null,
  source_no smallint not null,
  row_no integer not null check (row_no between 1 and 250),
  transaction_id uuid not null,
  booked_on date not null,
  role text not null check (role in ('created','linked')),
  recorded_revision bigint not null check (recorded_revision > 0),
  primary key(user_id,batch_id,source_no,row_no),
  foreign key(user_id,batch_id,source_no) references public.finance_import_sources(user_id,batch_id,source_no) on delete restrict,
  foreign key(user_id,transaction_id) references public.finance_transactions(user_id,id) on delete restrict,
  unique(user_id,batch_id,source_no,transaction_id)
);
create index finance_import_rows_transaction_dependencies
  on public.finance_import_rows(user_id,transaction_id,batch_id);

alter table public.finance_import_batches enable row level security;
alter table public.finance_import_sources enable row level security;
alter table public.finance_import_rows enable row level security;
create policy finance_import_batches_owner_read on public.finance_import_batches
  for select to authenticated using (auth.uid()=user_id);
create policy finance_import_sources_owner_read on public.finance_import_sources
  for select to authenticated using (auth.uid()=user_id);
create policy finance_import_rows_owner_read on public.finance_import_rows
  for select to authenticated using (auth.uid()=user_id);
revoke all on public.finance_import_batches,public.finance_import_sources,public.finance_import_rows
  from public,anon,authenticated;

create or replace function private.finance_import_lock(p_user uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if p_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
  perform pg_catalog.pg_advisory_xact_lock(178055,pg_catalog.hashtext(p_user::text));
  insert into private.finance_import_owner_state(user_id) values(p_user) on conflict do nothing;
end $$;
revoke all on function private.finance_import_lock(uuid) from public,anon,authenticated;

create or replace function private.finance_import_generation_trigger()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_user uuid;
begin
  v_user:=case when tg_op='DELETE' then old.user_id else new.user_id end;
  if tg_op='DELETE' then
    update private.finance_import_owner_state set ledger_generation=ledger_generation+1 where user_id=v_user;
    return old;
  end if;
  insert into private.finance_import_owner_state(user_id,ledger_generation)
    values(v_user,1) on conflict(user_id) do update
      set ledger_generation=private.finance_import_owner_state.ledger_generation+1;
  return new;
end $$;
revoke all on function private.finance_import_generation_trigger() from public,anon,authenticated;
create trigger finance_import_generation_after_insert
  after insert on public.finance_transactions
  for each row execute function private.finance_import_generation_trigger();
create trigger finance_import_generation_after_update
  after update on public.finance_transactions
  for each row when (old is distinct from new)
  execute function private.finance_import_generation_trigger();
create trigger finance_import_generation_after_delete
  after delete on public.finance_transactions
  for each row execute function private.finance_import_generation_trigger();

-- Keep the reviewed legacy routines intact as private transaction primitives.
alter function public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) set schema private;
alter function private.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) rename to finance_import_create_transaction_legacy;
alter function public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) set schema private;
alter function private.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) rename to finance_import_update_transaction_legacy;
alter function public.void_finance_transaction(uuid,uuid,bigint,text) set schema private;
alter function private.void_finance_transaction(uuid,uuid,bigint,text) rename to finance_import_void_transaction_legacy;
alter function public.set_finance_transaction_tags(uuid,uuid,bigint,uuid[]) set schema private;
alter function private.set_finance_transaction_tags(uuid,uuid,bigint,uuid[]) rename to finance_import_set_tags_legacy;
alter function public.execute_finance_recurring(uuid,date) set schema private;
alter function private.execute_finance_recurring(uuid,date) rename to finance_import_execute_recurring_legacy;
alter function public.update_finance_account(uuid,uuid,bigint,text,boolean) set schema private;
alter function private.update_finance_account(uuid,uuid,bigint,text,boolean) rename to finance_import_update_account_legacy;
revoke all on function private.finance_import_create_transaction_legacy(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text),
  private.finance_import_update_transaction_legacy(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text),
  private.finance_import_void_transaction_legacy(uuid,uuid,bigint,text),
  private.finance_import_set_tags_legacy(uuid,uuid,bigint,uuid[]),
  private.finance_import_execute_recurring_legacy(uuid,date),
  private.finance_import_update_account_legacy(uuid,uuid,bigint,text,boolean)
  from public,anon,authenticated;

create or replace function public.create_finance_transaction(
 p_operation_id uuid,p_kind public.finance_transaction_kind,p_amount_minor bigint,p_account_id uuid,
 p_destination_account_id uuid,p_category_id uuid,p_occurred_at timestamptz,p_note text default null
) returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 perform private.finance_import_lock(v_user);
 return private.finance_import_create_transaction_legacy(p_operation_id,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_occurred_at,p_note);
end $$;

create or replace function public.update_finance_transaction(
 p_operation_id uuid,p_transaction_id uuid,p_expected_revision bigint,p_kind public.finance_transaction_kind,
 p_amount_minor bigint,p_account_id uuid,p_destination_account_id uuid,p_category_id uuid,
 p_occurred_at timestamptz,p_note text default null
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_zone text;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 perform private.finance_import_lock(v_user);
 select b.zone into v_zone from public.finance_import_rows r
   join public.finance_import_batches b on b.user_id=r.user_id and b.id=r.batch_id
  where r.user_id=v_user and r.transaction_id=p_transaction_id and r.role='created'
  order by b.committed_at limit 1;
 if v_zone is not null then perform pg_catalog.set_config('TimeZone',v_zone,true); end if;
 return private.finance_import_update_transaction_legacy(p_operation_id,p_transaction_id,p_expected_revision,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_occurred_at,p_note);
end $$;

create or replace function public.void_finance_transaction(p_operation_id uuid,p_transaction_id uuid,p_expected_revision bigint,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 perform private.finance_import_lock(v_user);
 return private.finance_import_void_transaction_legacy(p_operation_id,p_transaction_id,p_expected_revision,p_reason);
end $$;

create or replace function public.set_finance_transaction_tags(p_operation_id uuid,p_transaction_id uuid,p_expected_revision bigint,p_tag_ids uuid[])
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 perform private.finance_import_lock(v_user);
 return private.finance_import_set_tags_legacy(p_operation_id,p_transaction_id,p_expected_revision,p_tag_ids);
end $$;

create or replace function public.execute_finance_recurring(p_schedule_id uuid,p_due_on date)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 perform private.finance_import_lock(v_user);
 return private.finance_import_execute_recurring_legacy(p_schedule_id,p_due_on);
end $$;

create or replace function public.update_finance_account(p_operation_id uuid,p_account_id uuid,p_expected_revision bigint,p_name text,p_archive boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 perform private.finance_import_lock(v_user);
 return private.finance_import_update_account_legacy(p_operation_id,p_account_id,p_expected_revision,p_name,p_archive);
end $$;

create or replace function private.finance_import_context_core(p_sources jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid(); v_profile public.profiles%rowtype; v_generation bigint:=0;
 v_source jsonb; v_account public.finance_accounts%rowtype; v_start date; v_end date;
 v_format text; v_sheet integer; v_digest text; v_key bytea; v_source_key bytea;
 v_ledger_open numeric; v_ledger_close numeric; v_legs jsonb; v_existing uuid; v_leg_count integer;
 v_sources jsonb:='[]'::jsonb; v_accounts jsonb:='[]'::jsonb;
begin
 select * into v_profile from public.profiles where user_id=v_user;
 if not found then raise exception using errcode='P0002',message='PROFILE_NOT_FOUND'; end if;
 select ledger_generation,source_hmac_key into v_generation,v_key from private.finance_import_owner_state where user_id=v_user;
 v_generation:=coalesce(v_generation,0);
 for v_source in select value from jsonb_array_elements(p_sources) loop
  v_start:=(v_source->>'start')::date; v_end:=(v_source->>'end_exclusive')::date;
  v_format:=v_source->>'format'; v_sheet:=(v_source->>'sheet_index')::integer; v_digest:=v_source->>'file_sha256';
  if v_source->>'source_no' not in ('1','2') or v_format not in ('csv','xlsx','pdf')
    or v_start is null or v_end is null or v_end<=v_start or v_end>v_start+366
    or v_sheet<0 or (v_format='xlsx' and v_sheet<1) or (v_format<>'xlsx' and v_sheet<>0)
    or v_digest !~ '^[0-9a-f]{64}$' then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  select * into v_account from public.finance_accounts where user_id=v_user and id=(v_source->>'account_id')::uuid;
  if not found or v_account.archived_at is not null or v_account.currency<>'INR' then raise exception using errcode='22023',message='INVALID_ACCOUNT'; end if;
  if v_start<v_account.opened_on then raise exception using errcode='22023',message='PRE_OPENING_HISTORY'; end if;
  v_existing:=null;
  if v_key is not null then
    v_source_key:=extensions.hmac(convert_to(jsonb_build_array(1,v_user,v_account.id,v_format,v_sheet,v_digest)::text,'UTF8'),v_key,'sha256');
    select b.id into v_existing from public.finance_import_sources s
     join public.finance_import_batches b on b.user_id=s.user_id and b.id=s.batch_id
     where s.user_id=v_user and s.source_key=v_source_key and s.released_at is null;
  end if;
  select (v_account.opening_balance_minor::numeric+coalesce(sum(case
   when t.kind='income' then t.amount_minor when t.kind='expense' then -t.amount_minor
   when t.account_id=v_account.id then -t.amount_minor else t.amount_minor end),0)) into v_ledger_open
   from public.finance_transactions t where t.user_id=v_user and t.status='posted'
   and (t.account_id=v_account.id or t.destination_account_id=v_account.id)
   and t.occurred_at < (v_start::timestamp at time zone v_profile.reporting_timezone);
  select (v_account.opening_balance_minor::numeric+coalesce(sum(case
   when t.kind='income' then t.amount_minor when t.kind='expense' then -t.amount_minor
   when t.account_id=v_account.id then -t.amount_minor else t.amount_minor end),0)) into v_ledger_close
   from public.finance_transactions t where t.user_id=v_user and t.status='posted'
   and (t.account_id=v_account.id or t.destination_account_id=v_account.id)
   and t.occurred_at < (v_end::timestamp at time zone v_profile.reporting_timezone);
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'revision',q.revision,'status',q.status,
    'booked_on',q.booked_on,'side',q.side,'amount_minor',q.amount_minor::text,'kind',q.kind,
    'counterpart_account_id',q.counterpart_account_id,'note',q.note) order by q.booked_on,q.id), '[]'::jsonb)
   into v_legs from (
    select t.id,t.revision,t.status::text status,(t.occurred_at at time zone v_profile.reporting_timezone)::date booked_on,
      case when t.kind='income' or t.kind='transfer' and t.destination_account_id=v_account.id then 'credit' else 'debit' end side,
      t.amount_minor,t.kind::text kind,case when t.account_id=v_account.id then t.destination_account_id else t.account_id end counterpart_account_id,t.note
    from public.finance_transactions t where t.user_id=v_user and (t.account_id=v_account.id or t.destination_account_id=v_account.id)
     and t.occurred_at >= ((v_start-1)::timestamp at time zone v_profile.reporting_timezone)
     and t.occurred_at < ((v_end+1)::timestamp at time zone v_profile.reporting_timezone)
    order by t.occurred_at,t.id limit 1001
   ) q;
  v_leg_count:=jsonb_array_length(v_legs);
  if v_leg_count>1000 then raise exception using errcode='22023',message='IMPORT_LIMIT'; end if;
  v_sources:=v_sources||jsonb_build_array(jsonb_build_object('source_no',(v_source->>'source_no')::smallint,
    'account_id',v_account.id,'format',v_format,'sheet_index',v_sheet,'start',v_start,'end_exclusive',v_end,
    'existing_batch_id',v_existing,'opening_balance_minor',v_account.opening_balance_minor::text,
    'opened_on',v_account.opened_on,'ledger_opening_minor',v_ledger_open::text,'ledger_closing_minor',v_ledger_close::text,'legs',v_legs));
  if not v_accounts @> jsonb_build_array(jsonb_build_object('account_id',v_account.id)) then
   v_accounts:=v_accounts||jsonb_build_array(jsonb_build_object('account_id',v_account.id,'revision',v_account.revision));
  end if;
 end loop;
 return jsonb_build_object('snapshot',jsonb_build_object('ledger_generation',v_generation::text,
   'reporting_timezone',v_profile.reporting_timezone,'profile_revision',v_profile.revision::text,
   'accounts',coalesce((select jsonb_agg(a.value order by a.value->>'account_id')
     from jsonb_array_elements(v_accounts) as a(value)),'[]'::jsonb)),'sources',v_sources);
end $$;
revoke all on function private.finance_import_context_core(jsonb) from public,anon,authenticated;

create or replace function public.get_finance_import_context(p_sources jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); v_result jsonb; begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if jsonb_typeof(p_sources)<>'array' or jsonb_array_length(p_sources) not between 1 and 2 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_result:=private.finance_import_context_core(p_sources);
 return v_result;
end $$;

create or replace function public.confirm_finance_import(p_operation_id uuid,p_request jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid(); v_op public.finance_operations%rowtype; v_profile public.profiles%rowtype; v_result jsonb; v_fresh jsonb;
 v_sources jsonb; v_entries jsonb; v_snapshot jsonb; v_source jsonb; v_leg jsonb; v_entry jsonb;
 v_account uuid; v_destination uuid; v_source_no smallint; v_row_no integer; v_date date; v_side text; v_amount bigint;
 v_kind public.finance_transaction_kind; v_tx uuid; v_revision bigint; v_category uuid; v_note text;
 v_child uuid; v_zone text; v_start date; v_end date; v_mode text; v_open text; v_close text;
 v_delta numeric; v_ledger_open numeric; v_ledger_close numeric; v_projected numeric;
 v_created integer:=0; v_linked integer:=0; v_excluded integer:=0; v_leg_count integer:=0;
 v_seen jsonb:='[]'::jsonb; v_keys jsonb:='[]'::jsonb; v_source_key bytea; v_source_hmac_key bytea; v_row record;
 v_candidate boolean; v_source_leg_count integer; v_previous_zone text:=pg_catalog.current_setting('TimeZone');
 v_confirm_started timestamptz:=pg_catalog.statement_timestamp(); v_occurred_at timestamptz;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or jsonb_typeof(p_request)<>'object' or p_request->>'version'<>'1'
   or jsonb_typeof(p_request->'sources')<>'array' or jsonb_typeof(p_request->'entries')<>'array'
   or jsonb_array_length(p_request->'sources') not between 1 and 2
   or jsonb_array_length(p_request->'entries') not between 1 and 250
   or octet_length(p_request::text)>262144 then raise exception using errcode='22023',message='IMPORT_LIMIT'; end if;
 perform private.finance_import_lock(v_user);
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if found then
  if v_op.command<>'statement_import' or v_op.request_hash<>encode(extensions.digest(p_request::text,'sha256'),'hex') then
    raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
  if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 end if;
 v_sources:=p_request->'sources'; v_entries:=p_request->'entries'; v_snapshot:=p_request->'snapshot';
 if jsonb_typeof(v_snapshot)<>'object' then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select * into strict v_profile from public.profiles where user_id=v_user for update;
 -- The context RPC is deliberately read-only. Provision the private source key
 -- only inside this owner-locked successful mutation path for first-time importers.
 insert into private.finance_import_owner_state(user_id) values(v_user) on conflict(user_id) do nothing;
 perform 1 from public.finance_categories c where c.user_id=v_user and c.id in (
  select (e->>'category_id')::uuid from jsonb_array_elements(v_entries) e where e->>'action'='create' and e ? 'category_id'
 ) order by c.id for update;
 v_fresh:=private.finance_import_context_core(v_sources);
 if v_fresh->'snapshot'<>v_snapshot then raise exception using errcode='40001',message='STALE_IMPORT_CONTEXT'; end if;
 v_zone:=v_fresh#>>'{snapshot,reporting_timezone}';
 select source_hmac_key into strict v_source_hmac_key from private.finance_import_owner_state where user_id=v_user;
 perform pg_catalog.set_config('TimeZone',v_zone,true);
 if exists(select 1 from jsonb_array_elements(v_sources) x where
   x->>'mode' not in ('verified','unverified') or x->>'acknowledge_unverified' not in ('true','false')) then
   raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 for v_source in select value from jsonb_array_elements(v_sources) loop
  v_source_no:=(v_source->>'source_no')::smallint; v_account:=(v_source->>'account_id')::uuid;
  v_start:=(v_source->>'start')::date; v_end:=(v_source->>'end_exclusive')::date; v_mode:=v_source->>'mode';
  v_open:=v_source->>'opening_minor'; v_close:=v_source->>'closing_minor';
  v_excluded:=v_excluded+coalesce((v_source->>'excluded_count')::integer,0);
  if v_excluded>250 or (v_mode='verified' and (v_open is null or v_close is null or coalesce((v_source->>'excluded_count')::integer,0)<>0))
    or (v_mode='unverified' and coalesce((v_source->>'acknowledge_unverified')::boolean,false)=false)
    or v_open is not null and v_open!~'^-?(0|[1-9][0-9]{0,18})$'
    or v_close is not null and v_close!~'^-?(0|[1-9][0-9]{0,18})$' then
    raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  if v_open='-0' or v_close='-0'
    or v_open is not null and v_open::numeric not between -9223372036854775808 and 9223372036854775807
    or v_close is not null and v_close::numeric not between -9223372036854775808 and 9223372036854775807 then
    raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  select (item->>'ledger_opening_minor')::numeric,(item->>'ledger_closing_minor')::numeric
   into v_ledger_open,v_ledger_close from jsonb_array_elements(v_fresh->'sources') item
    where (item->>'source_no')::smallint=v_source_no;
  if v_open is not null and v_open::numeric<>v_ledger_open then raise exception using errcode='22023',message='RECONCILIATION_MISMATCH'; end if;
  v_delta:=0;
  for v_entry in select value from jsonb_array_elements(v_entries) loop
   for v_leg in select value from jsonb_array_elements(v_entry->'legs') loop
    if (v_leg->>'source_no')::smallint=v_source_no and v_entry->>'action'='create' then
     v_delta:=v_delta+case when v_leg->>'side'='credit' then (v_leg->>'amount_minor')::numeric else -(v_leg->>'amount_minor')::numeric end;
    end if;
   end loop;
  end loop;
  v_projected:=v_ledger_close+v_delta;
  if v_close is not null and v_close::numeric<>v_projected then raise exception using errcode='22023',message='RECONCILIATION_MISMATCH'; end if;
  if v_mode='verified' and exists(select 1 from jsonb_array_elements(v_fresh->'sources') i,
     jsonb_array_elements(i->'legs') l where (i->>'source_no')::smallint=v_source_no and l->>'status'='posted'
     and (i->>'start')::date<=(l->>'booked_on')::date and (l->>'booked_on')::date<(i->>'end_exclusive')::date
     and not exists(select 1 from jsonb_array_elements(v_entries) e,jsonb_array_elements(e->'legs') sl
       where e->>'action'='link' and (e->>'transaction_id')::uuid=(l->>'id')::uuid and (sl->>'source_no')::smallint=v_source_no)) then
    raise exception using errcode='22023',message='RECONCILIATION_MISMATCH'; end if;
  select count(*) into v_source_leg_count from jsonb_array_elements(v_entries) e,jsonb_array_elements(e->'legs') l
   where (l->>'source_no')::smallint=v_source_no;
  if v_source_leg_count=0 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  v_source_key:=extensions.hmac(convert_to(jsonb_build_array(1,v_user,v_account,v_source->>'format',
    (v_source->>'sheet_index')::integer,v_source->>'file_sha256')::text,'UTF8'),v_source_hmac_key,'sha256');
  if exists(select 1 from public.finance_import_sources where user_id=v_user and source_key=v_source_key and released_at is null) then
   raise exception using errcode='23505',message='SOURCE_ALREADY_COVERED'; end if;
  v_keys:=v_keys||jsonb_build_array(jsonb_build_object('source_no',v_source_no,'account_id',v_account,'source_key',encode(v_source_key,'hex')));
 end loop;
 select count(*) into v_leg_count from jsonb_array_elements(v_entries) e, jsonb_array_elements(e->'legs') l;
 if v_leg_count>250 or v_leg_count+v_excluded>250 then raise exception using errcode='22023',message='IMPORT_LIMIT'; end if;
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'statement_import',encode(extensions.digest(p_request::text,'sha256'),'hex')) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'statement_import' or v_op.request_hash<>encode(extensions.digest(p_request::text,'sha256'),'hex') then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 insert into public.finance_import_batches(user_id,id,zone,created_count,linked_count,excluded_count)
 values(v_user,p_operation_id,v_zone,0,0,v_excluded);
 for v_row in select value item from jsonb_array_elements(v_keys) order by (value->>'source_no')::integer loop
  insert into public.finance_import_sources(user_id,batch_id,source_no,account_id,format,source_key,period_start,period_end_exclusive,reconciliation_mode)
  select v_user,p_operation_id,(v_row.item->>'source_no')::smallint,(v_row.item->>'account_id')::uuid,
    s->>'format',decode(v_row.item->>'source_key','hex'),(s->>'start')::date,(s->>'end_exclusive')::date,s->>'mode'
   from jsonb_array_elements(v_sources) s where (s->>'source_no')::smallint=(v_row.item->>'source_no')::smallint;
 end loop;
 -- Sources reference the parent batch, so create the operation and receipt before claims.
 for v_entry in select value from jsonb_array_elements(v_entries) loop
  if jsonb_typeof(v_entry->'legs')<>'array' or jsonb_array_length(v_entry->'legs') not between 1 and 2 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  v_tx:=null; v_revision:=null;
  if v_entry->>'action'='create' then
   if jsonb_array_length(v_entry->'legs')=2 then
    select value into v_leg from jsonb_array_elements(v_entry->'legs') limit 1;
    v_date:=(v_leg->>'booking_date')::date; v_amount:=(v_leg->>'amount_minor')::bigint;
    v_source_no:=(v_leg->>'source_no')::smallint;
    if exists(select 1 from jsonb_array_elements(v_entry->'legs') l where
      (l->>'booking_date')::date<>v_date or (l->>'amount_minor')::bigint<>v_amount)
      or v_leg->>'side'<>'debit'
      or (select value->>'side' from jsonb_array_elements(v_entry->'legs') offset 1 limit 1)<>'credit'
      or (select (value->>'source_no')::smallint from jsonb_array_elements(v_entry->'legs') offset 1 limit 1)=v_source_no then
      raise exception using errcode='22023',message='INVALID_TRANSFER'; end if;
    if v_leg->>'side'='debit' then v_kind:='transfer'; else v_kind:='transfer'; end if;
    select (s->>'account_id')::uuid into v_account from jsonb_array_elements(v_sources) s where (s->>'source_no')::smallint=(v_leg->>'source_no')::smallint;
    select (s->>'account_id')::uuid into v_destination from jsonb_array_elements(v_sources) s where (s->>'source_no')::smallint=(select (value->>'source_no')::smallint from jsonb_array_elements(v_entry->'legs') offset 1 limit 1);
    if v_account=v_destination or (select value->>'side' from jsonb_array_elements(v_entry->'legs') offset 1 limit 1)=v_leg->>'side' then raise exception using errcode='22023',message='INVALID_TRANSFER'; end if;
   else
    select value into v_leg from jsonb_array_elements(v_entry->'legs') limit 1;
    v_date:=(v_leg->>'booking_date')::date; v_amount:=(v_leg->>'amount_minor')::bigint;
    select (s->>'account_id')::uuid into v_account from jsonb_array_elements(v_sources) s where (s->>'source_no')::smallint=(v_leg->>'source_no')::smallint;
    v_kind:=case when v_leg->>'side'='debit' then 'expense'::public.finance_transaction_kind else 'income'::public.finance_transaction_kind end;
   end if;
   if v_amount not between 1 and 100000000000000 or v_date>(now() at time zone v_zone)::date then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
   v_occurred_at:=pg_catalog.make_timestamptz(extract(year from v_date)::int,extract(month from v_date)::int,extract(day from v_date)::int,12,0,0,v_zone);
   if (v_confirm_started at time zone v_zone)::date=v_date then v_occurred_at:=least(v_occurred_at,v_confirm_started); end if;
   if (v_occurred_at at time zone v_zone)::date<>v_date then raise exception using errcode='22023',message='INVALID_LOCAL_DATE'; end if;
   if v_kind='transfer' then
    v_child:=gen_random_uuid();
    v_result:=private.finance_import_create_transaction_legacy(v_child,v_kind,v_amount,v_account,v_destination,null,v_occurred_at,null);
   else
    v_category:=(v_entry->>'category_id')::uuid; v_note:=nullif(left(trim(coalesce(v_entry->>'note','')),500),'');
    v_child:=gen_random_uuid();
    v_result:=private.finance_import_create_transaction_legacy(v_child,v_kind,v_amount,v_account,null,v_category,v_occurred_at,v_note);
   end if;
   v_tx:=(v_result->>'transaction_id')::uuid; v_revision:=(v_result->>'revision')::bigint; v_created:=v_created+1;
  elsif v_entry->>'action'='link' then
   v_tx:=(v_entry->>'transaction_id')::uuid; v_revision:=(v_entry->>'expected_revision')::bigint;
   select * into v_row from public.finance_transactions where user_id=v_user and id=v_tx and revision=v_revision and status='posted' for update;
   if not found then raise exception using errcode='40001',message='STALE_IMPORT_CONTEXT'; end if;
   v_linked:=v_linked+1;
  else raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  for v_leg in select value from jsonb_array_elements(v_entry->'legs') loop
   v_source_no:=(v_leg->>'source_no')::smallint; v_row_no:=(v_leg->>'row_no')::integer; v_date:=(v_leg->>'booking_date')::date;
   v_side:=v_leg->>'side'; v_amount:=(v_leg->>'amount_minor')::bigint;
   if v_row_no not between 1 and 250 or v_amount not between 1 and 100000000000000 or v_side not in ('debit','credit') then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
   select (s->>'account_id')::uuid into v_account from jsonb_array_elements(v_sources) s where (s->>'source_no')::smallint=v_source_no and v_date>=(s->>'start')::date and v_date<(s->>'end_exclusive')::date;
   if not found then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
   if exists(select 1 from jsonb_array_elements(v_seen) old where old->>'source_no'=v_source_no::text and old->>'row_no'=v_row_no::text) then raise exception using errcode='22023',message='DUPLICATE_ROW'; end if;
   if v_entry->>'action'='create' and exists(select 1 from jsonb_array_elements(v_seen) old
     where old->>'account_id'=v_account::text and old->>'booking_date'=v_date::text
      and old->>'side'=v_side and old->>'amount_minor'=v_amount::text)
      and coalesce((v_entry->>'distinct_ack')::boolean,false)=false then
     raise exception using errcode='23505',message='DUPLICATE_DECISION_REQUIRED';
   end if;
   v_seen:=v_seen||jsonb_build_array(jsonb_build_object('source_no',v_source_no,'row_no',v_row_no,
     'account_id',v_account,'booking_date',v_date,'side',v_side,'amount_minor',v_amount::text));
   if v_entry->>'action'='link' then
    if not exists(select 1 from public.finance_transactions t where t.user_id=v_user and t.id=v_tx and t.revision=v_revision and t.status='posted'
      and t.amount_minor=v_amount and (t.occurred_at at time zone v_zone)::date=v_date
      and ((t.kind='income' and t.account_id=v_account and v_side='credit')
       or (t.kind='expense' and t.account_id=v_account and v_side='debit')
       or (t.kind='transfer' and (t.account_id=v_account and v_side='debit' or t.destination_account_id=v_account and v_side='credit')))) then
      raise exception using errcode='22023',message='INVALID_LINK'; end if;
   else
    select exists(select 1 from public.finance_transactions t where t.user_id=v_user and t.id<>v_tx and t.status='posted'
     and t.amount_minor=v_amount and (t.account_id=v_account and t.kind in ('income','expense') or t.account_id=v_account or t.destination_account_id=v_account)
     and abs((t.occurred_at at time zone v_zone)::date-v_date)<=1
     and ((t.kind='income' and v_side='credit') or (t.kind='expense' and v_side='debit')
       or (t.kind='transfer' and (t.account_id=v_account and v_side='debit' or t.destination_account_id=v_account and v_side='credit')))) into v_candidate;
    if v_candidate and coalesce((v_entry->>'distinct_ack')::boolean,false)=false then raise exception using errcode='23505',message='DUPLICATE_DECISION_REQUIRED'; end if;
    if jsonb_array_length(v_entry->'legs')=1 then
      if v_kind='expense' and not exists(select 1 from public.finance_categories where user_id=v_user and id=(v_entry->>'category_id')::uuid and kind='expense' and archived_at is null) then raise exception using errcode='22023',message='INVALID_CATEGORY'; end if;
      if v_kind='income' and not exists(select 1 from public.finance_categories where user_id=v_user and id=(v_entry->>'category_id')::uuid and kind='income' and archived_at is null) then raise exception using errcode='22023',message='INVALID_CATEGORY'; end if;
    end if;
   end if;
   insert into public.finance_import_rows(user_id,batch_id,source_no,row_no,transaction_id,booked_on,role,recorded_revision)
    values(v_user,p_operation_id,v_source_no,v_row_no,v_tx,v_date,case when v_entry->>'action'='create' then 'created' else 'linked' end,v_revision);
  end loop;
 end loop;
 if v_leg_count<1 or v_leg_count+v_excluded>250 then raise exception using errcode='22023',message='IMPORT_LIMIT'; end if;
 update public.finance_import_batches set created_count=v_created,linked_count=v_linked where user_id=v_user and id=p_operation_id;
 v_result:=jsonb_build_object('batch_id',p_operation_id,'state','committed','created_count',v_created,
  'linked_count',v_linked,'excluded_count',v_excluded,'committed_at',now(),'replayed',false,
  'sources',(select coalesce(jsonb_agg(jsonb_build_object('source_no',source_no,'mode',reconciliation_mode) order by source_no),'[]'::jsonb) from public.finance_import_sources where user_id=v_user and batch_id=p_operation_id));
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 perform pg_catalog.set_config('TimeZone',v_previous_zone,true);
 return v_result;
end $$;

create or replace function public.list_finance_import_batches(p_before_at timestamptz,p_before_id uuid,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if (p_before_at is null)<>(p_before_id is null) or p_limit not between 1 and 50 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 return coalesce((select jsonb_agg(x.data order by x.committed_at desc,x.id desc) from (
  select b.committed_at,b.id,jsonb_build_object('batch_id',b.id,'state',case when b.rolled_back_at is null then 'committed' else 'rolled_back' end,
   'committed_at',b.committed_at,'rolled_back_at',b.rolled_back_at,'created_count',b.created_count,'linked_count',b.linked_count,'excluded_count',b.excluded_count,
   'sources',(select coalesce(jsonb_agg(jsonb_build_object('source_no',s.source_no,'account_id',s.account_id,'format',s.format,'start',s.period_start,'end_exclusive',s.period_end_exclusive,'mode',s.reconciliation_mode) order by s.source_no),'[]'::jsonb) from public.finance_import_sources s where s.user_id=b.user_id and s.batch_id=b.id)) data
  from public.finance_import_batches b where b.user_id=v_user and (p_before_at is null or (b.committed_at,b.id)<(p_before_at,p_before_id)) order by b.committed_at desc,b.id desc limit p_limit) x),'[]'::jsonb);
end $$;

create or replace function public.get_finance_import_batch(p_batch_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); v_result jsonb; begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 select jsonb_build_object('batch_id',b.id,'state',case when b.rolled_back_at is null then 'committed' else 'rolled_back' end,
  'committed_at',b.committed_at,'rolled_back_at',b.rolled_back_at,'created_count',b.created_count,'linked_count',b.linked_count,'excluded_count',b.excluded_count,
  'rollback_operation_id',b.rollback_operation_id,'rows',(select coalesce(jsonb_agg(jsonb_build_object('source_no',r.source_no,'row_no',r.row_no,'transaction_id',r.transaction_id,'booked_on',r.booked_on,'role',r.role,'recorded_revision',r.recorded_revision::text,'status',t.status::text,'current_revision',t.revision::text) order by r.source_no,r.row_no),'[]'::jsonb) from public.finance_import_rows r join public.finance_transactions t on t.user_id=r.user_id and t.id=r.transaction_id where r.user_id=b.user_id and r.batch_id=b.id))
 into v_result from public.finance_import_batches b where b.user_id=v_user and b.id=p_batch_id;
 if v_result is null then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 return v_result;
end $$;

create or replace function public.rollback_finance_import(p_operation_id uuid,p_batch_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_op public.finance_operations%rowtype; v_batch public.finance_import_batches%rowtype;
 v_tx record; v_child uuid; v_result jsonb; v_count integer:=0; v_hash text;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_batch_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 perform private.finance_import_lock(v_user);
 v_hash:=encode(extensions.digest(jsonb_build_array(p_batch_id)::text,'sha256'),'hex');
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if found then
  if v_op.command<>'statement_import_rollback' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
  if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 end if;
 select * into v_batch from public.finance_import_batches where user_id=v_user and id=p_batch_id for update;
 if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 if v_batch.rolled_back_at is not null then
  v_result:=jsonb_build_object('batch_id',v_batch.id,'state','rolled_back','void_count',0,'rolled_back_at',v_batch.rolled_back_at,'rollback_operation_id',v_batch.rollback_operation_id,'replayed',true);
  if not found then null; end if;
  return v_result;
 end if;
 for v_tx in
  select t.id,t.revision,t.status,t.account_id,t.destination_account_id,r.recorded_revision
   from public.finance_transactions t cross join lateral (
    select x.recorded_revision from public.finance_import_rows x
     where x.user_id=v_user and x.batch_id=p_batch_id and x.transaction_id=t.id and x.role='created'
     order by x.source_no,x.row_no limit 1
   ) r where t.user_id=v_user order by t.id for update of t
 loop
  if v_tx.status<>'posted' or v_tx.revision<>v_tx.recorded_revision
   or exists(select 1 from public.finance_transaction_tags x where x.user_id=v_user and x.transaction_id=v_tx.id)
   or exists(select 1 from public.finance_recurring_executions x where x.user_id=v_user and x.transaction_id=v_tx.id)
   or exists(select 1 from public.finance_import_rows x join public.finance_import_batches b on b.user_id=x.user_id and b.id=x.batch_id
      where x.user_id=v_user and x.transaction_id=v_tx.id and x.batch_id<>p_batch_id and b.rolled_back_at is null)
   or exists(select 1 from public.finance_accounts a where a.user_id=v_user and a.id in (v_tx.account_id,v_tx.destination_account_id) and a.archived_at is not null)
  then raise exception using errcode='40001',message='ROLLBACK_CONFLICT'; end if;
 end loop;
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'statement_import_rollback',v_hash) on conflict do nothing;
 for v_tx in select t.id,t.revision from public.finance_transactions t join (
   select distinct transaction_id from public.finance_import_rows where user_id=v_user and batch_id=p_batch_id and role='created'
  ) r on r.transaction_id=t.id where t.user_id=v_user order by t.id loop
  v_child:=gen_random_uuid();
  perform private.finance_import_void_transaction_legacy(v_child,v_tx.id,v_tx.revision,'Statement import rollback');
  v_count:=v_count+1;
 end loop;
 update public.finance_import_sources set released_at=now() where user_id=v_user and batch_id=p_batch_id and released_at is null;
 update public.finance_import_batches set rolled_back_at=now(),rollback_operation_id=p_operation_id where user_id=v_user and id=p_batch_id;
 v_result:=jsonb_build_object('batch_id',p_batch_id,'state','rolled_back','void_count',v_count,'rolled_back_at',now(),'rollback_operation_id',p_operation_id,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;

revoke all on function public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text),
 public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text),
 public.void_finance_transaction(uuid,uuid,bigint,text),public.set_finance_transaction_tags(uuid,uuid,bigint,uuid[]),
 public.execute_finance_recurring(uuid,date),public.update_finance_account(uuid,uuid,bigint,text,boolean),
 public.get_finance_import_context(jsonb),public.confirm_finance_import(uuid,jsonb),
 public.list_finance_import_batches(timestamptz,uuid,integer),public.get_finance_import_batch(uuid),
 public.rollback_finance_import(uuid,uuid) from public,anon;
grant execute on function public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text),
 public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text),
 public.void_finance_transaction(uuid,uuid,bigint,text),public.set_finance_transaction_tags(uuid,uuid,bigint,uuid[]),
 public.execute_finance_recurring(uuid,date),public.update_finance_account(uuid,uuid,bigint,text,boolean),
 public.get_finance_import_context(jsonb),public.confirm_finance_import(uuid,jsonb),
 public.list_finance_import_batches(timestamptz,uuid,integer),public.get_finance_import_batch(uuid),
 public.rollback_finance_import(uuid,uuid) to authenticated;
