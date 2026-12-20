\set ON_ERROR_STOP on
begin;
do $$
begin
 if exists(select 1 from private.finance_import_owner_state where user_id='10000000-0000-4000-8000-000000000001') then
  raise exception 'Fixture unexpectedly has statement-import state before first preflight'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select public.get_finance_import_context(jsonb_build_array(jsonb_build_object('source_no',1,
 'account_id',(select id from public.finance_accounts where user_id='10000000-0000-4000-8000-000000000001' and name='Bank'),
 'format','csv','sheet_index',0,'file_sha256',repeat('c',64),'start','2026-11-25','end_exclusive','2026-11-26')));
reset role;
do $$
begin
 if exists(select 1 from private.finance_import_owner_state where user_id='10000000-0000-4000-8000-000000000001') then
  raise exception 'Read-only preflight created persistent owner state'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);

do $$
declare
 v_user uuid:='10000000-0000-4000-8000-000000000001';
 v_other uuid:='10000000-0000-4000-8000-000000000002';
 v_account uuid; v_category uuid; v_context jsonb; v_source jsonb; v_sources jsonb; v_entries jsonb; v_request jsonb;
 v_receipt jsonb; v_replay jsonb; v_detail jsonb; v_second_context jsonb; v_second_request jsonb;
 v_batch uuid:='26000000-0000-4000-8000-000000000001';
 v_rollback uuid:='26000000-0000-4000-8000-000000000002';
 v_failed_batch uuid:='26000000-0000-4000-8000-000000000003';
 v_transfer_batch uuid:='26000000-0000-4000-8000-000000000005';
 v_transfer_rollback uuid:='26000000-0000-4000-8000-000000000006';
 v_link_batch uuid:='26000000-0000-4000-8000-000000000007';
 v_link_rollback uuid:='26000000-0000-4000-8000-000000000008';
 v_cash uuid; v_transfer_tx uuid; v_link_tx uuid; v_revision bigint; v_balance_before numeric;
 v_transfer_context jsonb; v_link_context jsonb; v_legs jsonb; v_before integer; v_after integer; v_error boolean:=false;
begin
 if not has_table_privilege('authenticated','public.finance_import_batches','select')
   and not has_table_privilege('authenticated','public.finance_import_sources','select')
   and not has_table_privilege('authenticated','public.finance_import_rows','select') then null;
 else raise exception 'Direct import-table reads must be RPC-only'; end if;
 if has_function_privilege('anon','public.confirm_finance_import(uuid,jsonb)','execute')
   or has_function_privilege('anon','public.rollback_finance_import(uuid,uuid)','execute')
   or not has_function_privilege('authenticated','public.confirm_finance_import(uuid,jsonb)','execute') then
   raise exception 'Statement import RPC grants are incorrect'; end if;
 if (select count(*) from pg_class where oid in ('public.finance_import_batches'::regclass,
       'public.finance_import_sources'::regclass,'public.finance_import_rows'::regclass) and relrowsecurity)<>3 then
   raise exception 'Import tables must all have RLS enabled'; end if;
 begin
  perform (select count(*) from public.finance_import_batches);
  raise exception 'Direct import-table SELECT unexpectedly succeeded';
 exception when insufficient_privilege then null; end;

 select id into strict v_account from public.finance_accounts where user_id=v_user and name='Bank';
 select id into strict v_category from public.finance_categories where user_id=v_user and name='Food' and kind='expense';
 v_source:=jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,
  'file_sha256',repeat('a',64),'start','2026-11-25','end_exclusive','2026-11-26');
 v_context:=public.get_finance_import_context(jsonb_build_array(v_source));
 if v_context ? 'source_key' or v_context::text like '%source_key%' then raise exception 'Private source HMAC leaked in context'; end if;
 if v_context#>>'{sources,0,ledger_opening_minor}'<>'80000'
   or v_context#>>'{sources,0,ledger_closing_minor}'<>'80000' then
   raise exception 'Synthetic account ledger anchors differ from the reviewed fixture: %',v_context; end if;
 v_source:=v_source||jsonb_build_object('mode','verified','opening_minor','80000','closing_minor','67750',
  'acknowledge_unverified',false,'excluded_count',0);
 v_legs:=jsonb_build_array(jsonb_build_object('source_no',1,'row_no',1,'booking_date','2026-11-25',
  'side','debit','amount_minor','12250'));
 v_entries:=jsonb_build_array(jsonb_build_object('action','create','legs',v_legs,'category_id',v_category,
  'note','Synthetic import assertion','distinct_ack',false));
 v_request:=jsonb_build_object('version',1,'snapshot',v_context->'snapshot','sources',jsonb_build_array(v_source),'entries',v_entries);
 v_receipt:=public.confirm_finance_import(v_batch,v_request);
 if v_receipt->>'state'<>'committed' or v_receipt->>'created_count'<>'1' or (v_receipt->>'replayed')::boolean then
  raise exception 'Statement import receipt is invalid: %',v_receipt; end if;
 v_replay:=public.confirm_finance_import(v_batch,v_request);
 if not (v_replay->>'replayed')::boolean or v_replay->>'batch_id'<>v_batch::text then
  raise exception 'Identical statement-import retry did not replay its receipt'; end if;
 v_detail:=public.get_finance_import_batch(v_batch);
 if jsonb_array_length(v_detail->'rows')<>1 or v_detail#>>'{rows,0,role}'<>'created' then
  raise exception 'Import detail did not record its transaction provenance'; end if;
 -- Isolate the edit so the ordinary rollback and replay assertions below
 -- continue to exercise the original, untouched batch.
 begin
  select id,revision into strict v_link_tx,v_revision from public.finance_transactions
   where user_id=v_user and note='Synthetic import assertion' and status='posted';
  perform public.update_finance_transaction('26000000-0000-4000-8000-000000000009',
   v_link_tx,v_revision,'expense',12300,v_account,null,v_category,
   '2026-11-25T08:00:00Z'::timestamptz,'Synthetic owner edit');
  begin
   perform public.rollback_finance_import(v_rollback,v_batch);
   raise exception 'Rollback accepted a post-import edit';
  exception when serialization_failure then
   if sqlerrm <> 'ROLLBACK_CONFLICT' then raise; end if;
  end;
  if not exists(select 1 from public.finance_transactions where id=v_link_tx and user_id=v_user
    and status='posted' and revision=v_revision+1 and amount_minor=12300 and note='Synthetic owner edit')
    or public.get_finance_import_batch(v_batch)->>'state' is distinct from 'committed' then
   raise exception 'Rejected rollback failed to preserve the edited transaction and batch';
  end if;
  raise exception using errcode='ZX001',message='Undo synthetic edit only';
 exception when sqlstate 'ZX001' then null; end;


 v_context:=public.get_finance_import_context(jsonb_build_array(
  jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,'file_sha256',repeat('a',64),
    'start','2026-11-25','end_exclusive','2026-11-26')));
 if v_context#>>'{sources,0,existing_batch_id}'<>v_batch::text then raise exception 'Source claim was not recognized'; end if;
 v_source:=jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,
  'file_sha256',repeat('a',64),'start','2026-11-25','end_exclusive','2026-11-26','mode','unverified',
  'opening_minor',null,'closing_minor',null,'acknowledge_unverified',true,'excluded_count',0);
 v_request:=jsonb_build_object('version',1,'snapshot',v_context->'snapshot','sources',jsonb_build_array(v_source),
  'entries',jsonb_build_array(jsonb_build_object('action','create','legs',v_legs,'category_id',v_category,'distinct_ack',true)));
 begin
  perform public.confirm_finance_import('26000000-0000-4000-8000-000000000004',v_request);
  raise exception 'A live source claim was accepted twice';
 exception when unique_violation then null; end;

 select count(*) into v_before from public.finance_transactions where user_id=v_user;
 select count(*) into v_after from public.finance_transactions where user_id=v_other;
 perform set_config('request.jwt.claim.sub',v_other::text,true);
 if public.list_finance_import_batches(null,null,50)<>'[]'::jsonb then raise exception 'Foreign import history is visible'; end if;
 begin
  perform public.get_finance_import_batch(v_batch);
  raise exception 'Foreign import detail is visible';
 exception when no_data_found then null; end;
 perform set_config('request.jwt.claim.sub',v_user::text,true);
 v_receipt:=public.rollback_finance_import(v_rollback,v_batch);
 if v_receipt->>'state'<>'rolled_back' or v_receipt->>'void_count'<>'1' then raise exception 'Rollback receipt is invalid: %',v_receipt; end if;
 v_replay:=public.rollback_finance_import(v_rollback,v_batch);
 if not (v_replay->>'replayed')::boolean then raise exception 'Rollback retry was not idempotent'; end if;
 if (select count(*) from public.finance_transactions where user_id=v_user)<>v_before
   or (select count(*) from public.finance_transactions where user_id=v_user and note='Move cash' and status='posted')<>1
   or (select count(*) from public.finance_transactions where user_id=v_other)<>v_after then
  raise exception 'Rollback changed unrelated or foreign Finance transactions'; end if;

 v_second_context:=public.get_finance_import_context(jsonb_build_array(
  jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,'file_sha256',repeat('b',64),
    'start','2026-11-25','end_exclusive','2026-11-26')));
 v_source:=jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,
  'file_sha256',repeat('b',64),'start','2026-11-25','end_exclusive','2026-11-26','mode','verified',
  'opening_minor','80000','closing_minor','78000','acknowledge_unverified',false,'excluded_count',0);
 v_legs:=jsonb_build_array(
  jsonb_build_object('source_no',1,'row_no',1,'booking_date','2026-11-25','side','debit','amount_minor','1000'),
  jsonb_build_object('source_no',1,'row_no',2,'booking_date','2026-11-25','side','debit','amount_minor','1000'));
 v_entries:=jsonb_build_array(
  jsonb_build_object('action','create','legs',jsonb_build_array(v_legs->0),'category_id',v_category,'distinct_ack',false),
  jsonb_build_object('action','create','legs',jsonb_build_array(v_legs->1),'category_id',v_category,'distinct_ack',false));
 v_second_request:=jsonb_build_object('version',1,'snapshot',v_second_context->'snapshot','sources',jsonb_build_array(v_source),'entries',v_entries);
 select count(*) into v_before from public.finance_transactions where user_id=v_user;
 begin
  perform public.confirm_finance_import(v_failed_batch,v_second_request);
  raise exception 'Repeated same-signature payments imported without explicit acknowledgment';
 exception when unique_violation then null; end;
 v_error:=false;
 begin
  perform public.get_finance_import_batch(v_failed_batch);
 exception when no_data_found then v_error:=true; end;
 if not v_error or (select count(*) from public.finance_transactions where user_id=v_user)<>v_before then
  raise exception 'Failed multirow confirmation was not atomic'; end if;

 select id into strict v_cash from public.finance_accounts where user_id=v_user and name='Cash';
 v_balance_before:=(public.get_finance_summary('2026-11-01','2026-12-01')->>'balance_minor')::numeric;
 v_transfer_context:=public.get_finance_import_context(jsonb_build_array(
  jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,'file_sha256',repeat('c',64),
    'start','2026-11-25','end_exclusive','2026-11-26'),
  jsonb_build_object('source_no',2,'account_id',v_cash,'format','csv','sheet_index',0,'file_sha256',repeat('d',64),
    'start','2026-11-25','end_exclusive','2026-11-26')));
 v_sources:=jsonb_build_array(
  jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,'file_sha256',repeat('c',64),
   'start','2026-11-25','end_exclusive','2026-11-26','mode','verified','opening_minor','80000','closing_minor','75000',
   'acknowledge_unverified',false,'excluded_count',0),
  jsonb_build_object('source_no',2,'account_id',v_cash,'format','csv','sheet_index',0,'file_sha256',repeat('d',64),
   'start','2026-11-25','end_exclusive','2026-11-26','mode','verified','opening_minor','80000','closing_minor','85000',
   'acknowledge_unverified',false,'excluded_count',0));
 v_legs:=jsonb_build_array(
  jsonb_build_object('source_no',1,'row_no',1,'booking_date','2026-11-25','side','debit','amount_minor','5000'),
  jsonb_build_object('source_no',2,'row_no',1,'booking_date','2026-11-25','side','credit','amount_minor','5000'));
 v_entries:=jsonb_build_array(jsonb_build_object('action','create','legs',v_legs,'distinct_ack',false));
 v_request:=jsonb_build_object('version',1,'snapshot',v_transfer_context->'snapshot','sources',v_sources,'entries',v_entries);
 v_receipt:=public.confirm_finance_import(v_transfer_batch,v_request);
 if v_receipt->>'state'<>'committed' or v_receipt->>'created_count'<>'1' or v_receipt->>'linked_count'<>'0'
   or (public.get_finance_summary('2026-11-01','2026-12-01')->>'balance_minor')::numeric<>v_balance_before then
  raise exception 'A paired internal transfer did not create one neutral Finance transaction: %',v_receipt; end if;
 v_detail:=public.get_finance_import_batch(v_transfer_batch);
 if jsonb_array_length(v_detail->'rows')<>2
   or (select count(distinct row->>'transaction_id') from jsonb_array_elements(v_detail->'rows') row)<>1 then
  raise exception 'Paired transfer detail did not expose one transaction for its two source legs'; end if;
 v_transfer_tx:=(v_detail#>>'{rows,0,transaction_id}')::uuid;
 if (select kind from public.finance_transactions where user_id=v_user and id=v_transfer_tx)<>'transfer' then
  raise exception 'Paired transfer provenance did not preserve both account legs'; end if;
 v_receipt:=public.rollback_finance_import(v_transfer_rollback,v_transfer_batch);
 if v_receipt->>'void_count'<>'1' or (select status from public.finance_transactions where user_id=v_user and id=v_transfer_tx)<>'void'
   or (public.get_finance_summary('2026-11-01','2026-12-01')->>'balance_minor')::numeric<>v_balance_before then
  raise exception 'Transfer rollback did not void exactly once and restore both account balances'; end if;

 select id,revision into strict v_link_tx,v_revision from public.finance_transactions
  where user_id=v_user and note='Move cash' and kind='transfer' and status='posted';
 v_link_context:=public.get_finance_import_context(jsonb_build_array(
  jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,'file_sha256',repeat('e',64),
    'start','2026-11-24','end_exclusive','2026-11-25'),
  jsonb_build_object('source_no',2,'account_id',v_cash,'format','csv','sheet_index',0,'file_sha256',repeat('f',64),
    'start','2026-11-24','end_exclusive','2026-11-25')));
 v_sources:=jsonb_build_array(
  jsonb_build_object('source_no',1,'account_id',v_account,'format','csv','sheet_index',0,'file_sha256',repeat('e',64),
   'start','2026-11-24','end_exclusive','2026-11-25','mode','unverified','opening_minor',null,'closing_minor',null,
   'acknowledge_unverified',true,'excluded_count',0),
  jsonb_build_object('source_no',2,'account_id',v_cash,'format','csv','sheet_index',0,'file_sha256',repeat('f',64),
   'start','2026-11-24','end_exclusive','2026-11-25','mode','unverified','opening_minor',null,'closing_minor',null,
   'acknowledge_unverified',true,'excluded_count',0));
 v_legs:=jsonb_build_array(
  jsonb_build_object('source_no',1,'row_no',1,'booking_date','2026-11-24','side','debit','amount_minor','20000'),
  jsonb_build_object('source_no',2,'row_no',1,'booking_date','2026-11-24','side','credit','amount_minor','20000'));
 v_entries:=jsonb_build_array(jsonb_build_object('action','link','legs',v_legs,'transaction_id',v_link_tx,
   'expected_revision',v_revision::text,'distinct_ack',false));
 v_request:=jsonb_build_object('version',1,'snapshot',v_link_context->'snapshot','sources',v_sources,'entries',v_entries);
 v_receipt:=public.confirm_finance_import(v_link_batch,v_request);
 if v_receipt->>'linked_count'<>'1' or v_receipt->>'created_count'<>'0' then
  raise exception 'Two statement sides did not link to one existing transfer: %',v_receipt; end if;
 v_receipt:=public.rollback_finance_import(v_link_rollback,v_link_batch);
 if v_receipt->>'void_count'<>'0' or (select status from public.finance_transactions where user_id=v_user and id=v_link_tx)<>'posted' then
  raise exception 'Link-only rollback changed an existing Finance transfer'; end if;
 raise notice 'Statement Import assertions passed: RPC grants/RLS, read-only context, hidden HMAC, exact reconciliation, atomic confirmation/replay, source claims, owner isolation, guarded rollback, paired transfers, neutral balances and link-only rollback';
end $$;
rollback;
