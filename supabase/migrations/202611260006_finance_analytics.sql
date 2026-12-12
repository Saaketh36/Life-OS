-- Bounded, timezone-aware financial trends and budget history.
create or replace function public.get_finance_analytics(p_start date,p_end date)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_zone text; v_start timestamptz; v_end timestamptz;
 v_summary jsonb; v_months jsonb; v_categories jsonb; v_budgets jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_start is null or p_end is null or p_end<=p_start or p_end>p_start+interval '5 years' then
  raise exception using errcode='22023',message='INVALID_REPORTING_PERIOD'; end if;
 select reporting_timezone into v_zone from public.profiles where user_id=v_user;
 if v_zone is null then raise exception using errcode='P0002',message='PROFILE_NOT_FOUND'; end if;
 v_start:=p_start::timestamp at time zone v_zone;
 v_end:=p_end::timestamp at time zone v_zone;
 v_summary:=public.get_finance_summary(p_start,p_end);
 select coalesce(jsonb_agg(jsonb_build_object('month',m.month::date,
  'income_minor',coalesce(x.income_minor,0)::text,'expense_minor',coalesce(x.expense_minor,0)::text,
  'savings_minor',(coalesce(x.income_minor,0)-coalesce(x.expense_minor,0))::text) order by m.month),'[]'::jsonb)
 into v_months
 from generate_series(date_trunc('month',p_start::timestamp),date_trunc('month',(p_end-1)::timestamp),interval '1 month') m(month)
 left join lateral (
  select sum(t.amount_minor) filter(where t.kind='income') income_minor,
   sum(t.amount_minor) filter(where t.kind='expense') expense_minor
  from public.finance_transactions t where t.user_id=v_user and t.status='posted'
   and (t.occurred_at at time zone v_zone)::date>=greatest(p_start,m.month::date)
   and (t.occurred_at at time zone v_zone)::date<least(p_end,(m.month+interval '1 month')::date)
 ) x on true;
 select coalesce(jsonb_agg(jsonb_build_object('category_id',c.id,'name',c.name,
  'spent_minor',x.spent_minor::text) order by x.spent_minor desc,c.name),'[]'::jsonb)
 into v_categories from public.finance_categories c
 join lateral (
  select coalesce(sum(t.amount_minor),0) spent_minor from public.finance_transactions t
  where t.user_id=v_user and t.category_id=c.id and t.kind='expense' and t.status='posted'
   and t.occurred_at>=v_start and t.occurred_at<v_end
 ) x on x.spent_minor>0 where c.user_id=v_user and c.kind='expense';
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'period_start',b.period_start,
  'category_id',b.category_id,'category_name',coalesce(c.name,'Overall'),
  'limit_minor',b.limit_minor::text,'spent_minor',coalesce(x.spent_minor,0)::text,'revision',b.revision)
  order by b.period_start desc,b.category_id nulls first),'[]'::jsonb) into v_budgets
 from public.finance_budgets b left join public.finance_categories c on c.user_id=b.user_id and c.id=b.category_id
 left join lateral (
  select sum(t.amount_minor) spent_minor from public.finance_transactions t
  where t.user_id=v_user and t.kind='expense' and t.status='posted'
   and (b.category_id is null or t.category_id=b.category_id)
   and (t.occurred_at at time zone v_zone)::date>=b.period_start
   and (t.occurred_at at time zone v_zone)::date<(b.period_start+interval '1 month')::date
 ) x on true
 where b.user_id=v_user and b.period_start>=date_trunc('month',p_start::timestamp)::date
  and b.period_start<p_end;
 return jsonb_build_object('summary',v_summary,'months',v_months,'categories',v_categories,
  'budgets',v_budgets,'start',p_start,'end',p_end,'timezone',v_zone);
end $$;
revoke all on function public.get_finance_analytics(date,date) from public,anon;
grant execute on function public.get_finance_analytics(date,date) to authenticated;
