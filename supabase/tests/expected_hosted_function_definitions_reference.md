# Expected local function definitions (comparison reference)

Generated verbatim from the named migration files. This is a reference only: **do not execute this file against hosted Supabase**. Compare each function body against the read-only diagnostic output. Raw and normalized hashes are over PostgreSQL `pg_proc.prosrc`, not over the CREATE FUNCTION wrapper.

## `private.handle_new_user()`

Source: `supabase/migrations/202611240001_core.sql`  
Expected local raw prosrc MD5: `baee30f7a4b1d40e63ae36e7d32a513b`  
Expected normalized prosrc MD5: `32194769cc375feb2a12cd8318f28590`

```sql
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.profiles(user_id) values (new.id) on conflict do nothing;
  insert into public.user_preferences(user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
```

## `public.create_finance_account(uuid,text,public.finance_account_kind,bigint,date)`

Source: `supabase/migrations/202611240002_finance.sql`  
Expected local raw prosrc MD5: `dbf4720c64b17ea41f5c0aec52664d69`  
Expected normalized prosrc MD5: `71e8da64d478a8d0d5705751e826790b`

```sql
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
```

## `public.create_finance_category(uuid,text,public.finance_category_kind)`

Source: `supabase/migrations/202611240002_finance.sql`  
Expected local raw prosrc MD5: `5a01d3b276b3fc43b9c5368aa7c18b11`  
Expected normalized prosrc MD5: `2feb20e31ba70bae7cc998facc6367c8`

```sql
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
```

## `public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text)`

Source: `supabase/migrations/202611240002_finance.sql`  
Expected local raw prosrc MD5: `3f602e348d24d9efca739ee59fea334c`  
Expected normalized prosrc MD5: `07f0ae8ed7aa5ab4f4c2fc689972767a`

```sql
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
```

## `public.get_dashboard_summary(date,date)`

Source: `supabase/migrations/202611240003_dashboard.sql`  
Expected local raw prosrc MD5: `baf6ae97ff407a58925bbf417bd1ef39`  
Expected normalized prosrc MD5: `d3d25a9f6d784c422bd71a4dec06e291`

```sql
create or replace function public.get_dashboard_summary(p_period_start date,p_period_end date)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_profile public.profiles%rowtype; v_summary jsonb; v_budgets jsonb; v_recent jsonb; v_period_start timestamptz; v_period_end timestamptz;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_period_start is null or p_period_end is null or p_period_end<=p_period_start then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select * into v_profile from public.profiles where user_id=v_user;
 if not found then raise exception using errcode='P0002',message='PROFILE_NOT_FOUND'; end if;
 v_summary:=public.get_finance_summary(p_period_start,p_period_end);
 v_period_start:=p_period_start::timestamp at time zone v_profile.reporting_timezone;
 v_period_end:=p_period_end::timestamp at time zone v_profile.reporting_timezone;
 select coalesce(jsonb_agg(jsonb_build_object(
   'budget_id',b.id,'category_id',b.category_id,'category_name',coalesce(c.name,'Overall budget'),
   'limit_minor',b.limit_minor::text,'spent_minor',coalesce(x.spent,0)::text,'revision',b.revision
 ) order by b.category_id nulls first),'[]'::jsonb) into v_budgets
 from public.finance_budgets b left join public.finance_categories c on c.user_id=b.user_id and c.id=b.category_id
 left join lateral(select coalesce(sum(t.amount_minor),0) as spent from public.finance_transactions t
   where t.user_id=v_user and t.status='posted' and t.kind='expense' and (b.category_id is null or t.category_id = b.category_id)
   and t.occurred_at>=v_period_start and t.occurred_at<v_period_end) x on true
 where b.user_id=v_user and b.period_start=p_period_start;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.occurred_at desc,q.id desc),'[]'::jsonb) into v_recent from
 (select id,kind::text as kind,amount_minor::text as amount_minor,occurred_at,note,status::text as status,revision
  from public.finance_transactions where user_id=v_user order by occurred_at desc,id desc limit 8) q;
 return jsonb_build_object(
   'profile',jsonb_build_object('display_name',v_profile.display_name,'reporting_timezone',v_profile.reporting_timezone,'privacy_mode',v_profile.privacy_mode,'revision',v_profile.revision),
   'summary',v_summary,'budgets',v_budgets,'recent_transactions',v_recent,'as_of',now()
 );
end $$;
```

## `public.get_finance_summary(date,date)`

Source: `supabase/migrations/202611240002_finance.sql`  
Expected local raw prosrc MD5: `21700da7e068a08169010ab286c308a0`  
Expected normalized prosrc MD5: `f0ef616b3695d6c87083fe0fb57aaf5a`

```sql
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
```

## `public.save_finance_budget(uuid,uuid,bigint,date,uuid,bigint)`

Source: `supabase/migrations/202611240002_finance.sql`  
Expected local raw prosrc MD5: `c7b3b487a64be8af7af4c6059b8ef235`  
Expected normalized prosrc MD5: `5a07794ca4cad4b1beb5a632533991e4`

```sql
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
```

## `public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text)`

Source: `supabase/migrations/202611240002_finance.sql`  
Expected local raw prosrc MD5: `9598d479838ad2cb19be9ba0b5f405a5`  
Expected normalized prosrc MD5: `3fdd162ab5399c050f63893fd64151c1`

```sql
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
```

## `public.update_preferences(bigint,boolean,boolean,boolean)`

Source: `supabase/migrations/202611240001_core.sql`  
Expected local raw prosrc MD5: `420ce4d484de444940a998398ddff4cd`  
Expected normalized prosrc MD5: `afa2e4e80674047603d26fbc3ae9e097`

```sql
create or replace function public.update_preferences(p_expected_revision bigint,p_balance_hidden boolean,p_notifications_enabled boolean,p_generic_push_preview boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); v_preferences public.user_preferences%rowtype;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 select * into v_preferences from public.user_preferences where user_id=v_user for update;
 if p_expected_revision is null or v_preferences.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 update public.user_preferences set balance_hidden=p_balance_hidden,notifications_enabled=p_notifications_enabled,generic_push_preview=p_generic_push_preview,revision=revision+1,updated_at=now() where user_id=v_user returning * into v_preferences;
 return jsonb_build_object('balance_hidden',v_preferences.balance_hidden,'notifications_enabled',v_preferences.notifications_enabled,'generic_push_preview',v_preferences.generic_push_preview,'revision',v_preferences.revision);
end $$;
```

## `public.update_profile(bigint,text,text,boolean)`

Source: `supabase/migrations/202611240001_core.sql`  
Expected local raw prosrc MD5: `da2fbb9d989b584142a3c278fb181611`  
Expected normalized prosrc MD5: `294e405f03206a17f05c5e5b7f8a2bd8`

```sql
create or replace function public.update_profile(p_expected_revision bigint,p_display_name text,p_reporting_timezone text,p_privacy_mode boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); v_profile public.profiles%rowtype;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_display_name is null or char_length(trim(p_display_name))>80 or p_reporting_timezone is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_reporting_timezone) then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select * into v_profile from public.profiles where user_id=v_user for update;
 if p_expected_revision is null or v_profile.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 update public.profiles set display_name=trim(p_display_name),reporting_timezone=p_reporting_timezone,privacy_mode=p_privacy_mode,revision=revision+1,updated_at=now() where user_id=v_user returning * into v_profile;
 return jsonb_build_object('display_name',v_profile.display_name,'reporting_timezone',v_profile.reporting_timezone,'privacy_mode',v_profile.privacy_mode,'revision',v_profile.revision);
end $$;
```

## `public.void_finance_transaction(uuid,uuid,bigint,text)`

Source: `supabase/migrations/202611240002_finance.sql`  
Expected local raw prosrc MD5: `0d03365b60145c44c29e38192ec192cb`  
Expected normalized prosrc MD5: `896c4de292ab45f71c96d02dd803ce6b`

```sql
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
```


