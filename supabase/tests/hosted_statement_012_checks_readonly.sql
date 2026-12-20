-- Statement import 012. Run via psql -X -qAt -v ON_ERROR_STOP=1.
-- Set phase=pre and baseline_data='' first. Supply the returned digest for post.
-- Metadata and aggregate hashes only. Never run migration or fixture SQL here.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SET LOCAL timezone = 'UTC';
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

WITH input AS (
  SELECT :'phase'::text AS phase, :'baseline_data'::text AS baseline
), expected_history(version,name) AS (VALUES
  ('202611240001','core'), ('202611240002','finance'), ('202611240003','dashboard'),
  ('202611260004','finance_accounts'), ('202611260005','finance_categories'),
  ('202611260006','finance_analytics'), ('202611260007','finance_tags'),
  ('202611260008','finance_recurring'), ('202611260009','finance_goals'),
  ('202611270010','finance_recurring_anchor_and_replay')
  UNION ALL SELECT '202611270011','vault_core'
  UNION ALL SELECT '202612020012','finance_statement_import' FROM input WHERE phase='post'
), history_check AS (
  SELECT count(*) FILTER (WHERE expected.version IS NOT NULL AND actual.version IS NULL)::int AS missing,
    count(*) FILTER (WHERE expected.version IS NOT NULL AND actual.name IS DISTINCT FROM expected.name)::int AS mismatch,
    count(*) FILTER (WHERE expected.version IS NULL AND actual.version IS NOT NULL)::int AS unexpected,
    (SELECT count(*)::int FROM expected_history) AS expected_count,
    (SELECT count(*)::int FROM supabase_migrations.schema_migrations) AS actual_count
  FROM expected_history expected FULL JOIN supabase_migrations.schema_migrations actual USING(version)
), finance_writes(original,legacy) AS (VALUES
  ('create_finance_transaction','finance_import_create_transaction_legacy'),
  ('update_finance_transaction','finance_import_update_transaction_legacy'),
  ('void_finance_transaction','finance_import_void_transaction_legacy'),
  ('set_finance_transaction_tags','finance_import_set_tags_legacy'),
  ('execute_finance_recurring','finance_import_execute_recurring_legacy'),
  ('update_finance_account','finance_import_update_account_legacy')
), public_writes AS (
  SELECT f.original, p.* FROM finance_writes f
  JOIN pg_proc p ON p.pronamespace='public'::regnamespace AND p.proname=f.original
), protected_data(name,row_hash) AS (
  SELECT 'profiles',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.profiles t
  UNION ALL SELECT 'user_preferences',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.user_preferences t
  UNION ALL SELECT 'finance_account_audit',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_account_audit t
  UNION ALL SELECT 'finance_accounts',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_accounts t
  UNION ALL SELECT 'finance_budgets',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_budgets t
  UNION ALL SELECT 'finance_categories',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_categories t
  UNION ALL SELECT 'finance_category_audit',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_category_audit t
  UNION ALL SELECT 'finance_goal_audit',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_goal_audit t
  UNION ALL SELECT 'finance_goal_contributions',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_goal_contributions t
  UNION ALL SELECT 'finance_goals',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_goals t
  UNION ALL SELECT 'finance_operations',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_operations t
  UNION ALL SELECT 'finance_recurring',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_recurring t
  UNION ALL SELECT 'finance_recurring_audit',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_recurring_audit t
  UNION ALL SELECT 'finance_recurring_executions',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_recurring_executions t
  UNION ALL SELECT 'finance_tags',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_tags t
  UNION ALL SELECT 'finance_transaction_audit',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_transaction_audit t
  UNION ALL SELECT 'finance_transaction_tags',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_transaction_tags t
  UNION ALL SELECT 'finance_transactions',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.finance_transactions t
  UNION ALL SELECT 'vault_key_envelopes',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.vault_key_envelopes t
  UNION ALL SELECT 'vault_usage',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.vault_usage t
  UNION ALL SELECT 'vault_settings',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.vault_settings t
  UNION ALL SELECT 'vault_entries',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.vault_entries t
  UNION ALL SELECT 'vault_folders',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.vault_folders t
  UNION ALL SELECT 'vault_upload_reservations',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.vault_upload_reservations t
  UNION ALL SELECT 'vault_audit',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM public.vault_audit t
  UNION ALL SELECT 'storage.objects',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM storage.objects t
  UNION ALL SELECT 'storage.buckets',sha256(convert_to(to_jsonb(t)::text,'UTF8')) FROM storage.buckets t
  -- 012 moves six implementations to private and recreates the public signatures.
  UNION ALL SELECT 'write_contract',sha256(convert_to(jsonb_build_array(original,
    oidvectortypes(proargtypes),proargnames,pg_get_function_result(oid),pronargdefaults)::text,'UTF8'))
    FROM public_writes
  UNION ALL SELECT 'write_implementation',sha256(convert_to(jsonb_build_array(f.original,
    oidvectortypes(p.proargtypes),p.proargnames,pg_get_function_result(p.oid),p.prosecdef,
    p.proconfig,p.prosrc)::text,'UTF8'))
    FROM finance_writes f CROSS JOIN input i CROSS JOIN pg_proc p
    WHERE p.pronamespace=(CASE WHEN i.phase='pre' THEN 'public' ELSE 'private' END)::regnamespace
      AND p.proname=CASE WHEN i.phase='pre' THEN f.original ELSE f.legacy END
), relation_digests AS (
  SELECT name,count(*) AS rows,encode(sha256(string_agg(row_hash,''::bytea ORDER BY row_hash)),'hex') AS digest
  FROM protected_data GROUP BY name
), data_snapshot AS (
  SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(jsonb_build_array(name,rows,digest) ORDER BY name),'[]')::text,'UTF8')),'hex') AS fingerprint
  FROM relation_digests
), expected_rpcs(signature) AS (VALUES
  ('get_finance_import_context(jsonb)'),
  ('confirm_finance_import(uuid,jsonb)'),
  ('list_finance_import_batches(timestamptz,uuid,integer)'),
  ('get_finance_import_batch(uuid)'),
  ('rollback_finance_import(uuid,uuid)')
), rpc_check AS (
  SELECT count(*) AS found,
    count(*) FILTER (WHERE p.prosecdef AND p.proconfig=ARRAY['search_path=""']::text[]
      AND p.prorettype='jsonb'::regtype
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
      AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND EXISTS (SELECT FROM expected_rpcs WHERE to_regprocedure('public.'||signature)=p.oid)) AS valid
  FROM pg_proc p
  WHERE p.pronamespace='public'::regnamespace
    AND p.proname IN (SELECT split_part(signature,'(',1) FROM expected_rpcs)
), import_tables AS (
  SELECT c.oid, c.relname, c.relrowsecurity, n.nspname, c.relkind
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE (n.nspname='public' AND c.relname IN ('finance_import_batches','finance_import_sources','finance_import_rows'))
     OR (n.nspname='private' AND c.relname='finance_import_owner_state')
), table_check AS (
  SELECT count(*) AS found, count(*) FILTER (WHERE relkind='r'
    AND NOT EXISTS (
      SELECT FROM (VALUES ('anon'),('authenticated')) roles(role_name)
      WHERE has_table_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR has_any_column_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    )
    AND (nspname='private' OR (relrowsecurity AND
      (SELECT count(*)=1 AND bool_and(polcmd='r' AND polname=t.relname||'_owner_read'
        AND polroles=ARRAY['authenticated'::regrole::oid]
        AND pg_get_expr(polqual,polrelid)='(auth.uid() = user_id)')
       FROM pg_policy WHERE polrelid=t.oid)))
  ) AS valid FROM import_tables t
), helpers AS (
  SELECT count(*) AS found, count(*) FILTER (WHERE
    has_function_privilege('anon',p.oid,'EXECUTE') OR
    has_function_privilege('authenticated',p.oid,'EXECUTE')) AS exposed
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='private' AND starts_with(p.proname,'finance_import_')
), triggers AS (
  SELECT count(*) AS found, count(*) FILTER (WHERE tgenabled='O'
    AND tgfoid=to_regprocedure('private.finance_import_generation_trigger()')) AS valid
  FROM pg_trigger WHERE tgrelid='public.finance_transactions'::regclass
    AND tgname IN ('finance_import_generation_after_insert','finance_import_generation_after_update','finance_import_generation_after_delete')
), checks(name,ok) AS (
  SELECT 'history',missing=0 AND unexpected=0 AND mismatch=0 AND expected_count=actual_count FROM history_check
  UNION ALL SELECT 'preservation', CASE phase
    WHEN 'pre' THEN baseline='' WHEN 'post' THEN baseline=fingerprint ELSE false END FROM input,data_snapshot
  UNION ALL SELECT 'writes',count(*)=6 AND count(DISTINCT original)=6 AND
    bool_and(prosecdef AND proconfig=ARRAY['search_path=""']::text[]
      AND has_function_privilege('authenticated',oid,'EXECUTE')
      AND NOT has_function_privilege('anon',oid,'EXECUTE'))
    FROM public_writes
  UNION ALL SELECT 'tables',CASE WHEN phase='pre' THEN found=0 ELSE found=4 AND valid=4 END FROM input,table_check
  UNION ALL SELECT 'rpcs',CASE WHEN phase='pre' THEN found=0 ELSE found=5 AND valid=5 END FROM input,rpc_check
  UNION ALL SELECT 'helpers',CASE WHEN phase='pre' THEN found=0 ELSE found=9 AND exposed=0 END FROM input,helpers
  UNION ALL SELECT 'triggers',CASE WHEN phase='pre' THEN found=0 ELSE found=3 AND valid=3 END FROM input,triggers
)
SELECT CASE WHEN bool_and(ok IS TRUE) THEN 'PASS' ELSE 'FAIL' END,
  (SELECT fingerprint FROM data_snapshot),
  coalesce(string_agg(name,',' ORDER BY name) FILTER (WHERE ok IS NOT TRUE),'none')
FROM checks;
COMMIT;
