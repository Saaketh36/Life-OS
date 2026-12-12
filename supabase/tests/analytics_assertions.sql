\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare a jsonb;
begin
 a:=public.get_finance_analytics('2026-11-01','2026-12-01');
 if (a->'summary'->>'income_minor')::bigint<>10000 or (a->'summary'->>'expense_minor')::bigint<>0
  or jsonb_array_length(a->'months')<>1 or (a->'months'->0->>'savings_minor')::bigint<>10000
  or jsonb_array_length(a->'categories')<>0 or jsonb_array_length(a->'budgets')<>1
  or (a->'budgets'->0->>'limit_minor')::bigint<>60000
  then raise exception 'Analytics or budget history differs from posted transactions'; end if;
 begin
  perform public.get_finance_analytics('2026-12-01','2026-11-01');
  raise exception 'Invalid reporting range accepted';
 exception when invalid_parameter_value then null; end;
 raise notice 'Analytics, budget history and period assertions passed';
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$ declare a jsonb; begin
 a:=public.get_finance_analytics('2026-11-01','2026-12-01');
 if jsonb_array_length(a->'budgets')<>0 or jsonb_array_length(a->'categories')<>0 then
  raise exception 'Other owner analytics leaked'; end if;
end $$;
rollback;
