\set ON_ERROR_STOP on
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare v_category uuid; v_used uuid; result jsonb;
begin
 select id into v_used from public.finance_categories where user_id=auth.uid() and name='Food';
 begin
  perform public.update_finance_category(gen_random_uuid(),v_used,1,'Food',true);
  raise exception 'Category with existing records was archived';
 exception when invalid_parameter_value then null; end;
 result:=public.create_finance_category(gen_random_uuid(),'Unused category','expense');
 v_category:=(result->>'category_id')::uuid;
 result:=public.update_finance_category('26000000-0000-4000-8000-000000000001',v_category,1,'Unused renamed',false);
 if (result->>'revision')::bigint<>2 then raise exception 'Category rename failed'; end if;
 result:=public.update_finance_category('26000000-0000-4000-8000-000000000001',v_category,1,'Unused renamed',false);
 if not (result->>'replayed')::boolean then raise exception 'Category replay failed'; end if;
 begin
  perform public.update_finance_category(gen_random_uuid(),v_category,2,'Food',false);
  raise exception 'Duplicate category accepted';
 exception when unique_violation then null; end;
 result:=public.update_finance_category(gen_random_uuid(),v_category,2,'Unused renamed',true);
 if result->>'archived_at' is null then raise exception 'Unused category was not archived'; end if;
 if (select count(*) from public.finance_category_audit where category_id=v_category)<>2 then raise exception 'Category audit missing'; end if;
 begin
  perform public.update_finance_category(gen_random_uuid(),v_category,2,'Stale category',false);
  raise exception 'Stale revision accepted';
 exception when serialization_failure then null; end;
 raise notice 'Category archive safeguard, duplicates, idempotency, audit and conflict assertions passed';
end $$;
rollback;
