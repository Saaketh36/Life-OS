\set ON_ERROR_STOP on
-- Exercise upgrade from the migration 008 routine inside a local, rolled-back transaction.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare v_account uuid; v_category uuid; v_schedule uuid; v_today date; v_response jsonb;
 v_op uuid := '28000000-0000-4000-8000-000000000010';
begin
 v_account := (public.create_finance_account(gen_random_uuid(),'Anchor test bank','bank',0,'2024-01-01')->>'account_id')::uuid;
 v_category := (public.create_finance_category(gen_random_uuid(),'Anchor test expense','expense')->>'category_id')::uuid;
 select (now() at time zone reporting_timezone)::date into v_today from public.profiles where user_id=auth.uid();
 v_response := public.save_finance_recurring(v_op,null,null,'expense',100,v_account,null,v_category,null,'monthly',v_today,true);
 v_schedule := (v_response->>'id')::uuid;
 perform public.update_finance_account(gen_random_uuid(),v_account,1,'Anchor test bank',true);
 perform set_config('lifeos.test_schedule',v_schedule::text,true);
end $$;

reset role;
\ir ../migrations/202611270010_finance_recurring_anchor_and_replay.sql
set local role authenticated;
do $$
declare v public.finance_recurring%rowtype; v_response jsonb;
 v_op uuid := '28000000-0000-4000-8000-000000000010';
begin
 select * into strict v from public.finance_recurring where id=current_setting('lifeos.test_schedule')::uuid;
 v_response := public.save_finance_recurring(v_op,null,null,'expense',100,v.account_id,null,v.category_id,null,'monthly',v.next_due_on,true);
 if v_response IS DISTINCT FROM jsonb_build_object('id',v.id,'revision',1,'replayed',true)
    or (select count(*) from public.finance_recurring_audit where schedule_id=v.id)<>1 then
  raise exception 'A committed schedule response was not replayed after its account was archived';
 end if;
 begin
  perform public.save_finance_recurring(v_op,null,null,'expense',101,v.account_id,null,v.category_id,null,'monthly',v.next_due_on,true);
  raise exception 'Operation ID was accepted with a different payload';
 exception when unique_violation then null; end;
 begin
  perform public.save_finance_recurring('28000000-0000-4000-8000-000000000011',null,null,'expense',100,v.account_id,null,v.category_id,null,'monthly',v.next_due_on,true);
  raise exception 'New save used an archived account';
 exception when invalid_parameter_value then null; end;
 perform public.update_finance_account(gen_random_uuid(),v.account_id,2,'Anchor test bank',false);
end $$;

reset role;
-- Simulate the state immediately after the 31 January occurrence advanced the due date.
update public.finance_recurring set next_due_on='2024-02-29', anchor_day=31
where id=current_setting('lifeos.test_schedule')::uuid;
do $$ begin
 if exists(select 1 from public.finance_operations where id='28000000-0000-4000-8000-000000000011') then
  raise exception 'Rejected save persisted an operation row';
 end if;
end $$;

set local role authenticated;
do $$
declare v public.finance_recurring%rowtype; v_response jsonb;
begin
 select * into strict v from public.finance_recurring where id=current_setting('lifeos.test_schedule')::uuid;
 perform public.save_finance_recurring(gen_random_uuid(),v.id,1,'expense',100,v.account_id,null,v.category_id,'Paused','monthly',v.next_due_on,false);
 begin
  perform public.save_finance_recurring(gen_random_uuid(),v.id,1,'expense',100,v.account_id,null,v.category_id,'Stale edit','monthly',v.next_due_on,false);
  raise exception 'Stale recurrence revision was accepted';
 exception when serialization_failure then null; end;
 perform public.save_finance_recurring(gen_random_uuid(),v.id,2,'expense',100,v.account_id,null,v.category_id,'Resumed','monthly',v.next_due_on,true);
 v_response := public.execute_finance_recurring(v.id,v.next_due_on);
 if v_response->>'next_due_on' is distinct from '2024-03-31' then
  raise exception 'Editing a clamped schedule lost the original day-31 anchor';
 end if;
 perform public.save_finance_recurring(gen_random_uuid(),v.id,4,'expense',100,v.account_id,null,v.category_id,'Changed date','monthly','2024-04-20',true);
 if (select anchor_day from public.finance_recurring where id=v.id)<>20 then
  raise exception 'An explicit date change did not set a new anchor';
 end if;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.finance_recurring where id=v.id) then raise exception 'Another owner could read the schedule'; end if;
 begin
  perform public.save_finance_recurring(gen_random_uuid(),v.id,5,'expense',100,v.account_id,null,v.category_id,null,'monthly','2024-04-20',false);
  raise exception 'Another owner could change the schedule';
 exception when no_data_found then null; end;
 raise notice 'Migration 010 behavior passed: old receipt replay, rollback, conflict, anchor, explicit date change and owner isolation';
end $$;
rollback;
