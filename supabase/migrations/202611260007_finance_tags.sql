-- Owner-scoped tags and audited, idempotent transaction-tag changes.
create or replace function public.create_finance_tag(p_operation_id uuid,p_name text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_name text:=trim(coalesce(p_name,'')); v_hash text;
 v_op public.finance_operations%rowtype; v_id uuid; v_result jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or char_length(v_name) not between 1 and 40 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(to_jsonb(lower(v_name))::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'create_tag',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'create_tag' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 insert into public.finance_tags(user_id,name,normalized_name) values(v_user,v_name,lower(v_name)) returning id into v_id;
 v_result:=jsonb_build_object('tag_id',v_id,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;
revoke all on function public.create_finance_tag(uuid,text) from public,anon;
grant execute on function public.create_finance_tag(uuid,text) to authenticated;

create or replace function public.set_finance_transaction_tags(
 p_operation_id uuid,p_transaction_id uuid,p_expected_revision bigint,p_tag_ids uuid[]
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_op public.finance_operations%rowtype; v_tx public.finance_transactions%rowtype;
 v_hash text; v_before jsonb; v_result jsonb; v_ids uuid[];
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_transaction_id is null or p_expected_revision is null
   or p_tag_ids is null or array_length(p_tag_ids,1)>10 or array_position(p_tag_ids,null) is not null
   then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into v_ids from (select distinct unnest(p_tag_ids) id) x;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_transaction_id,p_expected_revision,v_ids)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'set_tags',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'set_tags' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 select * into v_tx from public.finance_transactions where user_id=v_user and id=p_transaction_id for update;
 if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 if v_tx.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 if v_tx.status<>'posted' or (select count(*) from public.finance_tags where user_id=v_user and id=any(v_ids))<>cardinality(v_ids)
   then raise exception using errcode='22023',message='INVALID_TAGS_OR_TRANSACTION'; end if;
 v_before:=to_jsonb(v_tx)||jsonb_build_object('tag_ids',
  (select coalesce(jsonb_agg(tag_id order by tag_id),'[]'::jsonb) from public.finance_transaction_tags where user_id=v_user and transaction_id=p_transaction_id));
 delete from public.finance_transaction_tags where user_id=v_user and transaction_id=p_transaction_id;
 insert into public.finance_transaction_tags(user_id,transaction_id,tag_id)
 select v_user,p_transaction_id,unnest(v_ids);
 update public.finance_transactions set revision=revision+1,updated_at=now() where user_id=v_user and id=p_transaction_id returning * into v_tx;
 insert into public.finance_transaction_audit(user_id,transaction_id,revision,operation_id,reason,before_data,after_data)
 values(v_user,p_transaction_id,v_tx.revision,p_operation_id,'Tags updated',v_before,
  to_jsonb(v_tx)||jsonb_build_object('tag_ids',to_jsonb(v_ids)));
 v_result:=jsonb_build_object('transaction_id',p_transaction_id,'revision',v_tx.revision,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;
revoke all on function public.set_finance_transaction_tags(uuid,uuid,bigint,uuid[]) from public,anon;
grant execute on function public.set_finance_transaction_tags(uuid,uuid,bigint,uuid[]) to authenticated;
