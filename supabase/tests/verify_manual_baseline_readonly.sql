-- Read-only verifier for production objects created manually by migrations 001-003.
-- Run this entire file in Supabase SQL Editor. It reads catalog metadata only and
-- returns a single PASS/STOP row; it never reads personal rows or changes schema.
-- Function fingerprints normalize only line endings and insignificant outer
-- whitespace; internal whitespace remains fingerprinted. Security metadata and critical logic tokens are
-- checked separately below.
WITH
expected_tables(table_name) AS (VALUES
 ('profiles'),('user_preferences'),('finance_accounts'),('finance_categories'),
 ('finance_tags'),('finance_transactions'),('finance_operations'),
 ('finance_transaction_audit'),('finance_transaction_tags'),('finance_budgets')
),
expected_columns(table_name,column_name) AS (VALUES
 ('profiles','user_id'),('profiles','display_name'),('profiles','reporting_timezone'),('profiles','currency'),('profiles','privacy_mode'),('profiles','revision'),('profiles','created_at'),('profiles','updated_at'),
 ('user_preferences','user_id'),('user_preferences','balance_hidden'),('user_preferences','notifications_enabled'),('user_preferences','generic_push_preview'),('user_preferences','revision'),('user_preferences','created_at'),('user_preferences','updated_at'),
 ('finance_accounts','id'),('finance_accounts','user_id'),('finance_accounts','name'),('finance_accounts','kind'),('finance_accounts','currency'),('finance_accounts','opening_balance_minor'),('finance_accounts','opened_on'),('finance_accounts','archived_at'),('finance_accounts','revision'),('finance_accounts','created_at'),('finance_accounts','updated_at'),
 ('finance_categories','id'),('finance_categories','user_id'),('finance_categories','name'),('finance_categories','normalized_name'),('finance_categories','kind'),('finance_categories','archived_at'),('finance_categories','revision'),('finance_categories','created_at'),
 ('finance_tags','id'),('finance_tags','user_id'),('finance_tags','name'),('finance_tags','normalized_name'),('finance_tags','revision'),('finance_tags','created_at'),
 ('finance_transactions','id'),('finance_transactions','user_id'),('finance_transactions','kind'),('finance_transactions','amount_minor'),('finance_transactions','account_id'),('finance_transactions','destination_account_id'),('finance_transactions','category_id'),('finance_transactions','occurred_at'),('finance_transactions','note'),('finance_transactions','status'),('finance_transactions','revision'),('finance_transactions','created_at'),('finance_transactions','updated_at'),
 ('finance_operations','user_id'),('finance_operations','id'),('finance_operations','command'),('finance_operations','request_hash'),('finance_operations','response'),('finance_operations','created_at'),
 ('finance_transaction_audit','id'),('finance_transaction_audit','user_id'),('finance_transaction_audit','transaction_id'),('finance_transaction_audit','revision'),('finance_transaction_audit','operation_id'),('finance_transaction_audit','actor'),('finance_transaction_audit','reason'),('finance_transaction_audit','before_data'),('finance_transaction_audit','after_data'),('finance_transaction_audit','recorded_at'),
 ('finance_transaction_tags','user_id'),('finance_transaction_tags','transaction_id'),('finance_transaction_tags','tag_id'),
 ('finance_budgets','id'),('finance_budgets','user_id'),('finance_budgets','period_start'),('finance_budgets','category_id'),('finance_budgets','limit_minor'),('finance_budgets','revision'),('finance_budgets','created_at')
),
expected_enums(type_name,labels) AS (VALUES
 ('finance_account_kind',ARRAY['cash','bank','wallet']::text[]),
 ('finance_category_kind',ARRAY['income','expense']::text[]),
 ('finance_transaction_kind',ARRAY['income','expense','transfer']::text[]),
 ('finance_transaction_status',ARRAY['posted','void']::text[])
),
expected_functions(signature,security_definer,volatility,required_tokens,normalized_source_md5) AS (VALUES
 ('private.touch_updated_at()',false,'v',ARRAY['new.updated_at=now()','returnnew']::text[],'b23115ca8a41026e9db270c3c85ae5d3'),
 ('private.handle_new_user()',true,'v',ARRAY['public.profiles','public.user_preferences','onconflictdonothing']::text[],'32194769cc375feb2a12cd8318f28590'),
 ('public.update_profile(bigint,text,text,boolean)',true,'v',ARRAY['p_expected_revisionisnull','forupdate','pg_catalog.pg_timezone_names','revision=revision+1']::text[],'294e405f03206a17f05c5e5b7f8a2bd8'),
 ('public.update_preferences(bigint,boolean,boolean,boolean)',true,'v',ARRAY['p_expected_revisionisnull','forupdate','revision=revision+1']::text[],'afa2e4e80674047603d26fbc3ae9e097'),
 ('public.create_finance_account(uuid,text,public.finance_account_kind,bigint,date)',true,'v',ARRAY['auth.uid()','extensions.digest','onconflictdonothing','v_existing.responseisnotnull','p_opening_balance_minor::text']::text[],'71e8da64d478a8d0d5705751e826790b'),
 ('public.create_finance_category(uuid,text,public.finance_category_kind)',true,'v',ARRAY['auth.uid()','extensions.digest','onconflictdonothing','v_existing.responseisnotnull','normalized_name']::text[],'2feb20e31ba70bae7cc998facc6367c8'),
 ('public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text)',true,'v',ARRAY['auth.uid()','extensions.digest','onconflictdonothing','v_existing.responseisnotnull','v_account.archived_atisnotnull','finance_transaction_audit']::text[],'07f0ae8ed7aa5ab4f4c2fc689972767a'),
 ('public.get_finance_summary(date,date)',false,'s',ARRAY['auth.uid()','attimezonev_timezone','destination_account_id','::text','net_savings_minor']::text[],'f0ef616b3695d6c87083fe0fb57aaf5a'),
 ('public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text)',true,'v',ARRAY['p_expected_revisionisnull','v_tx.revision<>p_expected_revision','v_tx.status<>''posted''','finance_transaction_audit']::text[],'3fdd162ab5399c050f63893fd64151c1'),
 ('public.void_finance_transaction(uuid,uuid,bigint,text)',true,'v',ARRAY['p_expected_revisionisnull','char_length(trim(p_reason))notbetween1and200','status=''void''','finance_transaction_audit']::text[],'896c4de292ab45f71c96d02dd803ce6b'),
 ('public.save_finance_budget(uuid,uuid,bigint,date,uuid,bigint)',true,'v',ARRAY['p_expected_revisionisnull','isnotdistinctfromp_category_id','p_budget_idisnull']::text[],'5a07794ca4cad4b1beb5a632533991e4'),
 ('public.get_dashboard_summary(date,date)',false,'s',ARRAY['auth.uid()','public.get_finance_summary','attimezonev_profile.reporting_timezone','amount_minor::text','limit8','recent_transactions']::text[],'d3d25a9f6d784c422bd71a4dec06e291')
),
expected_triggers(trigger_name,table_schema,table_name,function_signature,required_type_bits,forbidden_type_bits) AS (VALUES
 ('profiles_touch_updated_at','public','profiles','private.touch_updated_at()',19,0),
 ('user_preferences_touch_updated_at','public','user_preferences','private.touch_updated_at()',19,0),
 ('on_auth_user_created_lifeos','auth','users','private.handle_new_user()',5,2)
),
expected_constraint_counts(table_name,primary_count,foreign_count,check_count,unique_count) AS (VALUES
 ('profiles',1,1,3,0),('user_preferences',1,1,1,0),
 ('finance_accounts',1,1,3,1),('finance_categories',1,1,2,2),
 ('finance_tags',1,1,2,2),('finance_transactions',1,4,4,1),
 ('finance_operations',1,1,0,0),('finance_transaction_audit',1,2,0,1),
 ('finance_transaction_tags',1,2,0,0),('finance_budgets',1,2,3,0)
),
expected_constraint_fragments(table_name,constraint_type,fragment) AS (VALUES
 ('profiles','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('user_preferences','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('finance_accounts','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('finance_categories','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('finance_tags','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('finance_transactions','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('finance_transactions','f','foreignkey(user_id,account_id)referencesfinance_accounts(user_id,id)ondeleterestrict'),
 ('finance_transactions','f','foreignkey(user_id,destination_account_id)referencesfinance_accounts(user_id,id)ondeleterestrict'),
 ('finance_transactions','f','foreignkey(user_id,category_id)referencesfinance_categories(user_id,id)ondeleterestrict'),
 ('finance_operations','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('finance_transaction_audit','f','foreignkey(user_id,transaction_id)referencesfinance_transactions(user_id,id)ondeleterestrict'),
 ('finance_transaction_audit','f','foreignkey(user_id,operation_id)referencesfinance_operations(user_id,id)ondeleterestrict'),
 ('finance_transaction_tags','f','foreignkey(user_id,transaction_id)referencesfinance_transactions(user_id,id)ondeletecascade'),
 ('finance_transaction_tags','f','foreignkey(user_id,tag_id)referencesfinance_tags(user_id,id)ondeleterestrict'),
 ('finance_budgets','f','foreignkey(user_id)referencesauth.users(id)ondeletecascade'),
 ('finance_budgets','f','foreignkey(user_id,category_id)referencesfinance_categories(user_id,id)ondeleterestrict'),
 ('profiles','c','char_length(display_name)<=80'),('profiles','c','currency'),('profiles','c','inr'),('profiles','c','revision>0'),
 ('user_preferences','c','revision>0'),
 ('finance_accounts','c','char_length(name)>=1'),('finance_accounts','c','char_length(name)<=60'),('finance_accounts','c','currency'),('finance_accounts','c','inr'),('finance_accounts','c','revision>0'),
 ('finance_categories','c','char_length(name)>=1'),('finance_categories','c','char_length(name)<=60'),('finance_categories','c','revision>0'),
 ('finance_tags','c','char_length(name)>=1'),('finance_tags','c','char_length(name)<=40'),('finance_tags','c','revision>0'),
 ('finance_transactions','c','amount_minor>0'),('finance_transactions','c','char_length(note)<=500'),('finance_transactions','c','revision>0'),('finance_transactions','c','kind=''transfer'''),('finance_transactions','c','destination_account_id<>account_id'),
 ('finance_budgets','c','extract(dayfromperiod_start)=(1)::numeric'),('finance_budgets','c','limit_minor>0'),('finance_budgets','c','revision>0'),
 ('finance_accounts','u','unique(user_id,id)'),
 ('finance_categories','u','unique(user_id,id)'),('finance_categories','u','unique(user_id,kind,normalized_name)'),
 ('finance_tags','u','unique(user_id,id)'),('finance_tags','u','unique(user_id,normalized_name)'),
 ('finance_transactions','u','unique(user_id,id)'),('finance_transaction_audit','u','unique(transaction_id,revision)'),
 ('finance_operations','p','primarykey(user_id,id)'),('finance_transaction_tags','p','primarykey(transaction_id,tag_id)')
),
expected_indexes(index_name,is_unique,definition_fragment,predicate_fragment) AS (VALUES
 ('finance_budgets_scope_unique',true,'user_id,period_start,coalesce(category_id,''00000000-0000-0000-0000-000000000000''::uuid)',''),
 ('finance_transactions_history',false,'user_id,occurred_atdesc,iddesc',''),
 ('finance_transactions_source',false,'user_id,account_id,occurred_atdesc',''),
 ('finance_transactions_destination',false,'user_id,destination_account_id,occurred_atdesc','destination_account_idisnotnull'),
 ('finance_transactions_category',false,'user_id,category_id,occurred_atdesc','category_idisnotnull')
),
expected_policies(policy_name,table_name) AS (VALUES
 ('profiles_owner_read','profiles'),('preferences_owner_read','user_preferences'),
 ('finance_accounts_read','finance_accounts'),('finance_categories_read','finance_categories'),
 ('finance_tags_read','finance_tags'),('finance_transactions_read','finance_transactions'),
 ('finance_tx_tags_read','finance_transaction_tags'),('finance_budgets_read','finance_budgets'),
 ('finance_audit_read','finance_transaction_audit')
),
expected_policy_counts(table_name,policy_count) AS (VALUES
 ('profiles',1),('user_preferences',1),('finance_accounts',1),('finance_categories',1),
 ('finance_tags',1),('finance_transactions',1),('finance_operations',0),
 ('finance_transaction_audit',1),('finance_transaction_tags',1),('finance_budgets',1)
),
expected_read_tables(table_name) AS (VALUES
 ('profiles'),('user_preferences'),('finance_accounts'),('finance_categories'),('finance_tags'),
 ('finance_transactions'),('finance_transaction_audit'),('finance_transaction_tags'),('finance_budgets')
),
expected_later_objects(object_kind,object_name) AS (VALUES
 ('table','finance_account_audit'),('table','finance_category_audit'),
 ('table','finance_recurring'),('table','finance_recurring_executions'),('table','finance_recurring_audit'),
 ('table','finance_goals'),('table','finance_goal_contributions'),('table','finance_goal_audit'),
 ('column','finance_categories.updated_at'),('index','finance_recurring_due'),('index','finance_goal_contributions_goal'),
 ('policy','finance_account_audit_read'),('policy','finance_category_audit_read'),
 ('policy','finance_recurring_read'),('policy','finance_recurring_executions_read'),('policy','finance_recurring_audit_read'),
 ('policy','finance_goals_read'),('policy','finance_goal_contributions_read'),('policy','finance_goal_audit_read'),
 ('function','public.get_finance_account_balances()'),
 ('function','public.update_finance_account(uuid,uuid,bigint,text,boolean)'),
 ('function','public.update_finance_category(uuid,uuid,bigint,text,boolean)'),
 ('function','public.get_finance_analytics(date,date)'),('function','public.create_finance_tag(uuid,text)'),
 ('function','public.set_finance_transaction_tags(uuid,uuid,bigint,uuid[])'),
 ('function','public.save_finance_recurring(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,text,text,date,boolean)'),
 ('function','public.execute_finance_recurring(uuid,date)'),
 ('function','public.save_finance_goal(uuid,uuid,bigint,text,bigint,date,boolean)'),
 ('function','public.contribute_finance_goal(uuid,uuid,bigint,text)')
),
checks(check_group,object_name,ok) AS (
 SELECT 'tables',e.table_name,EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=e.table_name AND c.relkind IN ('r','p'))
 FROM expected_tables e
 UNION ALL
 SELECT 'extension','pgcrypto@extensions',EXISTS(
   SELECT 1 FROM pg_extension x JOIN pg_namespace n ON n.oid=x.extnamespace
   WHERE x.extname='pgcrypto' AND n.nspname='extensions')
 UNION ALL
 SELECT 'columns',e.table_name||'.'||e.column_name,EXISTS(
   SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
   WHERE n.nspname='public' AND c.relname=e.table_name AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped)
 FROM expected_columns e
 UNION ALL
 SELECT 'enum_labels',e.type_name,COALESCE((
   SELECT array_agg(en.enumlabel::text ORDER BY en.enumsortorder)=e.labels
   FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace JOIN pg_enum en ON en.enumtypid=t.oid
   WHERE n.nspname='public' AND t.typname=e.type_name),false)
 FROM expected_enums e
 UNION ALL
 SELECT 'function_definition',e.signature,COALESCE(
   p.prosecdef=e.security_definer AND p.provolatile=e.volatility AND l.lanname='plpgsql'
   AND COALESCE(p.proconfig @> ARRAY['search_path=""']::text[],false)
   AND md5(regexp_replace(regexp_replace(p.prosrc,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g'))=e.normalized_source_md5
   AND NOT EXISTS(SELECT 1 FROM unnest(e.required_tokens) token WHERE position(token IN regexp_replace(lower(p.prosrc),'[[:space:]]+','','g'))=0),false)
 FROM expected_functions e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
 LEFT JOIN pg_language l ON l.oid=p.prolang
 UNION ALL
 SELECT 'trigger',e.trigger_name,EXISTS(
   SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE t.tgname=e.trigger_name AND n.nspname=e.table_schema AND c.relname=e.table_name
    AND t.tgfoid=to_regprocedure(e.function_signature) AND t.tgenabled='O' AND NOT t.tgisinternal
    AND (t.tgtype::integer & e.required_type_bits)=e.required_type_bits
    AND (t.tgtype::integer & e.forbidden_type_bits)=0)
 FROM expected_triggers e
 UNION ALL
 SELECT 'constraint_counts',e.table_name||': expected p/f/c/u='||e.primary_count||'/'||e.foreign_count||'/'||e.check_count||'/'||e.unique_count||'; observed='||COALESCE((
   SELECT format('%s/%s/%s/%s',count(*) FILTER(WHERE con.contype='p'),count(*) FILTER(WHERE con.contype='f'),count(*) FILTER(WHERE con.contype='c'),count(*) FILTER(WHERE con.contype='u'))
   FROM pg_constraint con WHERE con.conrelid=to_regclass('public.'||e.table_name)),'missing table'),COALESCE(
   (SELECT count(*) FILTER(WHERE con.contype='p')=e.primary_count
    AND count(*) FILTER(WHERE con.contype='f')=e.foreign_count
    AND count(*) FILTER(WHERE con.contype='c')=e.check_count
    AND count(*) FILTER(WHERE con.contype='u')=e.unique_count
    FROM pg_constraint con WHERE con.conrelid=to_regclass('public.'||e.table_name)),false)
 FROM expected_constraint_counts e
 UNION ALL
 SELECT 'constraint_definition',e.table_name||':'||e.fragment||'; found='||COALESCE((SELECT string_agg(pg_get_constraintdef(con.oid),' | ')
   FROM pg_constraint con WHERE con.conrelid=to_regclass('public.'||e.table_name) AND con.contype=e.constraint_type),'none'),EXISTS(
   SELECT 1 FROM pg_constraint con WHERE con.conrelid=to_regclass('public.'||e.table_name)
    AND con.contype=e.constraint_type
    AND position(e.fragment IN regexp_replace(lower(pg_get_constraintdef(con.oid)),'[[:space:]]+','','g'))>0)
 FROM expected_constraint_fragments e
 UNION ALL
 SELECT 'index_definition',e.index_name,EXISTS(
   SELECT 1 FROM pg_class i JOIN pg_index x ON x.indexrelid=i.oid JOIN pg_namespace n ON n.oid=i.relnamespace
   WHERE n.nspname='public' AND i.relname=e.index_name AND x.indisvalid AND x.indisready AND x.indisunique=e.is_unique
    AND position(e.definition_fragment IN regexp_replace(lower(pg_get_indexdef(x.indexrelid)),'[[:space:]]+','','g'))>0
    AND (e.predicate_fragment='' OR position(e.predicate_fragment IN regexp_replace(lower(pg_get_expr(x.indpred,x.indrelid)),'[[:space:]]+','','g'))>0))
 FROM expected_indexes e
 UNION ALL
 SELECT 'policy_definition',e.policy_name,EXISTS(
   SELECT 1 FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=e.table_name AND p.policyname=e.policy_name
    AND p.cmd='SELECT' AND p.permissive='PERMISSIVE' AND p.roles @> ARRAY['authenticated']::name[] AND cardinality(p.roles)=1
    AND trim(both '()' from regexp_replace(lower(COALESCE(p.qual,'')),'[[:space:]]','','g'))='auth.uid()=user_id'
    AND p.with_check IS NULL)
 FROM expected_policies e
 UNION ALL
 SELECT 'policy_count',e.table_name,(SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=e.table_name)=e.policy_count
 FROM expected_policy_counts e
 UNION ALL
 SELECT 'rls_enabled',e.table_name,COALESCE((SELECT c.relrowsecurity FROM pg_class c WHERE c.oid=to_regclass('public.'||e.table_name)),false)
 FROM expected_tables e
 UNION ALL
 SELECT 'table_privileges',e.table_name,
   has_table_privilege('authenticated',to_regclass('public.'||e.table_name),'SELECT')
   AND NOT has_table_privilege('anon',to_regclass('public.'||e.table_name),'SELECT')
   AND NOT has_table_privilege('authenticated',to_regclass('public.'||e.table_name),'INSERT')
   AND NOT has_table_privilege('authenticated',to_regclass('public.'||e.table_name),'UPDATE')
   AND NOT has_table_privilege('authenticated',to_regclass('public.'||e.table_name),'DELETE')
   AND NOT has_table_privilege('anon',to_regclass('public.'||e.table_name),'INSERT')
   AND NOT has_table_privilege('anon',to_regclass('public.'||e.table_name),'UPDATE')
   AND NOT has_table_privilege('anon',to_regclass('public.'||e.table_name),'DELETE')
 FROM expected_read_tables e
 UNION ALL
 SELECT 'table_privileges','finance_operations_no_direct_access',
   NOT has_table_privilege('authenticated',to_regclass('public.finance_operations'),'SELECT')
   AND NOT has_table_privilege('anon',to_regclass('public.finance_operations'),'SELECT')
   AND NOT has_table_privilege('authenticated',to_regclass('public.finance_operations'),'INSERT')
   AND NOT has_table_privilege('authenticated',to_regclass('public.finance_operations'),'UPDATE')
   AND NOT has_table_privilege('authenticated',to_regclass('public.finance_operations'),'DELETE')
   AND NOT has_table_privilege('anon',to_regclass('public.finance_operations'),'INSERT')
   AND NOT has_table_privilege('anon',to_regclass('public.finance_operations'),'UPDATE')
   AND NOT has_table_privilege('anon',to_regclass('public.finance_operations'),'DELETE')
 UNION ALL
 SELECT 'function_privileges',e.signature,COALESCE(
   has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND NOT has_function_privilege('anon',p.oid,'EXECUTE'),false)
 FROM expected_functions e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
 WHERE e.signature LIKE 'public.%'
 UNION ALL
 SELECT 'later_migration_objects_absent',e.object_kind||':'||e.object_name,
   NOT CASE e.object_kind
     WHEN 'table' THEN to_regclass('public.'||e.object_name) IS NOT NULL
     WHEN 'column' THEN EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass('public.'||split_part(e.object_name,'.',1)) AND a.attname=split_part(e.object_name,'.',2) AND a.attnum>0 AND NOT a.attisdropped)
     WHEN 'index' THEN to_regclass('public.'||e.object_name) IS NOT NULL
     WHEN 'policy' THEN EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='public' AND p.policyname=e.object_name)
     WHEN 'function' THEN to_regprocedure(e.object_name) IS NOT NULL
     ELSE true END
 FROM expected_later_objects e
)
SELECT CASE WHEN count(*) FILTER (WHERE NOT ok)=0 THEN 'PASS' ELSE 'STOP' END AS result,
       count(*) AS checks_run,
       count(*) FILTER (WHERE NOT ok) AS failed_checks,
       COALESCE(string_agg(check_group||':'||object_name, '; ' ORDER BY check_group,object_name) FILTER (WHERE NOT ok),'none') AS failed_objects
FROM checks;
