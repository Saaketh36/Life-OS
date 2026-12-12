-- Phase 2 core finance schema and atomic operations.
create extension if not exists pgcrypto;
create type public.finance_account_kind as enum ('cash','bank','wallet');
create type public.finance_category_kind as enum ('income','expense');
create type public.finance_transaction_kind as enum ('income','expense','transfer');
create type public.finance_transaction_status as enum ('posted','void');

create table public.finance_accounts (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 name text not null check (char_length(name) between 1 and 60), kind public.finance_account_kind not null,
 currency text not null default 'INR' check (currency='INR'),
 opening_balance_minor bigint not null default 0, opened_on date not null default current_date,
 archived_at timestamptz, revision bigint not null default 1 check (revision>0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(user_id,id)
);
create table public.finance_categories (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 60), normalized_name text not null,
 kind public.finance_category_kind not null, archived_at timestamptz,
 revision bigint not null default 1 check(revision>0), created_at timestamptz not null default now(),
 unique(user_id,id), unique(user_id,kind,normalized_name)
);
create table public.finance_tags (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 40), normalized_name text not null,
 revision bigint not null default 1 check(revision>0), created_at timestamptz not null default now(),
 unique(user_id,id), unique(user_id,normalized_name)
);
create table public.finance_transactions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 kind public.finance_transaction_kind not null, amount_minor bigint not null check(amount_minor>0 and amount_minor<=100000000000000),
 account_id uuid not null, destination_account_id uuid, category_id uuid,
 occurred_at timestamptz not null, note text check(note is null or char_length(note)<=500),
 status public.finance_transaction_status not null default 'posted', revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(user_id,id),
 foreign key(user_id,account_id) references public.finance_accounts(user_id,id) on delete restrict,
 foreign key(user_id,destination_account_id) references public.finance_accounts(user_id,id) on delete restrict,
 foreign key(user_id,category_id) references public.finance_categories(user_id,id) on delete restrict,
 check ((kind='transfer' and destination_account_id is not null and destination_account_id<>account_id and category_id is null)
     or (kind in ('income','expense') and destination_account_id is null and category_id is not null))
);
create table public.finance_operations (
 user_id uuid not null references auth.users(id) on delete cascade, id uuid not null,
 command text not null, request_hash text not null, response jsonb,
 created_at timestamptz not null default now(), primary key(user_id,id)
);
create table public.finance_transaction_audit (
 id uuid primary key default gen_random_uuid(), user_id uuid not null, transaction_id uuid not null,
 revision bigint not null, operation_id uuid not null, actor text not null default 'user',
 reason text, before_data jsonb, after_data jsonb, recorded_at timestamptz not null default now(),
 foreign key(user_id,transaction_id) references public.finance_transactions(user_id,id) on delete restrict,
 foreign key(user_id,operation_id) references public.finance_operations(user_id,id) on delete restrict,
 unique(transaction_id,revision)
);
create table public.finance_transaction_tags (
 user_id uuid not null, transaction_id uuid not null, tag_id uuid not null,
 primary key(transaction_id,tag_id),
 foreign key(user_id,transaction_id) references public.finance_transactions(user_id,id) on delete cascade,
 foreign key(user_id,tag_id) references public.finance_tags(user_id,id) on delete restrict
);
create table public.finance_budgets (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 period_start date not null check(extract(day from period_start)=1), category_id uuid,
 limit_minor bigint not null check(limit_minor>0), revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(),
 foreign key(user_id,category_id) references public.finance_categories(user_id,id) on delete restrict
);
create unique index finance_budgets_scope_unique on public.finance_budgets(user_id,period_start,coalesce(category_id,'00000000-0000-0000-0000-000000000000'::uuid));
create index finance_transactions_history on public.finance_transactions(user_id,occurred_at desc,id desc);
create index finance_transactions_source on public.finance_transactions(user_id,account_id,occurred_at desc);
create index finance_transactions_destination on public.finance_transactions(user_id,destination_account_id,occurred_at desc) where destination_account_id is not null;
create index finance_transactions_category on public.finance_transactions(user_id,category_id,occurred_at desc) where category_id is not null;

alter table public.finance_accounts enable row level security;
alter table public.finance_categories enable row level security;
alter table public.finance_tags enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.finance_transaction_tags enable row level security;
alter table public.finance_budgets enable row level security;
alter table public.finance_operations enable row level security;
alter table public.finance_transaction_audit enable row level security;

create policy finance_accounts_read on public.finance_accounts for select to authenticated using(auth.uid()=user_id);
create policy finance_categories_read on public.finance_categories for select to authenticated using(auth.uid()=user_id);
create policy finance_tags_read on public.finance_tags for select to authenticated using(auth.uid()=user_id);
create policy finance_transactions_read on public.finance_transactions for select to authenticated using(auth.uid()=user_id);
create policy finance_tx_tags_read on public.finance_transaction_tags for select to authenticated using(auth.uid()=user_id);
create policy finance_budgets_read on public.finance_budgets for select to authenticated using(auth.uid()=user_id);
create policy finance_audit_read on public.finance_transaction_audit for select to authenticated using(auth.uid()=user_id);
revoke all on public.finance_accounts,public.finance_categories,public.finance_tags,public.finance_transactions,public.finance_transaction_tags,public.finance_budgets,public.finance_operations,public.finance_transaction_audit from anon,authenticated;
grant select on public.finance_accounts,public.finance_categories,public.finance_tags,public.finance_transactions,public.finance_transaction_tags,public.finance_budgets,public.finance_transaction_audit to authenticated;

create or replace function public.create_finance_account(p_operation_id uuid,p_name text,p_kind public.finance_account_kind,p_opening_balance_minor bigint,p_opened_on date)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_id uuid; v_hash text; v_existing public.finance_operations%rowtype; v_response jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_name,p_kind,p_opening_balance_minor,p_opened_on)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'create_account',v_hash) on conflict do nothing;
 select * into v_existing from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_existing.command<>'create_account' or v_existing.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_existing.response is not null then return v_existing.response||jsonb_build_object('replayed',true); end if;
 if p_name is null or char_length(trim(p_name)) not between 1 and 60 or p_opening_balance_minor is null or p_opened_on is null or p_opened_on>current_date then
 raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 insert into public.finance_accounts(user_id,name,kind,opening_balance_minor,opened_on)
 values(v_user,trim(p_name),p_kind,p_opening_balance_minor,p_opened_on) returning id into v_id;
 v_response:=jsonb_build_object('account_id',v_id,'revision',1,'opening_balance_minor',p_opening_balance_minor::text,'replayed',false);
 update public.finance_operations set response=v_response where user_id=v_user and id=p_operation_id;
 return v_response;
end $$;

create or replace function public.create_finance_category(p_operation_id uuid,p_name text,p_kind public.finance_category_kind)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_id uuid; v_name text:=trim(coalesce(p_name,'')); v_hash text; v_existing public.finance_operations%rowtype; v_response jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(v_name,p_kind)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'create_category',v_hash) on conflict do nothing;
 select * into v_existing from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_existing.command<>'create_category' or v_existing.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_existing.response is not null then return v_existing.response||jsonb_build_object('replayed',true); end if;
 if char_length(v_name) not between 1 and 60 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 insert into public.finance_categories(user_id,name,normalized_name,kind)
 values(v_user,v_name,lower(v_name),p_kind) returning id into v_id;
 v_response:=jsonb_build_object('category_id',v_id,'revision',1,'replayed',false);
 update public.finance_operations set response=v_response where user_id=v_user and id=p_operation_id;
 return v_response;
end $$;

create or replace function public.create_finance_transaction(
 p_operation_id uuid,p_kind public.finance_transaction_kind,p_amount_minor bigint,p_account_id uuid,
 p_destination_account_id uuid,p_category_id uuid,p_occurred_at timestamptz,p_note text default null
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid(); v_hash text; v_existing public.finance_operations%rowtype;
 v_tx uuid; v_response jsonb; v_account public.finance_accounts%rowtype;
 v_dest public.finance_accounts%rowtype; v_category public.finance_categories%rowtype;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_occurred_at,coalesce(p_note,''))::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash)
 values(v_user,p_operation_id,'create_transaction',v_hash) on conflict do nothing;
 select * into v_existing from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_existing.request_hash<>v_hash or v_existing.command<>'create_transaction' then
 raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_existing.response is not null then return v_existing.response || jsonb_build_object('replayed',true); end if;
 if p_amount_minor is null or p_amount_minor<=0 or p_amount_minor>100000000000000 or p_occurred_at is null or p_occurred_at>now()+interval '5 minutes' or p_note is not null and char_length(p_note)>500 then
 raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select * into v_account from public.finance_accounts where user_id=v_user and id=p_account_id for update;
 if not found or v_account.archived_at is not null or p_occurred_at::date<v_account.opened_on then raise exception using errcode='22023',message='INVALID_ACCOUNT'; end if;
 if p_kind='transfer' then
 if p_category_id is not null or p_destination_account_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select * into v_dest from public.finance_accounts where user_id=v_user and id=p_destination_account_id for update;
 if not found or v_dest.archived_at is not null or v_dest.id=v_account.id or p_occurred_at::date<v_dest.opened_on then raise exception using errcode='22023',message='INVALID_DESTINATION'; end if;
 else
 if p_destination_account_id is not null or p_category_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select * into v_category from public.finance_categories where user_id=v_user and id=p_category_id and kind::text=p_kind::text for update;
 if not found or v_category.archived_at is not null then raise exception using errcode='22023',message='INVALID_CATEGORY'; end if;
 end if;
 insert into public.finance_transactions(user_id,kind,amount_minor,account_id,destination_account_id,category_id,occurred_at,note)
 values(v_user,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_occurred_at,p_note) returning id into v_tx;
 insert into public.finance_transaction_audit(user_id,transaction_id,revision,operation_id,after_data)
 values(v_user,v_tx,1,p_operation_id,to_jsonb((select t from public.finance_transactions t where t.id=v_tx)));
 v_response:=jsonb_build_object('transaction_id',v_tx,'revision',1,'status','posted','amount_minor',p_amount_minor::text,'replayed',false);
 update public.finance_operations set response=v_response where user_id=v_user and id=p_operation_id;
 return v_response;
end $$;

create or replace function public.get_finance_summary(p_start date,p_end date)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_timezone text; v_income numeric; v_expense numeric; v_balance numeric;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_start is null or p_end is null or p_end<=p_start then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select reporting_timezone into v_timezone from public.profiles where user_id=v_user;
 select coalesce(sum(amount_minor),0) into v_income from public.finance_transactions where user_id=v_user and status='posted' and kind='income' and (occurred_at at time zone v_timezone)::date>=p_start and (occurred_at at time zone v_timezone)::date<p_end;
 select coalesce(sum(amount_minor),0) into v_expense from public.finance_transactions where user_id=v_user and status='posted' and kind='expense' and (occurred_at at time zone v_timezone)::date>=p_start and (occurred_at at time zone v_timezone)::date<p_end;
 select coalesce(sum(a.opening_balance_minor),0)+coalesce(sum(x.delta),0) into v_balance
 from public.finance_accounts a left join lateral (
  select coalesce(sum(case when t.kind='income' then t.amount_minor when t.kind='expense' then -t.amount_minor when t.account_id=a.id then -t.amount_minor else t.amount_minor end),0) as delta
  from public.finance_transactions t where t.user_id=v_user and t.status='posted' and (t.account_id=a.id or t.destination_account_id=a.id)
 ) x on true where a.user_id=v_user;
 return jsonb_build_object('period_start',p_start,'period_end',p_end,'timezone',v_timezone,'income_minor',v_income::text,'expense_minor',v_expense::text,'net_savings_minor',(v_income-v_expense)::text,'balance_minor',coalesce(v_balance,0)::text,'as_of',now());
end $$;

create or replace function public.update_finance_transaction(
 p_operation_id uuid,p_transaction_id uuid,p_expected_revision bigint,p_kind public.finance_transaction_kind,
 p_amount_minor bigint,p_account_id uuid,p_destination_account_id uuid,p_category_id uuid,
 p_occurred_at timestamptz,p_note text default null
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_hash text; v_op public.finance_operations%rowtype; v_tx public.finance_transactions%rowtype; v_before jsonb; v_result jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_transaction_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_transaction_id,p_expected_revision,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_occurred_at,coalesce(p_note,''))::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'update_transaction',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'update_transaction' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 select * into v_tx from public.finance_transactions where user_id=v_user and id=p_transaction_id for update;
 if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 if p_expected_revision is null or v_tx.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 if v_tx.status<>'posted' then raise exception using errcode='22023',message='TRANSACTION_VOID'; end if;
 if p_amount_minor is null or p_amount_minor<=0 or p_amount_minor>100000000000000 or p_occurred_at is null or p_occurred_at>now()+interval '5 minutes' or p_note is not null and char_length(p_note)>500 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 if p_kind='transfer' then
  if p_category_id is not null or p_destination_account_id is null or p_destination_account_id=p_account_id then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  if not exists(select 1 from public.finance_accounts a where a.user_id=v_user and a.id=p_account_id and a.archived_at is null and p_occurred_at::date>=a.opened_on)
   or not exists(select 1 from public.finance_accounts a where a.user_id=v_user and a.id=p_destination_account_id and a.archived_at is null and p_occurred_at::date>=a.opened_on) then raise exception using errcode='22023',message='INVALID_ACCOUNT'; end if;
 else
  if p_destination_account_id is not null or p_category_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  if not exists(select 1 from public.finance_accounts a where a.user_id=v_user and a.id=p_account_id and a.archived_at is null and p_occurred_at::date>=a.opened_on)
   or not exists(select 1 from public.finance_categories c where c.user_id=v_user and c.id=p_category_id and c.kind::text=p_kind::text and c.archived_at is null) then raise exception using errcode='22023',message='INVALID_ACCOUNT_OR_CATEGORY'; end if;
 end if;
 v_before:=to_jsonb(v_tx);
 update public.finance_transactions set kind=p_kind,amount_minor=p_amount_minor,account_id=p_account_id,destination_account_id=p_destination_account_id,category_id=p_category_id,occurred_at=p_occurred_at,note=p_note,revision=revision+1,updated_at=now()
 where user_id=v_user and id=p_transaction_id returning * into v_tx;
 insert into public.finance_transaction_audit(user_id,transaction_id,revision,operation_id,before_data,after_data)
 values(v_user,v_tx.id,v_tx.revision,p_operation_id,v_before,to_jsonb(v_tx));
 v_result:=jsonb_build_object('transaction_id',v_tx.id,'revision',v_tx.revision,'status',v_tx.status,'amount_minor',v_tx.amount_minor::text,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;

create or replace function public.void_finance_transaction(p_operation_id uuid,p_transaction_id uuid,p_expected_revision bigint,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_hash text; v_op public.finance_operations%rowtype; v_tx public.finance_transactions%rowtype; v_before jsonb; v_result jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_transaction_id is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 200 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_transaction_id,p_expected_revision,trim(p_reason))::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'void_transaction',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'void_transaction' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 select * into v_tx from public.finance_transactions where user_id=v_user and id=p_transaction_id for update;
 if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 if p_expected_revision is null or v_tx.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 if v_tx.status<>'posted' then raise exception using errcode='22023',message='TRANSACTION_VOID'; end if;
 v_before:=to_jsonb(v_tx);
 update public.finance_transactions set status='void',revision=revision+1,updated_at=now() where user_id=v_user and id=p_transaction_id returning * into v_tx;
 insert into public.finance_transaction_audit(user_id,transaction_id,revision,operation_id,reason,before_data,after_data)
 values(v_user,v_tx.id,v_tx.revision,p_operation_id,trim(p_reason),v_before,to_jsonb(v_tx));
 v_result:=jsonb_build_object('transaction_id',v_tx.id,'revision',v_tx.revision,'status',v_tx.status,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;

create or replace function public.save_finance_budget(p_operation_id uuid,p_budget_id uuid,p_expected_revision bigint,p_period_start date,p_category_id uuid,p_limit_minor bigint)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_hash text; v_op public.finance_operations%rowtype; v_budget public.finance_budgets%rowtype; v_result jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_period_start is null or extract(day from p_period_start)<>1 or p_limit_minor is null or p_limit_minor<=0 or p_category_id is not null and not exists(select 1 from public.finance_categories c where c.user_id=v_user and c.id=p_category_id and c.kind='expense' and c.archived_at is null) then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_budget_id,p_expected_revision,p_period_start,p_category_id,p_limit_minor)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'save_budget',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'save_budget' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 select * into v_budget from public.finance_budgets where user_id=v_user and period_start=p_period_start and category_id is not distinct from p_category_id for update;
 if p_budget_id is null then
  if found then raise exception using errcode='23505',message='BUDGET_EXISTS'; end if;
  insert into public.finance_budgets(user_id,period_start,category_id,limit_minor) values(v_user,p_period_start,p_category_id,p_limit_minor) returning * into v_budget;
 else
  if not found or v_budget.id<>p_budget_id then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
  if p_expected_revision is null or v_budget.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  update public.finance_budgets set limit_minor=p_limit_minor,revision=revision+1 where id=p_budget_id and user_id=v_user returning * into v_budget;
 end if;
 v_result:=jsonb_build_object('budget_id',v_budget.id,'revision',v_budget.revision,'period_start',v_budget.period_start,'category_id',v_budget.category_id,'limit_minor',v_budget.limit_minor::text,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;

revoke all on function public.create_finance_account(uuid,text,public.finance_account_kind,bigint,date) from public,anon;
revoke all on function public.create_finance_category(uuid,text,public.finance_category_kind) from public,anon;
revoke all on function public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) from public,anon;
revoke all on function public.get_finance_summary(date,date) from public,anon;
revoke all on function public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) from public,anon;
revoke all on function public.void_finance_transaction(uuid,uuid,bigint,text) from public,anon;
revoke all on function public.save_finance_budget(uuid,uuid,bigint,date,uuid,bigint) from public,anon;
grant execute on function public.create_finance_account(uuid,text,public.finance_account_kind,bigint,date) to authenticated;
grant execute on function public.create_finance_category(uuid,text,public.finance_category_kind) to authenticated;
grant execute on function public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) to authenticated;
grant execute on function public.get_finance_summary(date,date) to authenticated;
grant execute on function public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text) to authenticated;
grant execute on function public.void_finance_transaction(uuid,uuid,bigint,text) to authenticated;
grant execute on function public.save_finance_budget(uuid,uuid,bigint,date,uuid,bigint) to authenticated;

