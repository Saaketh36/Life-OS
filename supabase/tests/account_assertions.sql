\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare balances jsonb; v_account uuid; v_nonzero uuid; result jsonb;
begin
 balances:=public.get_finance_account_balances();
 if (select sum((row->>'balance_minor')::bigint) from jsonb_array_elements(balances) row)<>160000 then
  raise exception 'Per-account balances do not equal total summary'; end if;
 select id into v_nonzero from public.finance_accounts where user_id=auth.uid() and name='Bank';
 begin
  perform public.update_finance_account(gen_random_uuid(),v_nonzero,1,'Bank',true);
  raise exception 'Nonzero account was archived';
 exception when invalid_parameter_value then null; end;
 result:=public.create_finance_account(gen_random_uuid(),'Empty wallet','wallet',0,'2026-01-01');
 v_account:=(result->>'account_id')::uuid;
 result:=public.update_finance_account('25000000-0000-4000-8000-000000000001',v_account,1,'Savings wallet',true);
 if (result->>'revision')::bigint<>2 or result->>'archived_at' is null then raise exception 'Account edit/archive failed'; end if;
 result:=public.update_finance_account('25000000-0000-4000-8000-000000000001',v_account,1,'Savings wallet',true);
 if not (result->>'replayed')::boolean then raise exception 'Account replay failed'; end if;
 if (select count(*) from public.finance_account_audit where account_id=v_account)<>1 then raise exception 'Account audit missing'; end if;
 begin
  perform public.update_finance_account(gen_random_uuid(),v_account,1,'Stale name',false);
  raise exception 'Stale account revision accepted';
 exception when serialization_failure then null; end;
 raise notice 'Account balance, archive safeguard, idempotency, audit and conflict assertions passed';
end $$;
rollback;
