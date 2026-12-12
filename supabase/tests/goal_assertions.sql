\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare v_id uuid; v_result jsonb; v_balance text; v_total bigint;
begin
 v_balance:=public.get_finance_summary('2026-01-01','2027-01-01')->>'balance_minor';
 v_result:=public.save_finance_goal('29000000-0000-4000-8000-000000000001',null,null,'Emergency fund',100000,null,false);
 v_id:=(v_result->>'id')::uuid;
 v_result:=public.contribute_finance_goal('29000000-0000-4000-8000-000000000002',v_id,5000,'Allocated from existing funds');
 v_result:=public.contribute_finance_goal('29000000-0000-4000-8000-000000000002',v_id,5000,'Allocated from existing funds');
 if not (v_result->>'replayed')::boolean or (select count(*) from public.finance_goal_contributions where goal_id=v_id)<>1 then raise exception 'Goal contribution replay failed'; end if;
 if public.get_finance_summary('2026-01-01','2027-01-01')->>'balance_minor'<>v_balance then raise exception 'Contribution double counted in balance'; end if;
 v_result:=public.save_finance_goal(gen_random_uuid(),v_id,1,'Emergency fund',120000,null,true);
 if (v_result->>'revision')::int<>2 then raise exception 'Goal edit/archive failed'; end if;
 if (select count(*) from public.finance_goal_audit where goal_id=v_id)<>2 then raise exception 'Goal audit missing'; end if;
 begin
  perform public.contribute_finance_goal(gen_random_uuid(),v_id,100,null);
  raise exception 'Archived goal accepted contribution';
 exception when invalid_parameter_value then null; end;
 raise notice 'Goal allocation, replay, archive and balance assertions passed';
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$ begin
 if (select count(*) from public.finance_goals)<>0 or (select count(*) from public.finance_goal_contributions)<>0
 or (select count(*) from public.finance_goal_audit)<>0 then raise exception 'Foreign goals visible'; end if;
end $$;
rollback;
