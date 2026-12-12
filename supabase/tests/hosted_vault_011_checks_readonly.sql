-- Hosted migration 011 preflight/postflight. Run only with a PostgreSQL client.
-- Parameters: phase=pre|post, baseline_data='', baseline_rpcs=''. Save both
-- PASS-row actual values from pre and pass them back for post. This is READ ONLY.
-- Output contains catalog state and SHA-256 fingerprints, never row contents.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SET LOCAL timezone = 'UTC';

WITH input AS (
  SELECT :'phase'::text AS phase, :'baseline_data'::text AS baseline_data, :'baseline_rpcs'::text AS baseline_rpcs
), expected_history(version,name) AS (VALUES
  ('202611240001','core'), ('202611240002','finance'), ('202611240003','dashboard'),
  ('202611260004','finance_accounts'), ('202611260005','finance_categories'),
  ('202611260006','finance_analytics'), ('202611260007','finance_tags'),
  ('202611260008','finance_recurring'), ('202611260009','finance_goals'),
  ('202611270010','finance_recurring_anchor_and_replay')
  UNION ALL SELECT '202611270011','vault_core' FROM input WHERE phase='post'
), history_check AS (
  SELECT count(*) FILTER (WHERE expected.version IS NOT NULL AND actual.version IS NULL)::int AS missing,
    count(*) FILTER (WHERE expected.version IS NOT NULL AND actual.name IS DISTINCT FROM expected.name)::int AS mismatch,
    count(*) FILTER (WHERE expected.version IS NULL AND actual.version IS NOT NULL)::int AS unexpected,
    (SELECT count(*)::int FROM expected_history) AS expected_count,
    (SELECT count(*)::int FROM supabase_migrations.schema_migrations) AS actual_count
  FROM expected_history expected FULL JOIN supabase_migrations.schema_migrations actual USING(version)
), vault_tables(name) AS (VALUES
  ('vault_key_envelopes'),('vault_settings'),('vault_usage'),('vault_folders'),
  ('vault_entries'),('vault_upload_reservations'),('vault_audit')
), table_presence AS (
  SELECT count(*) FILTER (WHERE to_regclass('public.'||name) IS NOT NULL)::int AS present FROM vault_tables
), bucket_presence AS (
  SELECT count(*)::int AS present FROM storage.buckets WHERE id='lifeos-vault'
), storage_inventory AS (
  SELECT count(*) FILTER (WHERE COALESCE(metadata->>'size','') !~ '^[0-9]{1,12}$')::bigint AS unverifiable_objects,
    COALESCE(sum(CASE WHEN COALESCE(metadata->>'size','') ~ '^[0-9]{1,12}$'
      THEN (metadata->>'size')::bigint ELSE 0 END),0)::bigint AS object_bytes,
    count(*)::bigint AS object_count
  FROM storage.objects
), routine_specs(name,signature) AS (VALUES
  ('initialize_vault','public.initialize_vault(text,text,text)'),
  ('get_vault_envelope','public.get_vault_envelope()'),
  ('update_vault_envelope','public.update_vault_envelope(bigint,text,text,text)'),
  ('get_vault_usage','public.get_vault_usage()'),
  ('set_vault_quota','public.set_vault_quota(bigint)'),
  ('create_vault_folder','public.create_vault_folder(uuid,uuid,text)'),
  ('update_vault_folder','public.update_vault_folder(uuid,bigint,uuid,text,boolean)'),
  ('list_vault_folders','public.list_vault_folders()'),
  ('reserve_vault_entry','public.reserve_vault_entry(uuid,uuid,text,bigint,uuid,text,text)'),
  ('reserve_vault_note_revision','public.reserve_vault_note_revision(uuid,uuid,uuid,bigint,bigint,uuid,text,text)'),
  ('complete_vault_entry','public.complete_vault_entry(uuid)'),
  ('list_vault_entries','public.list_vault_entries()'),
  ('update_vault_entry','public.update_vault_entry(uuid,bigint,uuid,text,text)'),
  ('begin_delete_vault_entry','public.begin_delete_vault_entry(uuid,bigint)'),
  ('finish_delete_vault_entry','public.finish_delete_vault_entry(uuid)'),
  ('cancel_vault_upload','public.cancel_vault_upload(uuid)'),
  ('finish_cancel_vault_upload','public.finish_cancel_vault_upload(uuid)'),
  ('reconcile_vault_uploads','public.reconcile_vault_uploads()'),
  ('get_vault_audit','public.get_vault_audit(integer)'),
  ('vault_storage_can_upload','public.vault_storage_can_upload(text,text,jsonb)'),
  ('vault_storage_can_read','public.vault_storage_can_read(text,text)'),
  ('vault_storage_can_delete','public.vault_storage_can_delete(text,text)')
), routine_checks AS (
  SELECT r.name,p.oid,
    COALESCE(p.prosecdef AND p.proconfig=ARRAY['search_path=""']::text[],false) AS hardened,
    COALESCE(has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE WITH GRANT OPTION')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
        WHERE a.grantee=0 AND a.privilege_type='EXECUTE'),false) AS grants_ok
  FROM routine_specs r LEFT JOIN pg_proc p ON p.oid=to_regprocedure(r.signature)
), storage_commit_check AS (
  SELECT count(*)::int AS present, count(*) FILTER (WHERE t.tgenabled IN ('O','A') AND t.tgdeferrable AND t.tginitdeferred
    AND t.tgtype=21 AND t.tgconstraint<>0 AND position('lifeos-vault' in pg_get_triggerdef(t.oid))>0
    AND t.tgfoid=to_regprocedure('public.vault_check_storage_commit()'))::int AS valid
  FROM pg_trigger t WHERE t.tgrelid='storage.objects'::regclass AND t.tgname='lifeos_vault_check_storage_commit'
), private_vault_routines AS (
  SELECT p.oid,
    COALESCE(p.proconfig=ARRAY['search_path=""']::text[] AND p.prosecdef=r.definer
      AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE') AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
        WHERE a.grantee=0 AND a.privilege_type='EXECUTE'),false) AS hardened
  FROM (VALUES ('public.vault_check_storage_commit()',true),('public.vault_project_storage_inventory()',false),
    ('private.reserve_vault_entry_core(uuid,uuid,text,bigint,uuid,text,text,uuid,bigint)',false)) r(signature,definer)
  LEFT JOIN pg_proc p ON p.oid=to_regprocedure(r.signature)
), expected_columns(table_name,column_name,udt_name) AS (VALUES
  ('vault_key_envelopes','user_id','uuid'),('vault_key_envelopes','crypto_version','int2'),('vault_key_envelopes','kdf','text'),
  ('vault_key_envelopes','kdf_iterations','int4'),('vault_key_envelopes','salt','bytea'),('vault_key_envelopes','passphrase_wrap','bytea'),
  ('vault_key_envelopes','recovery_wrap','bytea'),('vault_key_envelopes','revision','int8'),('vault_key_envelopes','created_at','timestamptz'),('vault_key_envelopes','updated_at','timestamptz'),
  ('vault_settings','user_id','uuid'),('vault_settings','quota_bytes','int8'),('vault_settings','created_at','timestamptz'),('vault_settings','updated_at','timestamptz'),
  ('vault_usage','user_id','uuid'),('vault_usage','committed_bytes','int8'),('vault_usage','reserved_bytes','int8'),('vault_usage','updated_at','timestamptz'),
  ('vault_folders','id','uuid'),('vault_folders','user_id','uuid'),('vault_folders','parent_id','uuid'),('vault_folders','encrypted_name','bytea'),
  ('vault_folders','revision','int8'),('vault_folders','archived_at','timestamptz'),('vault_folders','created_at','timestamptz'),('vault_folders','updated_at','timestamptz'),
  ('vault_entries','id','uuid'),('vault_entries','user_id','uuid'),('vault_entries','folder_id','uuid'),('vault_entries','kind','text'),('vault_entries','object_key','text'),
  ('vault_entries','plaintext_bytes','int8'),('vault_entries','ciphertext_bytes','int8'),('vault_entries','accounted_bytes','int8'),('vault_entries','encrypted_metadata','bytea'),
  ('vault_entries','wrapped_data_key','bytea'),('vault_entries','state','text'),('vault_entries','revision','int8'),('vault_entries','created_at','timestamptz'),('vault_entries','updated_at','timestamptz'),
  ('vault_upload_reservations','id','uuid'),('vault_upload_reservations','user_id','uuid'),('vault_upload_reservations','operation_id','uuid'),
  ('vault_upload_reservations','request_hash','text'),('vault_upload_reservations','object_key','text'),('vault_upload_reservations','folder_id','uuid'),
  ('vault_upload_reservations','replaces_entry_id','uuid'),('vault_upload_reservations','replaces_revision','int8'),
  ('vault_upload_reservations','kind','text'),('vault_upload_reservations','plaintext_bytes','int8'),('vault_upload_reservations','ciphertext_bytes','int8'),
  ('vault_upload_reservations','accounted_bytes','int8'),('vault_upload_reservations','encrypted_metadata','bytea'),('vault_upload_reservations','wrapped_data_key','bytea'),
  ('vault_upload_reservations','state','text'),('vault_upload_reservations','expires_at','timestamptz'),('vault_upload_reservations','created_at','timestamptz'),('vault_upload_reservations','completed_at','timestamptz'),
  ('vault_audit','id','int8'),('vault_audit','user_id','uuid'),('vault_audit','entry_id','uuid'),('vault_audit','event','text'),('vault_audit','created_at','timestamptz')
), schema_check AS (
  SELECT count(*)::int AS expected,
    count(*) FILTER (WHERE c.column_name IS NOT NULL AND c.udt_name=e.udt_name)::int AS matched
  FROM expected_columns e LEFT JOIN information_schema.columns c
    ON c.table_schema='public' AND c.table_name=e.table_name AND c.column_name=e.column_name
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
), relation_digests AS (
  SELECT name,count(*) AS rows,encode(sha256(string_agg(row_hash,''::bytea ORDER BY row_hash)),'hex') AS digest
  FROM protected_data GROUP BY name
), data_snapshot AS (
  SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(jsonb_build_array(name,rows,digest) ORDER BY name),'[]')::text,'UTF8')),'hex') AS fingerprint
  FROM relation_digests
), finance_rpc_snapshot AS (
  SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(jsonb_build_array(p.oid::text,p.proname,p.proargnames,p.proowner,p.proacl::text,p.proconfig,
    encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')) ORDER BY p.oid),'[]')::text,'UTF8')),'hex') AS fingerprint
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND (p.proname LIKE 'finance_%' OR p.proname IN
    ('get_dashboard_summary','get_finance_summary','create_finance_account','create_finance_category','create_finance_transaction',
     'update_finance_transaction','void_finance_transaction','save_finance_budget','update_preferences','update_profile'))
), checks(group_name,check_name,passed,expected,actual,details) AS (
  SELECT 'environment','read_only',current_setting('transaction_read_only')='on','on',current_setting('transaction_read_only'),'No writes occur in this script'
  UNION ALL SELECT 'environment','phase_and_baseline',
    (phase='pre' AND baseline_data='' AND baseline_rpcs='') OR
    (phase='post' AND baseline_data~'^[a-f0-9]{64}$' AND baseline_rpcs~'^[a-f0-9]{64}$'),
    'pre empty baselines; post supplied SHA-256 values',phase,'Post compares protected rows and existing Finance RPC definitions' FROM input
  UNION ALL SELECT 'migration_history','exact_history',missing=0 AND mismatch=0 AND unexpected=0,
    expected_count::text,format('actual=%s missing=%s mismatch=%s unexpected=%s',actual_count,missing,mismatch,unexpected),
    'Requires production migrations 001-010 before Vault 011' FROM history_check CROSS JOIN input
  UNION ALL SELECT 'vault_state','preflight_no_partial_objects',
    CASE WHEN phase='pre' THEN (SELECT present FROM bucket_presence)=0 AND (SELECT present FROM table_presence)=0
      AND NOT EXISTS(SELECT 1 FROM routine_checks WHERE oid IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM private_vault_routines WHERE oid IS NOT NULL)
      AND (SELECT present FROM storage_commit_check)=0
      AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
        AND policyname IN ('lifeos_vault_insert_reserved_object','lifeos_vault_read_committed_object','lifeos_vault_delete_marked_object',
          'lifeos_vault_guard_insert','lifeos_vault_guard_select','lifeos_vault_guard_update','lifeos_vault_guard_delete',
          'lifeos_vault_guard_anon_insert','lifeos_vault_guard_anon_select','lifeos_vault_guard_anon_update','lifeos_vault_guard_anon_delete'))
      ELSE (SELECT present FROM bucket_presence)=1 AND (SELECT present FROM table_presence)=7
        AND NOT EXISTS(SELECT 1 FROM routine_checks WHERE oid IS NULL)
        AND NOT EXISTS(SELECT 1 FROM private_vault_routines WHERE oid IS NULL)
        AND (SELECT present FROM storage_commit_check)=1 END,
    CASE WHEN phase='pre' THEN 'no 011 objects' ELSE 'bucket, seven tables, 25 routines, and one Storage trigger' END,
    format('bucket=%s tables=%s routines=%s storage_trigger=%s', (SELECT present FROM bucket_presence),(SELECT present FROM table_presence),
      (SELECT count(*) FROM routine_checks WHERE oid IS NOT NULL)+(SELECT count(*) FROM private_vault_routines WHERE oid IS NOT NULL),
      (SELECT present FROM storage_commit_check)),
    'Pre rejects an unexpected partial apply; post requires all expected objects' FROM input
  UNION ALL SELECT 'storage','private_bucket_configuration',
    CASE WHEN phase='pre' THEN true ELSE EXISTS(SELECT 1 FROM storage.buckets b WHERE b.id='lifeos-vault'
      AND b.name='lifeos-vault' AND NOT b.public AND b.file_size_limit=10000028
      AND coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED'
      AND b.allowed_mime_types=ARRAY['application/octet-stream']::text[]) END,
    'private; 10,000,028 bytes; application/octet-stream; versioning disabled',
    CASE WHEN EXISTS(SELECT 1 FROM storage.buckets b WHERE b.id='lifeos-vault' AND NOT b.public
      AND b.file_size_limit=10000028 AND b.allowed_mime_types=ARRAY['application/octet-stream']::text[]
      AND coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED') THEN 'matches'
      ELSE 'missing or incompatible' END,'No public bucket or plaintext MIME type' FROM input
  UNION ALL SELECT 'storage','storage_commit_guard',
    CASE WHEN phase='pre' THEN has_table_privilege(current_user,'storage.objects','TRIGGER')
      AND (SELECT count(oid) FROM private_vault_routines)=0
      ELSE (SELECT valid FROM storage_commit_check)=1 AND (SELECT count(*) FROM private_vault_routines WHERE hardened)=3 END,
    CASE WHEN phase='pre' THEN 'migration role has TRIGGER on storage.objects and no Vault internals exist' ELSE 'one deferred Vault trigger; three hardened internal routines' END,
    CASE WHEN phase='pre' THEN format('role=%s trigger_privilege=%s',current_user,has_table_privilege(current_user,'storage.objects','TRIGGER'))
      ELSE format('triggers=%s private_routines=%s',(SELECT valid FROM storage_commit_check),(SELECT count(*) FROM private_vault_routines WHERE hardened)) END,
    'Checks that elevated Storage writes still enforce actual size, the project ceiling, and a live reservation' FROM input
  UNION ALL SELECT 'storage','project_storage_headroom',
    unverifiable_objects=0 AND object_bytes<=800000000,
    'known object sizes and at most 800,000,000 stored bytes',
    format('bytes=%s objects=%s unverifiable=%s',object_bytes,object_count,unverifiable_objects),
    'Storage object metadata subtotal; compare with the current Supabase dashboard usage before approval'
    FROM storage_inventory
  UNION ALL SELECT 'schema_compatibility','vault_column_types',
    CASE WHEN phase='pre' THEN true ELSE matched=expected END,expected::text,matched::text,
    'Required columns and PostgreSQL types for all seven Vault tables' FROM schema_check CROSS JOIN input
  UNION ALL SELECT 'schema_compatibility','no_plaintext_metadata_columns',
    CASE WHEN phase='pre' THEN true ELSE NOT EXISTS(SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name IN (SELECT name FROM vault_tables)
      AND column_name IN ('title','filename','file_name','category','tags','note','notes','expiry_date','mime_type')) END,
    'no plaintext title, filename, category, tags, note, expiry or MIME fields',
    CASE WHEN EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name IN (SELECT name FROM vault_tables)
      AND column_name IN ('title','filename','file_name','category','tags','note','notes','expiry_date','mime_type')) THEN 'found' ELSE 'none' END,
    'Sensitive metadata stays in authenticated ciphertext' FROM input
  UNION ALL SELECT 'constraints','keys_foreign_checks_and_indexes',
    CASE WHEN phase='pre' THEN true ELSE
      (SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
        WHERE n.nspname='public' AND t.relname LIKE 'vault_%' AND c.contype='p')=7
      AND (SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
        WHERE n.nspname='public' AND t.relname LIKE 'vault_%' AND c.contype='f')>=9
      AND (SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
        WHERE n.nspname='public' AND t.relname LIKE 'vault_%' AND c.contype='c')>=25
      AND (SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname IN
        ('vault_entries_owner_state_updated_idx','vault_reservations_owner_state_expiry_idx','vault_folders_owner_parent_idx','vault_audit_owner_created_idx'))=4 END,
    '7 primary keys, >=9 foreign keys, >=25 checks and 4 named indexes',
    CASE WHEN phase='pre' THEN 'not applied' ELSE 'see actual catalog counts' END,
    'Owner, revision, state, size and quota integrity constraints' FROM input
  UNION ALL SELECT 'rls','owner_select_and_no_direct_writes',
    CASE WHEN phase='pre' THEN true ELSE
      (SELECT count(*) FROM vault_tables t JOIN pg_class c ON c.oid=to_regclass('public.'||t.name) WHERE c.relrowsecurity)=7
      AND (SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename IN (SELECT name FROM vault_tables)
        AND p.cmd='SELECT' AND p.roles=ARRAY['authenticated']::name[] AND p.permissive='PERMISSIVE'
        AND lower(COALESCE(p.qual,'')) LIKE '%auth.uid%' AND lower(COALESCE(p.qual,'')) LIKE '%user_id%')=7
      AND NOT EXISTS(SELECT 1 FROM vault_tables t JOIN pg_class c ON c.oid=to_regclass('public.'||t.name)
        WHERE has_table_privilege('authenticated',c.oid,'INSERT, UPDATE, DELETE, TRUNCATE')
          OR has_table_privilege('anon',c.oid,'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')) END,
    'seven RLS tables with owner read policies; no anon or direct writes',
    CASE WHEN phase='pre' THEN 'not applied' ELSE 'catalog and ACL check' END,'RPC-only writes; authenticated owner reads' FROM input
  UNION ALL SELECT 'rls','storage_policies',
    CASE WHEN phase='pre' THEN true ELSE
      (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
        AND roles=ARRAY['authenticated']::name[] AND permissive='PERMISSIVE' AND (
          (policyname='lifeos_vault_insert_reserved_object' AND cmd='INSERT'
            AND lower(COALESCE(with_check,'')) LIKE '%bucket_id%' AND lower(COALESCE(with_check,'')) LIKE '%vault_storage_can_upload%') OR
          (policyname='lifeos_vault_read_committed_object' AND cmd='SELECT'
            AND lower(COALESCE(qual,'')) LIKE '%bucket_id%' AND lower(COALESCE(qual,'')) LIKE '%vault_storage_can_read%') OR
          (policyname='lifeos_vault_delete_marked_object' AND cmd='DELETE'
            AND lower(COALESCE(qual,'')) LIKE '%bucket_id%' AND lower(COALESCE(qual,'')) LIKE '%vault_storage_can_delete%')
        ))=3
      AND (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
        AND roles=ARRAY['authenticated']::name[] AND permissive='RESTRICTIVE' AND (
          (policyname='lifeos_vault_guard_insert' AND cmd='INSERT'
            AND lower(COALESCE(with_check,'')) LIKE '%vault_storage_can_upload%') OR
          (policyname='lifeos_vault_guard_select' AND cmd='SELECT'
            AND lower(COALESCE(qual,'')) LIKE '%bucket_id%' AND lower(COALESCE(qual,'')) LIKE '%vault_storage_can_read%') OR
          (policyname='lifeos_vault_guard_update' AND cmd='UPDATE'
            AND lower(COALESCE(qual,'')) LIKE '%is distinct from%' AND lower(COALESCE(qual,'')) LIKE '%lifeos-vault%'
            AND lower(COALESCE(with_check,'')) LIKE '%is distinct from%' AND lower(COALESCE(with_check,'')) LIKE '%lifeos-vault%') OR
          (policyname='lifeos_vault_guard_delete' AND cmd='DELETE'
            AND lower(COALESCE(qual,'')) LIKE '%bucket_id%' AND lower(COALESCE(qual,'')) LIKE '%vault_storage_can_delete%')
        ))=4
      AND (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
        AND roles=ARRAY['anon']::name[] AND permissive='RESTRICTIVE' AND (
          (policyname='lifeos_vault_guard_anon_insert' AND cmd='INSERT'
            AND lower(COALESCE(with_check,'')) LIKE '%is distinct from%' AND lower(COALESCE(with_check,'')) LIKE '%lifeos-vault%') OR
          (policyname='lifeos_vault_guard_anon_select' AND cmd='SELECT'
            AND lower(COALESCE(qual,'')) LIKE '%is distinct from%' AND lower(COALESCE(qual,'')) LIKE '%lifeos-vault%') OR
          (policyname='lifeos_vault_guard_anon_update' AND cmd='UPDATE'
            AND lower(COALESCE(qual,'')) LIKE '%is distinct from%' AND lower(COALESCE(qual,'')) LIKE '%lifeos-vault%'
            AND lower(COALESCE(with_check,'')) LIKE '%is distinct from%' AND lower(COALESCE(with_check,'')) LIKE '%lifeos-vault%') OR
          (policyname='lifeos_vault_guard_anon_delete' AND cmd='DELETE'
            AND lower(COALESCE(qual,'')) LIKE '%is distinct from%' AND lower(COALESCE(qual,'')) LIKE '%lifeos-vault%')
        ))=4 END,
    'three owner lifecycle policies, eight role-specific restrictive guards',
    CASE WHEN phase='pre' THEN 'not applied' ELSE (SELECT count(*)::text FROM pg_policies WHERE schemaname='storage'
      AND tablename='objects' AND policyname IN ('lifeos_vault_insert_reserved_object','lifeos_vault_read_committed_object','lifeos_vault_delete_marked_object',
        'lifeos_vault_guard_insert','lifeos_vault_guard_select','lifeos_vault_guard_update','lifeos_vault_guard_delete',
        'lifeos_vault_guard_anon_insert','lifeos_vault_guard_anon_select','lifeos_vault_guard_anon_update','lifeos_vault_guard_anon_delete')) END,
    'Restrictive guards prevent unrelated permissive policies from weakening Vault ownership' FROM input
  UNION ALL SELECT 'rpc_security','security_definer_and_empty_search_path',
    CASE WHEN phase='pre' THEN true ELSE (SELECT count(*) FROM routine_checks WHERE hardened)=22 END,
    '22 SECURITY DEFINER routines with empty search_path',
    (SELECT count(*)::text FROM routine_checks WHERE hardened),'Storage policy helpers and RPCs have hardened execution context' FROM input
  UNION ALL SELECT 'rpc_permissions','authenticated_only',
    CASE WHEN phase='pre' THEN true ELSE (SELECT count(*) FROM routine_checks WHERE grants_ok)=22 END,
    '22 routines callable by authenticated only; no PUBLIC, anon or grant option',
    (SELECT count(*)::text FROM routine_checks WHERE grants_ok),'No anonymous execution' FROM input
  UNION ALL SELECT 'preservation','profiles_and_finance_rows',
    CASE WHEN phase='pre' THEN true ELSE fingerprint=baseline_data END,
    CASE WHEN phase='pre' THEN 'capture preflight fingerprint' ELSE 'same SHA-256' END,fingerprint,
    'Hashes profiles, preferences and every existing Finance/recurring row; emits no row data' FROM data_snapshot CROSS JOIN input
  UNION ALL SELECT 'preservation','existing_finance_rpc_identity',
    CASE WHEN phase='pre' THEN true ELSE fingerprint=baseline_rpcs END,
    CASE WHEN phase='pre' THEN 'capture preflight fingerprint' ELSE 'same SHA-256' END,fingerprint,
    'Existing Finance function IDs, definitions, owners, arguments, ACL and search paths' FROM finance_rpc_snapshot CROSS JOIN input
)
SELECT group_name,check_name,status,expected,actual,details
FROM (
  SELECT group_name,check_name,CASE WHEN passed IS TRUE THEN 'PASS' ELSE 'FAIL' END AS status,
    expected,actual,details,0 AS sort_group FROM checks
  UNION ALL SELECT 'overall','migration_011',CASE WHEN bool_and(passed IS TRUE) THEN 'PASS' ELSE 'FAIL' END,
    'zero failures',format('%s/%s passed',count(*) FILTER(WHERE passed IS TRUE),count(*)),
    'Approval requires every preflight/postflight result to pass',1 FROM checks
) result
ORDER BY sort_group,group_name,check_name;

COMMIT;
