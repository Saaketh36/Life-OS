-- Phase 3: compose module-owned reads into one freshness-stamped dashboard response.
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
revoke all on function public.get_dashboard_summary(date,date) from public,anon;
grant execute on function public.get_dashboard_summary(date,date) to authenticated;

