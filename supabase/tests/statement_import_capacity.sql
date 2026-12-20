-- Disposable run_local_finance fixture only. All test writes roll back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL statement_timeout = '60s';
DO $$
DECLARE
  owner_id uuid := '10000000-0000-4000-8000-000000000001';
  bank uuid;
  food uuid;
  batch uuid := gen_random_uuid();
  undo uuid := gen_random_uuid();
  source jsonb;
  context jsonb;
  entries jsonb;
  request jsonb;
  reply jsonb;
  original_count integer;
  started timestamptz;
  confirm_ms integer;
  rollback_ms integer;
BEGIN
  IF current_database() !~ '^lifeos_advanced_[0-9]{14}_restore011$'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port() <> 55432 THEN
    RAISE EXCEPTION 'Requires the isolated 011 rehearsal copy';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  SELECT id INTO STRICT bank FROM public.finance_accounts WHERE user_id=owner_id AND name='Bank';
  SELECT id INTO STRICT food FROM public.finance_categories WHERE user_id=owner_id AND name='Food' AND kind='expense';
  SELECT count(*) INTO original_count FROM public.finance_transactions WHERE user_id=owner_id;
  source := jsonb_build_object('source_no',1,'account_id',bank,'format','csv','sheet_index',0,
    'file_sha256',repeat('7',64),'start','2026-11-25','end_exclusive','2026-11-26');
  context := public.get_finance_import_context(jsonb_build_array(source));
  IF context#>>'{sources,0,ledger_closing_minor}' IS DISTINCT FROM '80000' THEN
    RAISE EXCEPTION 'Unexpected initial ledger';
  END IF;
  -- 100 through 349 paise sum to 56,125. Keep values distinct to avoid intentional duplicates.
  source := source || jsonb_build_object('mode','verified','opening_minor','80000','closing_minor','23875',
    'acknowledge_unverified',false,'excluded_count',0);
  SELECT jsonb_agg(jsonb_build_object('action','create','category_id',food,'distinct_ack',false,
    'legs',jsonb_build_array(jsonb_build_object('source_no',1,'row_no',n,'booking_date','2026-11-25',
    'side','debit','amount_minor',(99+n)::text))) ORDER BY n) INTO entries FROM generate_series(1,250) n;
  request := jsonb_build_object('version',1,'snapshot',context->'snapshot','sources',jsonb_build_array(source),'entries',entries);
  BEGIN
    PERFORM public.confirm_finance_import(batch,jsonb_set(request,'{entries}',entries || jsonb_build_array(entries->0)));
    RAISE EXCEPTION 'Accepted 251 entries';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF sqlerrm <> 'IMPORT_LIMIT' THEN RAISE; END IF;
  END;
  started := clock_timestamp();
  reply := public.confirm_finance_import(batch,request);
  confirm_ms := round(extract(epoch FROM clock_timestamp()-started)*1000);
  IF reply->>'created_count' IS DISTINCT FROM '250' OR reply->>'state' IS DISTINCT FROM 'committed' THEN
    RAISE EXCEPTION 'Unexpected capacity receipt';
  END IF;
  reply := public.confirm_finance_import(batch,request);
  IF reply->>'replayed' IS DISTINCT FROM 'true' OR
    (SELECT count(*) FROM public.finance_transactions WHERE user_id=owner_id) <> original_count+250 THEN
    RAISE EXCEPTION 'Capacity retry duplicated or lost entries';
  END IF;
  started := clock_timestamp();
  reply := public.rollback_finance_import(undo,batch);
  rollback_ms := round(extract(epoch FROM clock_timestamp()-started)*1000);
  IF reply->>'void_count' IS DISTINCT FROM '250' OR reply->>'state' IS DISTINCT FROM 'rolled_back' THEN
    RAISE EXCEPTION 'Incomplete capacity rollback';
  END IF;
  reply := public.rollback_finance_import(undo,batch);
  IF reply->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Capacity rollback replay failed'; END IF;
  context := public.get_finance_import_context(jsonb_build_array(source));
  IF context#>>'{sources,0,ledger_closing_minor}' IS DISTINCT FROM '80000' THEN
    RAISE EXCEPTION 'Capacity rollback did not restore ledger balance';
  END IF;
  RAISE NOTICE 'Synthetic 250 entries: confirm % ms, rollback % ms',confirm_ms,rollback_ms;
END $$;
ROLLBACK;
