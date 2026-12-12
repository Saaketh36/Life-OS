-- Read-only diagnostic for the 11 hosted functions whose composite function
-- definition assertions failed in the original baseline run. Run in SQL Editor.
-- This query reads catalog metadata and function source only; it never reads
-- finance/profile rows, tokens, credentials, or runtime secrets.
WITH expected(signature,source_migration,expected_raw_md5,expected_format_md5,expected_security_definer,expected_volatility,expected_required_tokens) AS (VALUES
 ('private.handle_new_user()','202611240001_core.sql','baee30f7a4b1d40e63ae36e7d32a513b','32194769cc375feb2a12cd8318f28590',true,'v',ARRAY['public.profiles','public.user_preferences','onconflictdonothing']::text[]),
 ('public.create_finance_account(uuid,text,public.finance_account_kind,bigint,date)','202611240002_finance.sql','dbf4720c64b17ea41f5c0aec52664d69','71e8da64d478a8d0d5705751e826790b',true,'v',ARRAY['auth.uid()','extensions.digest','onconflictdonothing','v_existing.responseisnotnull','p_opening_balance_minor::text']::text[]),
 ('public.create_finance_category(uuid,text,public.finance_category_kind)','202611240002_finance.sql','5a01d3b276b3fc43b9c5368aa7c18b11','2feb20e31ba70bae7cc998facc6367c8',true,'v',ARRAY['auth.uid()','extensions.digest','onconflictdonothing','v_existing.responseisnotnull','normalized_name']::text[]),
 ('public.create_finance_transaction(uuid,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text)','202611240002_finance.sql','3f602e348d24d9efca739ee59fea334c','07f0ae8ed7aa5ab4f4c2fc689972767a',true,'v',ARRAY['auth.uid()','extensions.digest','onconflictdonothing','v_existing.responseisnotnull','v_account.archived_atisnotnull','finance_transaction_audit']::text[]),
 ('public.get_dashboard_summary(date,date)','202611240003_dashboard.sql','baf6ae97ff407a58925bbf417bd1ef39','d3d25a9f6d784c422bd71a4dec06e291',false,'s',ARRAY['auth.uid()','public.get_finance_summary','attimezonev_profile.reporting_timezone','amount_minor::text','limit8','recent_transactions']::text[]),
 ('public.get_finance_summary(date,date)','202611240002_finance.sql','21700da7e068a08169010ab286c308a0','f0ef616b3695d6c87083fe0fb57aaf5a',false,'s',ARRAY['auth.uid()','attimezonev_timezone','destination_account_id','::text','net_savings_minor']::text[]),
 ('public.save_finance_budget(uuid,uuid,bigint,date,uuid,bigint)','202611240002_finance.sql','c7b3b487a64be8af7af4c6059b8ef235','5a07794ca4cad4b1beb5a632533991e4',true,'v',ARRAY['p_expected_revisionisnull','isnotdistinctfromp_category_id','p_budget_idisnull']::text[]),
 ('public.update_finance_transaction(uuid,uuid,bigint,public.finance_transaction_kind,bigint,uuid,uuid,uuid,timestamptz,text)','202611240002_finance.sql','9598d479838ad2cb19be9ba0b5f405a5','3fdd162ab5399c050f63893fd64151c1',true,'v',ARRAY['p_expected_revisionisnull','v_tx.revision<>p_expected_revision','v_tx.status<>''posted''','finance_transaction_audit']::text[]),
 ('public.update_preferences(bigint,boolean,boolean,boolean)','202611240001_core.sql','420ce4d484de444940a998398ddff4cd','afa2e4e80674047603d26fbc3ae9e097',true,'v',ARRAY['p_expected_revisionisnull','forupdate','revision=revision+1']::text[]),
 ('public.update_profile(bigint,text,text,boolean)','202611240001_core.sql','da2fbb9d989b584142a3c278fb181611','294e405f03206a17f05c5e5b7f8a2bd8',true,'v',ARRAY['p_expected_revisionisnull','forupdate','pg_catalog.pg_timezone_names','revision=revision+1']::text[]),
 ('public.void_finance_transaction(uuid,uuid,bigint,text)','202611240002_finance.sql','0d03365b60145c44c29e38192ec192cb','896c4de292ab45f71c96d02dd803ce6b',true,'v',ARRAY['p_expected_revisionisnull','char_length(trim(p_reason))notbetween1and200','status=''void''','finance_transaction_audit']::text[])
),
catalog AS (
 SELECT e.*,p.oid,p.pronamespace,p.prosrc,p.proowner,p.prosecdef,p.provolatile,p.proconfig,p.proacl,l.lanname,
        pg_get_functiondef(p.oid) AS hosted_definition
 FROM expected e
 LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
 LEFT JOIN pg_language l ON l.oid=p.prolang
)
SELECT signature,
       source_migration AS expected_local_source,
       expected_raw_md5 AS expected_local_raw_md5,
       CASE WHEN oid IS NULL THEN NULL ELSE md5(prosrc) END AS hosted_raw_md5,
       expected_format_md5 AS expected_local_lineending_outer_whitespace_normalized_md5,
       CASE WHEN oid IS NULL THEN NULL ELSE md5(regexp_replace(regexp_replace(prosrc,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g')) END AS hosted_lineending_outer_whitespace_normalized_md5,
       CASE WHEN oid IS NULL THEN false ELSE md5(prosrc)=expected_raw_md5 END AS raw_source_matches,
       CASE WHEN oid IS NULL THEN false ELSE md5(regexp_replace(regexp_replace(prosrc,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g'))=expected_format_md5 END AS formatting_only_match,
       lanname AS language,
       prosecdef AS security_definer,
       expected_security_definer,
       provolatile AS volatility_code,
       expected_volatility,
       lanname='plpgsql' AS language_matches_expected,
       COALESCE(proconfig @> ARRAY['search_path=""']::text[],false) AS empty_search_path_matches_expected,
       CASE WHEN oid IS NULL THEN false ELSE NOT EXISTS(SELECT 1 FROM unnest(expected_required_tokens) token WHERE position(token IN regexp_replace(lower(prosrc),'[[:space:]]+','','g'))=0) END AS required_logic_tokens_match,
       CASE WHEN oid IS NULL THEN expected_required_tokens ELSE ARRAY(SELECT token FROM unnest(expected_required_tokens) token WHERE position(token IN regexp_replace(lower(prosrc),'[[:space:]]+','','g'))=0) END AS missing_required_tokens,
       pg_get_function_identity_arguments(oid) AS identity_arguments,
       pg_get_function_result(oid) AS result_type,
       proconfig AS function_settings,
       proacl AS function_acl,
       proowner::regrole::text AS function_owner,
       CASE WHEN oid IS NOT NULL THEN has_function_privilege('authenticated',oid,'EXECUTE') END AS authenticated_can_execute,
       CASE WHEN oid IS NOT NULL THEN has_function_privilege('anon',oid,'EXECUTE') END AS anon_can_execute,
       CASE WHEN oid IS NOT NULL THEN has_schema_privilege('authenticated',pronamespace,'USAGE') END AS authenticated_schema_usage,
       CASE WHEN oid IS NOT NULL THEN has_schema_privilege('anon',pronamespace,'USAGE') END AS anon_schema_usage,
       hosted_definition
FROM catalog
ORDER BY signature;
