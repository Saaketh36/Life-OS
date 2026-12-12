\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare v_account uuid; v_category uuid; v_due date; v_schedule uuid; v_tx uuid; v_response jsonb; v_balance bigint; v_paused uuid; v_paused_account uuid; v_paused_category uuid;
begin
 select id into v_account from public.finance_accounts where user_id=auth.uid() and name='Bank';
 select id into v_category from public.finance_categories where user_id=auth.uid() and kind='expense' limit 1;
 select (now() at time zone reporting_timezone)::date into v_due from public.profiles where user_id=auth.uid();
 v_response:=public.save_finance_recurring('28000000-0000-4000-8000-000000000001',null,null,'expense',250,v_account,null,v_category,'Recurring test','monthly',v_due,true);
 v_schedule:=(v_response->>'id')::uuid;
 v_response:=public.save_finance_recurring('28000000-0000-4000-8000-000000000001',null,null,'expense',250,v_account,null,v_category,'Recurring test','monthly',v_due,true);
 if not (v_response->>'replayed')::boolean then raise exception 'Schedule save replay failed'; end if;
 select (row->>'balance_minor')::bigint into v_balance from jsonb_array_elements(public.get_finance_account_balances()) row where row->>'id'=v_account::text;
 v_response:=public.execute_finance_recurring(v_schedule,v_due);
 if not (v_response->>'executed')::boolean then raise exception 'Due transaction was not executed'; end if;
 v_tx:=(v_response->>'transaction_id')::uuid;
 if (select (row->>'balance_minor')::bigint from jsonb_array_elements(public.get_finance_account_balances()) row where row->>'id'=v_account::text)<>v_balance-250 then raise exception 'Recurring balance mismatch'; end if;
 v_response:=public.execute_finance_recurring(v_schedule,v_due);
 if not (v_response->>'already_executed')::boolean or (select count(*) from public.finance_recurring_executions where schedule_id=v_schedule)<>1
 or (select count(*) from public.finance_transactions where id=v_tx)<>1 then raise exception 'Duplicate recurring execution'; end if;
 if (select count(*) from public.finance_recurring_audit where schedule_id=v_schedule)<>2 then raise exception 'Recurring audit missing or duplicated'; end if;
 begin
  perform public.save_finance_recurring(gen_random_uuid(),v_schedule,1,'expense',250,v_account,null,v_category,null,'monthly',v_due,false);
  raise exception 'Stale schedule revision accepted';
 exception when serialization_failure then null; end;
 v_paused_account:=(public.create_finance_account('28000000-0000-4000-8000-000000000003','Schedule account','wallet',0,'2026-01-01')->>'account_id')::uuid;
 v_paused_category:=(public.create_finance_category('28000000-0000-4000-8000-000000000004','Schedule category','expense')->>'category_id')::uuid;
 v_paused:=(public.save_finance_recurring('28000000-0000-4000-8000-000000000005',null,null,'expense',300,v_paused_account,null,v_paused_category,null,'monthly',v_due,true)->>'id')::uuid;
 perform public.update_finance_account('28000000-0000-4000-8000-000000000006',v_paused_account,1,'Schedule account',true);
 perform public.update_finance_category('28000000-0000-4000-8000-000000000007',v_paused_category,1,'Schedule category',true);
 v_response:=public.save_finance_recurring('28000000-0000-4000-8000-000000000008',v_paused,1,'expense',300,v_paused_account,null,v_paused_category,null,'monthly',v_due,false);
 if (v_response->>'revision')::int<>2 then raise exception 'Invalid-reference schedule could not be paused'; end if;
 begin
  perform public.save_finance_recurring('28000000-0000-4000-8000-000000000009',v_paused,2,'expense',300,v_paused_account,null,v_paused_category,null,'monthly',v_due,true);
  raise exception 'Invalid-reference schedule was enabled';
 exception when invalid_parameter_value then null; end;
 raise notice 'Recurrence due, balance, duplicate, audit, revision and invalid-reference pause assertions passed';
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from public.finance_recurring)<>0 or (select count(*) from public.finance_recurring_executions)<>0
 or (select count(*) from public.finance_recurring_audit)<>0 then raise exception 'Foreign recurring rows visible'; end if;
end $$;
rollback;
