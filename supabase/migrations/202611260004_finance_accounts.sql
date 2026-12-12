-- Per-account balances and audited account edits; preserves existing rows.
create table public.finance_account_audit (
 id uuid primary key default gen_random_uuid(), user_id uuid not null,
 account_id uuid not null, revision bigint not null, operation_id uuid not null,
 before_data jsonb not null, after_data jsonb not null, recorded_at timestamptz not null default now(),
 foreign key(user_id,account_id) references public.finance_accounts(user_id,id) on delete restrict,
 foreign key(user_id,operation_id) references public.finance_operations(user_id,id) on delete restrict,
 unique(account_id,revision)
);
alter table public.finance_account_audit enable row level security;
create policy finance_account_audit_read on public.finance_account_audit for select to authenticated using(auth.uid()=user_id);
revoke all on public.finance_account_audit from anon,authenticated;
grant select on public.finance_account_audit to authenticated;

create or replace function public.get_finance_account_balances()
returns jsonb language sql stable security invoker set search_path=''
as $$
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',a.id,'name',a.name,'kind',a.kind,'opened_on',a.opened_on,'archived_at',a.archived_at,
  'revision',a.revision,'balance_minor',(a.opening_balance_minor+coalesce(x.delta,0))::text
 ) order by a.created_at,a.id),'[]'::jsonb)
 from public.finance_accounts a left join lateral (
  select coalesce(sum(case when t.kind='income' then t.amount_minor
    when t.kind='expense' then -t.amount_minor
    when t.account_id=a.id then -t.amount_minor else t.amount_minor end),0) delta
  from public.finance_transactions t where t.user_id=a.user_id and t.status='posted'
   and (t.account_id=a.id or t.destination_account_id=a.id)
 ) x on true where a.user_id=auth.uid()
$$;
revoke all on function public.get_finance_account_balances() from public,anon;
grant execute on function public.get_finance_account_balances() to authenticated;

create or replace function public.update_finance_account(
 p_operation_id uuid,p_account_id uuid,p_expected_revision bigint,p_name text,p_archive boolean
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_hash text; v_op public.finance_operations%rowtype;
 v_account public.finance_accounts%rowtype; v_before jsonb; v_result jsonb; v_delta bigint;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_account_id is null or p_expected_revision is null
  or p_archive is null or p_name is null or char_length(trim(p_name)) not between 1 and 60
  then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_account_id,p_expected_revision,trim(p_name),p_archive)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash)
 values(v_user,p_operation_id,'update_account',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'update_account' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 select * into v_account from public.finance_accounts where user_id=v_user and id=p_account_id for update;
 if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 if v_account.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 if p_archive and v_account.archived_at is null then
  select coalesce(sum(case when t.kind='income' then t.amount_minor
   when t.kind='expense' then -t.amount_minor
   when t.account_id=v_account.id then -t.amount_minor else t.amount_minor end),0)
  into v_delta from public.finance_transactions t where t.user_id=v_user and t.status='posted'
   and (t.account_id=v_account.id or t.destination_account_id=v_account.id);
  if v_account.opening_balance_minor+v_delta<>0 then
   raise exception using errcode='22023',message='ACCOUNT_BALANCE_NOT_ZERO';
  end if;
 end if;
 v_before:=to_jsonb(v_account);
 update public.finance_accounts set name=trim(p_name),
  archived_at=case when p_archive then coalesce(archived_at,now()) else null end,
  revision=revision+1,updated_at=now()
 where user_id=v_user and id=p_account_id returning * into v_account;
 insert into public.finance_account_audit(user_id,account_id,revision,operation_id,before_data,after_data)
 values(v_user,v_account.id,v_account.revision,p_operation_id,v_before,to_jsonb(v_account));
 v_result:=jsonb_build_object('account_id',v_account.id,'revision',v_account.revision,
  'archived_at',v_account.archived_at,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;
revoke all on function public.update_finance_account(uuid,uuid,bigint,text,boolean) from public,anon;
grant execute on function public.update_finance_account(uuid,uuid,bigint,text,boolean) to authenticated;
