-- Run through the secure backup script or psql with phase=pre|post, and
-- baseline_data and baseline_rpc (empty for pre, saved SHA-256 values for post).
-- One consistent, read-only snapshot. Only catalog metadata and hashes leave Postgres.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SET LOCAL timezone = 'UTC';
SET LOCAL datestyle = 'ISO, YMD';

WITH input AS (
  SELECT :'phase'::text AS phase, :'baseline_data'::text AS baseline_data, :'baseline_rpc'::text AS baseline_rpc
), history(version, name) AS (VALUES
  ('202611240001','core'), ('202611240002','finance'), ('202611240003','dashboard'),
  ('202611260004','finance_accounts'), ('202611260005','finance_categories'),
  ('202611260006','finance_analytics'), ('202611260007','finance_tags'),
  ('202611260008','finance_recurring'), ('202611260009','finance_goals')
  UNION ALL SELECT '202611270010','finance_recurring_anchor_and_replay' FROM input WHERE phase='post'
), history_counts AS (
  SELECT count(*) FILTER (WHERE missing) AS missing_count,
         count(*) FILTER (WHERE unexpected) AS unexpected_count
  FROM (
    SELECT e.version IS NOT NULL AND (m.version IS NULL OR e.name IS DISTINCT FROM m.name) AS missing,
           m.version IS NOT NULL AND e.version IS NULL AS unexpected
    FROM history e FULL JOIN supabase_migrations.schema_migrations m USING (version)
  ) compared
), routines(name, signature, arguments, pre_hash, post_hash) AS (VALUES
  ('save_finance_recurring', 'public.save_finance_recurring(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,text,text,date,boolean)',
    ARRAY['p_operation_id','p_id','p_expected_revision','p_kind','p_amount_minor','p_account_id','p_destination_account_id','p_category_id','p_note','p_frequency','p_next_due_on','p_active'],
    'd5196e4a558709d5975d999ee354ae280efa9db8628a4c28c661bf8c2218f5f7', '814063bb40927eebc3ffc6a4a5aecbe30bef86745af5ec26a41fb5167d0bfa9d'),
  ('execute_finance_recurring','public.execute_finance_recurring(uuid,date)', ARRAY['p_schedule_id','p_due_on'],
    '2c98f9245df6a51ce070470ec25a39f55fad9ce2bcd3bc9eed8d944ab16bd2c2', '2c98f9245df6a51ce070470ec25a39f55fad9ce2bcd3bc9eed8d944ab16bd2c2')
), routine_checks AS (
  SELECT r.name, p.oid, p.proowner, p.proacl::text AS acl,
         encode(sha256(convert_to(btrim(replace(p.prosrc, E'\r\n', E'\n'), E' \t\r\n'), 'UTF8')), 'hex') AS body_hash,
         CASE WHEN input.phase='pre' THEN r.pre_hash ELSE r.post_hash END AS expected_hash,
         COALESCE(p.prokind='f' AND p.provolatile='v' AND p.prosecdef AND NOT p.proretset
           AND NOT p.proisstrict AND p.pronargdefaults=0 AND p.prorettype='jsonb'::regtype
           AND p.proargnames=r.arguments AND p.proconfig=ARRAY['search_path=""']::text[]
           AND l.lanname='plpgsql', false) AS shape_ok,
         COALESCE(has_function_privilege('authenticated',p.oid,'EXECUTE')
           AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE WITH GRANT OPTION')
           AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
           AND NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
                           WHERE a.grantee=0 AND a.privilege_type='EXECUTE'), false) AS acl_ok
  FROM routines r CROSS JOIN input
  LEFT JOIN pg_proc p ON p.oid=to_regprocedure(r.signature)
  LEFT JOIN pg_language l ON l.oid=p.prolang
), protected_tables(name, policy) AS (VALUES
  ('finance_recurring','finance_recurring_read'),
  ('finance_recurring_executions','finance_recurring_executions_read'),
  ('finance_recurring_audit','finance_recurring_audit_read'),
  ('finance_operations',NULL)
), table_checks AS (
  SELECT t.name, COALESCE(c.relrowsecurity, false)
    AND COALESCE(p.policy_count=CASE WHEN t.policy IS NULL THEN 0 ELSE 1 END AND
      (t.policy IS NULL OR p.owner_read), false) AS policies_ok,
    COALESCE(has_table_privilege('authenticated', c.oid, 'SELECT')=(t.policy IS NOT NULL)
      AND NOT has_table_privilege('anon', c.oid, 'SELECT')
      AND NOT has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
      AND NOT has_table_privilege('anon', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
      AND NOT has_any_column_privilege('authenticated', c.oid, 'INSERT, UPDATE')
      AND NOT has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE'), false) AS acl_ok
  FROM protected_tables t
  LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||t.name)
  CROSS JOIN LATERAL (
    SELECT count(*) AS policy_count, bool_or(policyname=t.policy AND roles=ARRAY['authenticated']::name[]
      AND cmd='SELECT' AND permissive='PERMISSIVE' AND with_check IS NULL
      AND regexp_replace(qual, '[()[:space:]]', '', 'g') IN ('auth.uid=user_id','user_id=auth.uid')) AS owner_read
    FROM pg_policies WHERE schemaname='public' AND tablename=t.name
  ) p
), finance_rows(name, row_digest) AS (
  SELECT 'finance_account_audit', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_account_audit t
  UNION ALL
  SELECT 'finance_accounts', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_accounts t
  UNION ALL
  SELECT 'finance_budgets', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_budgets t
  UNION ALL
  SELECT 'finance_categories', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_categories t
  UNION ALL
  SELECT 'finance_category_audit', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_category_audit t
  UNION ALL
  SELECT 'finance_goal_audit', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_goal_audit t
  UNION ALL
  SELECT 'finance_goal_contributions', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_goal_contributions t
  UNION ALL
  SELECT 'finance_goals', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_goals t
  UNION ALL
  SELECT 'finance_operations', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_operations t
  UNION ALL
  SELECT 'finance_recurring', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_recurring t
  UNION ALL
  SELECT 'finance_recurring_audit', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_recurring_audit t
  UNION ALL
  SELECT 'finance_recurring_executions', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_recurring_executions t
  UNION ALL
  SELECT 'finance_tags', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_tags t
  UNION ALL
  SELECT 'finance_transaction_audit', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_transaction_audit t
  UNION ALL
  SELECT 'finance_transaction_tags', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_transaction_tags t
  UNION ALL
  SELECT 'finance_transactions', sha256(convert_to(to_jsonb(t)::text, 'UTF8')) FROM public.finance_transactions t
), relation_digests AS (
  SELECT name, count(*) AS row_count, encode(sha256(string_agg(row_digest, ''::bytea ORDER BY row_digest)), 'hex') AS digest
  FROM finance_rows GROUP BY name
), snapshots AS (
  -- Hashing sorted, fixed-length row hashes preserves multiplicity and avoids
  -- emitting contents or building one plaintext string of all financial rows.
  SELECT (SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(jsonb_build_array(name,row_count,digest) ORDER BY name),'[]')::text,'UTF8')),'hex')
          FROM relation_digests) AS data_sha,
         (SELECT encode(sha256(convert_to(jsonb_agg(jsonb_build_array(name,oid,proowner,acl) ORDER BY name)::text,'UTF8')),'hex')
          FROM routine_checks) AS rpc_sha
), checks(check_group, check_name, passed, expected, actual, details) AS (
  SELECT 'environment','read_only', current_setting('transaction_read_only')='on', 'on', current_setting('transaction_read_only'), 'Transaction is read only'
  UNION ALL
  SELECT 'environment','phase_and_baseline',
    (phase='pre' AND baseline_data='' AND baseline_rpc='') OR
    (phase='post' AND baseline_data ~ '^[a-f0-9]{64}$' AND baseline_rpc ~ '^[a-f0-9]{64}$'),
    'pre or post with valid checkpoint', phase, 'Post requires pre-migration SHA-256 values' FROM input
  UNION ALL
  SELECT 'migration_history','exact_history', missing_count=0 AND unexpected_count=0,
    (SELECT string_agg(version, ',' ORDER BY version) FROM history),
    format('missing_or_renamed=%s, unexpected=%s',missing_count,unexpected_count), 'Expected versions and filenames' FROM history_counts
  UNION ALL
  SELECT 'rpc_definition',name, COALESCE(body_hash=expected_hash AND shape_ok,false), expected_hash,
    COALESCE(body_hash,'missing'), 'Body, exact argument names, JSON result, volatility and security definer with empty search path' FROM routine_checks
  UNION ALL
  SELECT 'rpc_permissions',name, acl_ok, 'authenticated execute only for app roles',
    CASE WHEN acl_ok THEN 'matches' ELSE 'differs' END,'Includes no PUBLIC or anon execute and no grant option' FROM routine_checks
  UNION ALL
  SELECT 'rls',name, policies_ok AND acl_ok, 'expected owner read policy and table grants',
    format('policy=%s, acl=%s',policies_ok,acl_ok),'App roles cannot write directly' FROM table_checks
  UNION ALL
  SELECT 'preservation','finance_rows', CASE WHEN phase='pre' THEN true ELSE data_sha=baseline_data END,
    CASE WHEN phase='pre' THEN 'capture baseline' ELSE 'same SHA-256' END, data_sha,
    'All finance tables including schedules, audit, executions, receipts and ledger' FROM snapshots CROSS JOIN input
  UNION ALL
  SELECT 'preservation','rpc_identity_and_grants', CASE WHEN phase='pre' THEN true ELSE rpc_sha=baseline_rpc END,
    CASE WHEN phase='pre' THEN 'capture baseline' ELSE 'same SHA-256' END, rpc_sha,
    'Function OID, owner and ACL for both recurrence routines' FROM snapshots CROSS JOIN input
)
SELECT check_group,check_name,status,expected,actual,details
FROM (
  SELECT check_group,check_name,CASE WHEN passed IS TRUE THEN 'PASS' ELSE 'FAIL' END AS status,
    expected,actual,details,0 AS sort_group FROM checks
  UNION ALL
  SELECT 'overall','migration_010', CASE WHEN bool_and(passed IS TRUE) THEN 'PASS' ELSE 'FAIL' END,
    'zero failures',format('%s/%s passed',count(*) FILTER (WHERE passed IS TRUE),count(*)),
    'All migration 010 checks must pass',1 FROM checks
) result
ORDER BY sort_group, check_group, check_name;

COMMIT;
