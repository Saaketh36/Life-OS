\set ON_ERROR_STOP on
-- Run after finance_smoke.sql; raises on any failed invariant.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare s jsonb; d jsonb; tx public.finance_transactions%rowtype; b public.finance_budgets%rowtype; r jsonb; pref_revision bigint;
begin
 if (select count(*) from public.user_preferences) <> 1 then
  raise exception 'Expected exactly one owner preference row';
 end if;
 select revision into strict pref_revision from public.user_preferences;
 r:=public.update_preferences(pref_revision,true,false,true);
 if r is distinct from jsonb_build_object('revision',pref_revision+1,'balance_hidden',true,
   'notifications_enabled',false,'generic_push_preview',true) then
  raise exception 'Reminder preference response mismatch';
 end if;
 begin
  perform public.update_preferences(pref_revision,false,true,false);
  raise exception 'Stale reminder update accepted';
 exception when serialization_failure then
  if sqlerrm <> 'REVISION_CONFLICT' then raise; end if;
 end;
 if not exists(select 1 from public.user_preferences where user_id=auth.uid()
    and balance_hidden and not notifications_enabled and generic_push_preview and revision=pref_revision+1) then
  raise exception 'Stale preference update changed privacy choices';
 end if;
 if (select count(*) from public.finance_transactions)<>3 then raise exception 'Duplicate transaction created'; end if;
 s:=public.get_finance_summary('2026-11-01','2026-12-01');
 if (s->>'balance_minor')::bigint<>160000 or (s->>'income_minor')::bigint<>10000 or (s->>'expense_minor')::bigint<>0 then raise exception 'Incorrect totals: %',s; end if;
 d:=public.get_dashboard_summary('2026-11-01','2026-12-01');
 if d->'summary'<>s then raise exception 'Dashboard differs from finance'; end if;
 select * into tx from public.finance_transactions where status='void';
 if tx.revision<>3 or (select count(*) from public.finance_transaction_audit where transaction_id=tx.id)<>3 then raise exception 'Audit missing'; end if;
 r:=public.void_finance_transaction('23000000-0000-4000-8000-000000000002',tx.id,2,'Entered in error');
 if not (r->>'replayed')::boolean then raise exception 'Void retry not replayed'; end if;
 begin
  perform public.create_finance_account('21000000-0000-4000-8000-000000000001','Different','bank',100000,'2026-01-01');
  raise exception 'Changed replay payload accepted';
 exception when unique_violation then null; end;
 select * into tx from public.finance_transactions where status='posted' limit 1;
 begin
  perform public.void_finance_transaction(gen_random_uuid(),tx.id,null,'Missing revision');
  raise exception 'Null revision accepted';
 exception when serialization_failure then null; end;
 begin
  perform public.void_finance_transaction(gen_random_uuid(),tx.id,99,'Stale revision');
  raise exception 'Stale revision accepted';
 exception when serialization_failure then null; end;
 select * into b from public.finance_budgets limit 1;
 begin
  perform public.save_finance_budget(gen_random_uuid(),b.id,null,b.period_start,b.category_id,70000);
  raise exception 'Null budget revision accepted';
 exception when serialization_failure then null; end;
 begin
  perform public.update_profile(null,'Owner','Asia/Kolkata',false);
  raise exception 'Null profile revision accepted';
 exception when serialization_failure then null; end;
 begin
  update public.finance_transactions set amount_minor=1 where id=tx.id;
  raise exception 'Direct mutation allowed';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.finance_accounts) or exists(select 1 from public.finance_transactions) or exists(select 1 from public.finance_budgets) then raise exception 'Foreign records visible'; end if;
 begin
  perform public.void_finance_transaction(gen_random_uuid(),tx.id,tx.revision,'Foreign void');
  raise exception 'Foreign void allowed';
 exception when no_data_found then null; end;
 perform set_config('request.jwt.claim.sub','',true);
 begin
  perform public.get_finance_summary('2026-11-01','2026-12-01');
  raise exception 'Unauthenticated summary allowed';
 exception when invalid_authorization_specification then null; end;
 raise notice 'Finance assertions passed: totals, dashboard, audit, replay, conflict, revisions, ownership, direct-write denial, authentication';
end $$;
rollback;
