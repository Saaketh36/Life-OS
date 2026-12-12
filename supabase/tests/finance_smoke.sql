\set ON_ERROR_STOP on
insert into auth.users(id,email) values
 ('10000000-0000-4000-8000-000000000001','owner-a@example.test'),
 ('10000000-0000-4000-8000-000000000002','owner-b@example.test')
on conflict(id) do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select (public.create_finance_account('21000000-0000-4000-8000-000000000001','Bank','bank',100000,'2026-01-01'::date)->>'account_id') as account_a \gset
select (public.create_finance_account('21000000-0000-4000-8000-000000000002','Cash','cash',50000,'2026-01-01'::date)->>'account_id') as account_b \gset
select public.create_finance_account('21000000-0000-4000-8000-000000000001','Bank','bank',100000,'2026-01-01'::date) as account_replay;
select (public.create_finance_category('22000000-0000-4000-8000-000000000001','Food','expense')->>'category_id') as category_food \gset
select (public.create_finance_category('22000000-0000-4000-8000-000000000002','Salary','income')->>'category_id') as category_income \gset
select public.create_finance_transaction(
 '20000000-0000-4000-8000-000000000001','expense',12550,:'account_a'::uuid,null,:'category_food'::uuid,'2026-11-24T08:00:00Z'::timestamptz,'Lunch'
) as expense_response \gset
select public.create_finance_transaction(
 '20000000-0000-4000-8000-000000000001','expense',12550,:'account_a'::uuid,null,:'category_food'::uuid,'2026-11-24T08:00:00Z'::timestamptz,'Lunch'
) as expense_replay \gset
select public.create_finance_transaction(
 '20000000-0000-4000-8000-000000000002','transfer',20000,:'account_a'::uuid,:'account_b'::uuid,null,'2026-11-24T08:00:00Z'::timestamptz,'Move cash'
);
select public.create_finance_transaction(
 '20000000-0000-4000-8000-000000000003','income',10000,:'account_b'::uuid,null,:'category_income'::uuid,'2026-11-24T08:00:00Z'::timestamptz,'Allowance'
);
select (:'expense_replay'::jsonb->>'replayed')::boolean as replayed, count(*) as transaction_count
from public.finance_transactions where user_id=auth.uid();
select public.get_finance_summary('2026-01-01','2027-01-01');
select (:'expense_response'::jsonb->>'transaction_id') as expense_id \gset
select public.update_finance_transaction('23000000-0000-4000-8000-000000000001',:'expense_id'::uuid,1,'expense',13000,:'account_a'::uuid,null,:'category_food'::uuid,'2026-11-24T08:00:00Z'::timestamptz,'Lunch update');
select public.void_finance_transaction('23000000-0000-4000-8000-000000000002',:'expense_id'::uuid,2,'Entered in error');
select public.save_finance_budget('24000000-0000-4000-8000-000000000001',null,null,'2026-11-01'::date,:'category_food'::uuid,50000) as budget_result \gset
select (:'budget_result'::jsonb->>'budget_id') as budget_id \gset
select public.save_finance_budget('24000000-0000-4000-8000-000000000002',:'budget_id'::uuid,1,'2026-11-01'::date,:'category_food'::uuid,60000);
select public.get_finance_summary('2026-11-01','2026-12-01');
select public.get_dashboard_summary('2026-11-01','2026-12-01');
select count(*) as audit_revisions from public.finance_transaction_audit where transaction_id=:'expense_id'::uuid;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
select count(*) as owner_b_visible_accounts from public.finance_accounts;
select count(*) as owner_b_visible_transactions from public.finance_transactions;
reset role;
