-- Read-only consolidated post-migration verification for hosted LifeOS Finance.
-- Returns exactly one result table. It reads aggregate counts and PostgreSQL
-- catalog metadata only; it never selects financial/profile row contents.
-- Overall PASS means every listed assertion passed. Data preservation here is
-- a count-floor check against the verified pre-migration archive, not a
-- row-by-row identity proof.

WITH
expected_migrations(version, migration_name) AS (VALUES
 ('202611240001','core'),
 ('202611240002','finance'),
 ('202611240003','dashboard'),
 ('202611260004','finance_accounts'),
 ('202611260005','finance_categories'),
 ('202611260006','finance_analytics'),
 ('202611260007','finance_tags'),
 ('202611260008','finance_recurring'),
 ('202611260009','finance_goals')
),
migration_rows AS (
 SELECT e.version,
        e.migration_name,
        m.name AS recorded_name,
        m.version IS NOT NULL AND m.name=e.migration_name AS passed
 FROM expected_migrations e
 LEFT JOIN supabase_migrations.schema_migrations m ON m.version=e.version
),
migration_totals AS (
 SELECT (SELECT count(*)::integer FROM expected_migrations) AS expected_count,
        (SELECT count(*)::integer FROM supabase_migrations.schema_migrations) AS recorded_count,
        count(*) FILTER (WHERE recorded_name IS NULL)::integer AS missing_count,
        count(*) FILTER (WHERE recorded_name IS DISTINCT FROM migration_name)::integer AS mismatch_count
 FROM migration_rows
),
baseline(table_name, pre_migration_rows) AS (VALUES
 ('profiles',1::bigint),
 ('user_preferences',1::bigint),
 ('finance_accounts',5::bigint),
 ('finance_categories',6::bigint),
 ('finance_transactions',7::bigint),
 ('finance_budgets',0::bigint),
 ('finance_operations',19::bigint)
),
current_counts AS (
 SELECT 'profiles'::text AS table_name,count(*)::bigint AS current_rows FROM public.profiles
 UNION ALL SELECT 'user_preferences',count(*) FROM public.user_preferences
 UNION ALL SELECT 'finance_accounts',count(*) FROM public.finance_accounts
 UNION ALL SELECT 'finance_categories',count(*) FROM public.finance_categories
 UNION ALL SELECT 'finance_transactions',count(*) FROM public.finance_transactions
 UNION ALL SELECT 'finance_budgets',count(*) FROM public.finance_budgets
 UNION ALL SELECT 'finance_operations',count(*) FROM public.finance_operations
),
expected_tables(table_name,policy_name) AS (VALUES
 ('finance_tags','finance_tags_read'),
 ('finance_transaction_tags','finance_tx_tags_read'),
 ('finance_account_audit','finance_account_audit_read'),
 ('finance_category_audit','finance_category_audit_read'),
 ('finance_recurring','finance_recurring_read'),
 ('finance_recurring_executions','finance_recurring_executions_read'),
 ('finance_recurring_audit','finance_recurring_audit_read'),
 ('finance_goals','finance_goals_read'),
 ('finance_goal_contributions','finance_goal_contributions_read'),
 ('finance_goal_audit','finance_goal_audit_read')
),
table_security AS (
 SELECT e.table_name,
        COALESCE(c.relrowsecurity,false) AS rls_enabled,
        COALESCE(p.owner_select_policy,false) AS owner_select_policy,
        c.oid IS NOT NULL AND has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
        c.oid IS NOT NULL AND has_table_privilege('anon',c.oid,'SELECT') AS anon_select,
        c.oid IS NOT NULL
          AND NOT has_table_privilege('authenticated',c.oid,'INSERT')
          AND NOT has_table_privilege('authenticated',c.oid,'UPDATE')
          AND NOT has_table_privilege('authenticated',c.oid,'DELETE') AS authenticated_writes_denied,
        c.oid IS NOT NULL
          AND NOT has_table_privilege('anon',c.oid,'INSERT')
          AND NOT has_table_privilege('anon',c.oid,'UPDATE')
          AND NOT has_table_privilege('anon',c.oid,'DELETE') AS anon_writes_denied
 FROM expected_tables e
 LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||e.table_name)
 LEFT JOIN LATERAL (
   SELECT bool_or(p.cmd='SELECT'
     AND p.roles @> ARRAY['authenticated']::name[]
     AND position('auth.uid()' IN lower(COALESCE(p.qual,'')))>0
     AND position('user_id' IN lower(COALESCE(p.qual,'')))>0) AS owner_select_policy
   FROM pg_policies p
   WHERE p.schemaname='public' AND p.tablename=e.table_name AND p.policyname=e.policy_name
 ) p ON true
),
expected_routines(signature,expected_security_definer) AS (VALUES
 ('public.get_finance_account_balances()',false),
 ('public.update_finance_account(uuid,uuid,bigint,text,boolean)',true),
 ('public.update_finance_category(uuid,uuid,bigint,text,boolean)',true),
 ('public.get_finance_analytics(date,date)',false),
 ('public.create_finance_tag(uuid,text)',true),
 ('public.set_finance_transaction_tags(uuid,uuid,bigint,uuid[])',true),
 ('public.save_finance_recurring(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,text,text,date,boolean)',true),
 ('public.execute_finance_recurring(uuid,date)',true),
 ('public.save_finance_goal(uuid,uuid,bigint,text,bigint,date,boolean)',true),
 ('public.contribute_finance_goal(uuid,uuid,bigint,text)',true)
),
routine_security AS (
 SELECT e.signature,
        e.expected_security_definer,
        p.oid IS NOT NULL AS present,
        p.prosecdef AS security_definer,
        COALESCE(p.proconfig @> ARRAY['search_path=""']::text[],false) AS empty_search_path,
        p.oid IS NOT NULL AND has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
        p.oid IS NOT NULL AND has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute
 FROM expected_routines e
 LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
),
expected_columns(table_name,column_name,udt_name) AS (VALUES
 ('finance_categories','updated_at','timestamptz'),
 ('finance_account_audit','user_id','uuid'),
 ('finance_account_audit','account_id','uuid'),
 ('finance_account_audit','revision','int8'),
 ('finance_account_audit','operation_id','uuid'),
 ('finance_account_audit','before_data','jsonb'),
 ('finance_account_audit','after_data','jsonb'),
 ('finance_account_audit','recorded_at','timestamptz'),
 ('finance_category_audit','user_id','uuid'),
 ('finance_category_audit','category_id','uuid'),
 ('finance_category_audit','revision','int8'),
 ('finance_category_audit','operation_id','uuid'),
 ('finance_category_audit','before_data','jsonb'),
 ('finance_category_audit','after_data','jsonb'),
 ('finance_category_audit','recorded_at','timestamptz'),
 ('finance_recurring','user_id','uuid'),
 ('finance_recurring','kind','finance_transaction_kind'),
 ('finance_recurring','amount_minor','int8'),
 ('finance_recurring','account_id','uuid'),
 ('finance_recurring','destination_account_id','uuid'),
 ('finance_recurring','category_id','uuid'),
 ('finance_recurring','frequency','text'),
 ('finance_recurring','next_due_on','date'),
 ('finance_recurring','anchor_day','int2'),
 ('finance_recurring','active','bool'),
 ('finance_recurring','revision','int8'),
 ('finance_recurring_executions','user_id','uuid'),
 ('finance_recurring_executions','schedule_id','uuid'),
 ('finance_recurring_executions','due_on','date'),
 ('finance_recurring_executions','transaction_id','uuid'),
 ('finance_recurring_audit','user_id','uuid'),
 ('finance_recurring_audit','schedule_id','uuid'),
 ('finance_recurring_audit','revision','int8'),
 ('finance_recurring_audit','operation_id','uuid'),
 ('finance_recurring_audit','before_data','jsonb'),
 ('finance_recurring_audit','after_data','jsonb'),
 ('finance_goals','user_id','uuid'),
 ('finance_goals','name','text'),
 ('finance_goals','target_minor','int8'),
 ('finance_goals','target_on','date'),
 ('finance_goals','archived_at','timestamptz'),
 ('finance_goals','revision','int8'),
 ('finance_goal_contributions','user_id','uuid'),
 ('finance_goal_contributions','goal_id','uuid'),
 ('finance_goal_contributions','amount_minor','int8'),
 ('finance_goal_contributions','contributed_at','timestamptz'),
 ('finance_goal_contributions','operation_id','uuid'),
 ('finance_goal_audit','user_id','uuid'),
 ('finance_goal_audit','goal_id','uuid'),
 ('finance_goal_audit','revision','int8'),
 ('finance_goal_audit','operation_id','uuid'),
 ('finance_goal_audit','before_data','jsonb'),
 ('finance_goal_audit','after_data','jsonb')
),
column_compatibility AS (
 SELECT e.table_name,e.column_name,e.udt_name AS expected_type,c.udt_name AS actual_type,
        c.udt_name=e.udt_name AS compatible
 FROM expected_columns e
 LEFT JOIN information_schema.columns c
   ON c.table_schema='public' AND c.table_name=e.table_name AND c.column_name=e.column_name
),
expected_constraints(table_name,constraint_name) AS (VALUES
 ('finance_account_audit','finance_account_audit_account_id_revision_key'),
 ('finance_category_audit','finance_category_audit_category_id_revision_key'),
 ('finance_recurring_executions','finance_recurring_executions_pkey'),
 ('finance_recurring_executions','finance_recurring_executions_transaction_id_key'),
 ('finance_goal_contributions','finance_goal_contributions_user_id_operation_id_key')
),
constraint_checks AS (
 SELECT e.table_name,e.constraint_name,COALESCE(c.convalidated,false) AS validated
 FROM expected_constraints e
 LEFT JOIN pg_constraint c
   ON c.conrelid=to_regclass('public.'||e.table_name) AND c.conname=e.constraint_name
),
checks AS (
 SELECT 'environment'::text AS check_group,
        'postgres_server_version'::text AS check_name,
        'PASS'::text AS status,
        'server version available'::text AS expected,
        current_setting('server_version')::text AS actual,
        current_setting('server_version_num')::text AS details
 UNION ALL
 SELECT 'migration_history','migration_'||version,
        CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END,
        version||':'||migration_name,
        CASE WHEN recorded_name IS NULL THEN 'missing' ELSE version||':'||recorded_name END,
        'Version and recorded name must match.'
 FROM migration_rows
 UNION ALL
 SELECT 'migration_history','exact_history',
        CASE WHEN recorded_count=expected_count AND missing_count=0 AND mismatch_count=0 THEN 'PASS' ELSE 'FAIL' END,
        format('exactly %s expected migrations',expected_count),
        format('recorded=%s; missing=%s; name_mismatches=%s',recorded_count,missing_count,mismatch_count),
        'Detects missing, renamed and unexpected migration-history rows.'
 FROM migration_totals
 UNION ALL
 SELECT 'data_preservation','row_count_'||b.table_name,
        CASE WHEN c.current_rows>=b.pre_migration_rows THEN 'PASS' ELSE 'FAIL' END,
        'at least '||b.pre_migration_rows||' rows (pre-migration archive count)',
        c.current_rows::text,
        'Aggregate count only; does not prove row-by-row identity.'
 FROM baseline b JOIN current_counts c USING(table_name)
 UNION ALL
 SELECT 'rls',table_name,
        CASE WHEN rls_enabled AND owner_select_policy AND authenticated_select
                   AND NOT anon_select AND authenticated_writes_denied AND anon_writes_denied
             THEN 'PASS' ELSE 'FAIL' END,
        'RLS on; owner SELECT policy; authenticated SELECT; anon SELECT denied; direct writes denied',
        format('rls=%s; owner_policy=%s; auth_select=%s; anon_select=%s; auth_writes_denied=%s; anon_writes_denied=%s',
          rls_enabled,owner_select_policy,authenticated_select,anon_select,authenticated_writes_denied,anon_writes_denied),
        'New finance table policy and table grants.'
 FROM table_security
 UNION ALL
 SELECT 'rpc_permissions',signature,
        CASE WHEN present AND security_definer=expected_security_definer AND empty_search_path
                   AND authenticated_execute AND NOT anon_execute
             THEN 'PASS' ELSE 'FAIL' END,
        format('present; SECURITY DEFINER=%s; empty search_path; authenticated EXECUTE; anon EXECUTE denied',expected_security_definer),
        format('present=%s; SECURITY DEFINER=%s; empty_search_path=%s; authenticated_execute=%s; anon_execute=%s',
          present,COALESCE(security_definer::text,'missing'),empty_search_path,authenticated_execute,anon_execute),
        'Function signature, execution mode, search_path and effective grants.'
 FROM routine_security
 UNION ALL
 SELECT 'schema_compatibility',table_name||'.'||column_name,
        CASE WHEN compatible THEN 'PASS' ELSE 'FAIL' END,
        expected_type,
        COALESCE(actual_type,'missing'),
        'Required migration 004-009 column type.'
 FROM column_compatibility
 UNION ALL
 SELECT 'constraints',table_name||'.'||constraint_name,
        CASE WHEN validated THEN 'PASS' ELSE 'FAIL' END,
        'present and validated',
        CASE WHEN validated THEN 'present and validated' ELSE 'missing or unvalidated' END,
        'Critical uniqueness/primary-key constraint.'
 FROM constraint_checks
 UNION ALL
 SELECT 'schema_compatibility','finance_categories.updated_at',
        CASE WHEN EXISTS(SELECT 1 FROM information_schema.columns
                         WHERE table_schema='public' AND table_name='finance_categories' AND column_name='updated_at')
             THEN 'PASS' ELSE 'FAIL' END,
        'present',
        CASE WHEN EXISTS(SELECT 1 FROM information_schema.columns
                         WHERE table_schema='public' AND table_name='finance_categories' AND column_name='updated_at')
             THEN 'present' ELSE 'missing' END,
        'Category edit timestamp compatibility.'
),
overall AS (
 SELECT count(*) FILTER (WHERE status='PASS')::integer AS passed_count,
        count(*) FILTER (WHERE status='FAIL')::integer AS failed_count
 FROM checks
)
SELECT check_group,check_name,status,expected,actual,details
FROM (
 SELECT check_group,check_name,status,expected,actual,details,0 AS sort_group
 FROM checks
 UNION ALL
 SELECT 'overall','overall_status',
        CASE WHEN failed_count=0 THEN 'PASS' ELSE 'FAIL' END,
        'zero failed checks',
        format('passed=%s; failed=%s',passed_count,failed_count),
        CASE WHEN failed_count=0 THEN 'All production verification checks passed.'
             ELSE 'Review rows marked FAIL before treating production validation as complete.' END,
        1 AS sort_group
 FROM overall
) result
ORDER BY sort_group,check_group,check_name;
