-- Owner-scoped recurrence. Execution is explicit, atomic and safe to retry.
create table public.finance_recurring (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 kind public.finance_transaction_kind not null, amount_minor bigint not null check(amount_minor between 1 and 100000000000000),
 account_id uuid not null, destination_account_id uuid, category_id uuid, note text check(note is null or char_length(note)<=500),
 frequency text not null check(frequency in ('daily','weekly','monthly','yearly')),
 next_due_on date not null, anchor_day smallint not null check(anchor_day between 1 and 31),
 active boolean not null default true, revision bigint not null default 1,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,id),
 foreign key(user_id,account_id) references public.finance_accounts(user_id,id),
 foreign key(user_id,destination_account_id) references public.finance_accounts(user_id,id),
 foreign key(user_id,category_id) references public.finance_categories(user_id,id),
 check ((kind='transfer' and destination_account_id is not null and destination_account_id<>account_id and category_id is null)
 or (kind in ('income','expense') and destination_account_id is null and category_id is not null))
);
create table public.finance_recurring_executions (
 user_id uuid not null, schedule_id uuid not null, due_on date not null, transaction_id uuid not null,
 primary key(schedule_id,due_on), unique(transaction_id),
 foreign key(user_id,schedule_id) references public.finance_recurring(user_id,id),
 foreign key(user_id,transaction_id) references public.finance_transactions(user_id,id)
);
create table public.finance_recurring_audit (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,schedule_id uuid not null,
 revision bigint not null,operation_id uuid not null,before_data jsonb,after_data jsonb not null,
 recorded_at timestamptz not null default now(),unique(schedule_id,revision),
 foreign key(user_id,schedule_id) references public.finance_recurring(user_id,id),
 foreign key(user_id,operation_id) references public.finance_operations(user_id,id)
);
create index finance_recurring_due on public.finance_recurring(user_id,next_due_on) where active;
alter table public.finance_recurring enable row level security;
alter table public.finance_recurring_executions enable row level security;
alter table public.finance_recurring_audit enable row level security;
create policy finance_recurring_read on public.finance_recurring for select to authenticated using(auth.uid()=user_id);
create policy finance_recurring_executions_read on public.finance_recurring_executions for select to authenticated using(auth.uid()=user_id);
create policy finance_recurring_audit_read on public.finance_recurring_audit for select to authenticated using(auth.uid()=user_id);
revoke all on public.finance_recurring,public.finance_recurring_executions,public.finance_recurring_audit from public,anon,authenticated;
grant select on public.finance_recurring,public.finance_recurring_executions,public.finance_recurring_audit to authenticated;

create or replace function public.save_finance_recurring(
 p_operation_id uuid,p_id uuid,p_expected_revision bigint,p_kind public.finance_transaction_kind,
 p_amount_minor bigint,p_account_id uuid,p_destination_account_id uuid,p_category_id uuid,p_note text,
 p_frequency text,p_next_due_on date,p_active boolean
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_op public.finance_operations%rowtype; v_item public.finance_recurring%rowtype;
 v_hash text; v_result jsonb; v_today date; v_timezone text; v_before jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 select reporting_timezone into v_timezone from public.profiles where user_id=v_user;
 v_today:=(now() at time zone v_timezone)::date;
 if p_operation_id is null or p_kind is null or p_amount_minor not between 1 and 100000000000000
 or p_frequency not in ('daily','weekly','monthly','yearly') or p_next_due_on is null
 or (p_id is null and p_next_due_on<v_today) or p_next_due_on>v_today+interval '5 years' or p_active is null
 or p_note is not null and char_length(p_note)>500 or p_id is null and p_expected_revision is not null
 or p_id is not null and p_expected_revision is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 if p_active and (not exists(select 1 from public.finance_accounts where user_id=v_user and id=p_account_id and archived_at is null and opened_on<=p_next_due_on)
 or (p_kind='transfer' and (p_destination_account_id is null or p_destination_account_id=p_account_id or p_category_id is not null
 or not exists(select 1 from public.finance_accounts where user_id=v_user and id=p_destination_account_id and archived_at is null and opened_on<=p_next_due_on)))
 or (p_kind<>'transfer' and (p_destination_account_id is not null or not exists(select 1 from public.finance_categories where user_id=v_user and id=p_category_id and archived_at is null and kind::text=p_kind::text)))
 ) then raise exception using errcode='22023',message='INVALID_ACCOUNT_OR_CATEGORY'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_id,p_expected_revision,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_note,p_frequency,p_next_due_on,p_active)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'save_recurring',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'save_recurring' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 if p_id is null then
  insert into public.finance_recurring(user_id,kind,amount_minor,account_id,destination_account_id,category_id,note,frequency,next_due_on,anchor_day,active)
  values(v_user,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_note,p_frequency,p_next_due_on,extract(day from p_next_due_on),p_active) returning * into v_item;
 else
  select * into v_item from public.finance_recurring where user_id=v_user and id=p_id for update;
  if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
  if v_item.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  v_before:=to_jsonb(v_item);
  update public.finance_recurring set kind=p_kind,amount_minor=p_amount_minor,account_id=p_account_id,destination_account_id=p_destination_account_id,
    category_id=p_category_id,note=p_note,frequency=p_frequency,next_due_on=p_next_due_on,
    anchor_day=extract(day from p_next_due_on),active=p_active,revision=revision+1,updated_at=now()
  where user_id=v_user and id=p_id returning * into v_item;
 end if;
 insert into public.finance_recurring_audit(user_id,schedule_id,revision,operation_id,before_data,after_data)
 values(v_user,v_item.id,v_item.revision,p_operation_id,v_before,to_jsonb(v_item));
 v_result:=jsonb_build_object('id',v_item.id,'revision',v_item.revision,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;

create or replace function public.execute_finance_recurring(p_schedule_id uuid,p_due_on date)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_item public.finance_recurring%rowtype; v_timezone text; v_today date;
 v_at timestamptz; v_operation uuid; v_result jsonb; v_tx uuid; v_month date; v_next date; v_before jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 select reporting_timezone into v_timezone from public.profiles where user_id=v_user;
 v_today:=(now() at time zone v_timezone)::date;
 select * into v_item from public.finance_recurring where user_id=v_user and id=p_schedule_id for update;
 if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 if exists(select 1 from public.finance_recurring_executions where user_id=v_user and schedule_id=p_schedule_id and due_on=p_due_on) then
  return jsonb_build_object('executed',false,'already_executed',true);
 end if;
 if not v_item.active or v_item.next_due_on is distinct from p_due_on or p_due_on>v_today
 then raise exception using errcode='22023',message='NOT_DUE'; end if;
 v_at:=make_timestamptz(extract(year from p_due_on)::int,extract(month from p_due_on)::int,extract(day from p_due_on)::int,12,0,0,v_timezone);
 -- Local noon is in the past for a due date today only after noon; use the current instant for earlier execution.
 if v_at>now() then v_at:=now(); end if;
 v_operation:=(substr(md5(v_user::text||v_item.id::text||p_due_on::text),1,8)||'-'||substr(md5(v_user::text||v_item.id::text||p_due_on::text),9,4)||'-'||substr(md5(v_user::text||v_item.id::text||p_due_on::text),13,4)||'-'||substr(md5(v_user::text||v_item.id::text||p_due_on::text),17,4)||'-'||substr(md5(v_user::text||v_item.id::text||p_due_on::text),21,12))::uuid;
 v_result:=public.create_finance_transaction(v_operation,v_item.kind,v_item.amount_minor,v_item.account_id,v_item.destination_account_id,v_item.category_id,v_at,v_item.note);
 v_tx:=(v_result->>'transaction_id')::uuid;
 insert into public.finance_recurring_executions(user_id,schedule_id,due_on,transaction_id) values(v_user,p_schedule_id,p_due_on,v_tx);
 if v_item.frequency='daily' then v_next:=p_due_on+1;
 elsif v_item.frequency='weekly' then v_next:=p_due_on+7;
 else
  v_month:=date_trunc('month',p_due_on)::date + case when v_item.frequency='monthly' then interval '1 month' else interval '1 year' end;
  v_next:=v_month + (least(v_item.anchor_day,extract(day from (v_month+interval '1 month - 1 day'))::int)-1);
 end if;
 v_before:=to_jsonb(v_item);
 update public.finance_recurring set next_due_on=v_next,revision=revision+1,updated_at=now() where user_id=v_user and id=p_schedule_id returning * into v_item;
 insert into public.finance_recurring_audit(user_id,schedule_id,revision,operation_id,before_data,after_data)
 values(v_user,p_schedule_id,v_item.revision,v_operation,v_before,to_jsonb(v_item));
 return jsonb_build_object('executed',true,'transaction_id',v_tx,'next_due_on',v_next);
end $$;
revoke all on function public.save_finance_recurring(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,text,text,date,boolean),
 public.execute_finance_recurring(uuid,date) from public,anon;
grant execute on function public.save_finance_recurring(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,text,text,date,boolean),
 public.execute_finance_recurring(uuid,date) to authenticated;
