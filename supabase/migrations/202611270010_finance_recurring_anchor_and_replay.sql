-- Preserve the calendar anchor on edits that leave frequency and due date intact.
-- Return an already committed receipt before rechecking mutable account/category/date state.
-- Replacing the existing signature preserves its owner and existing EXECUTE grants.
-- The operation hash and returned fields remain compatible with migration 008.
-- Existing schedules that already drifted require an owner-selected new due date.

create or replace function public.save_finance_recurring(
 p_operation_id uuid,p_id uuid,p_expected_revision bigint,p_kind public.finance_transaction_kind,
 p_amount_minor bigint,p_account_id uuid,p_destination_account_id uuid,p_category_id uuid,p_note text,
 p_frequency text,p_next_due_on date,p_active boolean
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_op public.finance_operations%rowtype; v_item public.finance_recurring%rowtype;
 v_hash text; v_result jsonb; v_today date; v_timezone text; v_before jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_id,p_expected_revision,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_note,p_frequency,p_next_due_on,p_active)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'save_recurring',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'save_recurring' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 select reporting_timezone into v_timezone from public.profiles where user_id=v_user;
 v_today:=(now() at time zone v_timezone)::date;
 if p_kind is null or p_amount_minor not between 1 and 100000000000000
 or p_frequency not in ('daily','weekly','monthly','yearly') or p_next_due_on is null
 or (p_id is null and p_next_due_on<v_today) or p_next_due_on>v_today+interval '5 years' or p_active is null
 or p_note is not null and char_length(p_note)>500 or p_id is null and p_expected_revision is not null
 or p_id is not null and p_expected_revision is null then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 if p_active and (not exists(select 1 from public.finance_accounts where user_id=v_user and id=p_account_id and archived_at is null and opened_on<=p_next_due_on)
 or (p_kind='transfer' and (p_destination_account_id is null or p_destination_account_id=p_account_id or p_category_id is not null
 or not exists(select 1 from public.finance_accounts where user_id=v_user and id=p_destination_account_id and archived_at is null and opened_on<=p_next_due_on)))
 or (p_kind<>'transfer' and (p_destination_account_id is not null or not exists(select 1 from public.finance_categories where user_id=v_user and id=p_category_id and archived_at is null and kind::text=p_kind::text)))
 ) then raise exception using errcode='22023',message='INVALID_ACCOUNT_OR_CATEGORY'; end if;
 if p_id is null then
  insert into public.finance_recurring(user_id,kind,amount_minor,account_id,destination_account_id,category_id,note,frequency,next_due_on,anchor_day,active)
  values(v_user,p_kind,p_amount_minor,p_account_id,p_destination_account_id,p_category_id,p_note,p_frequency,p_next_due_on,extract(day from p_next_due_on),p_active) returning * into v_item;
 else
  select * into v_item from public.finance_recurring where user_id=v_user and id=p_id for update;
  if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
  if v_item.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  v_before:=to_jsonb(v_item);
  update public.finance_recurring set kind=p_kind,amount_minor=p_amount_minor,account_id=p_account_id,destination_account_id=p_destination_account_id,
    category_id=p_category_id,note=p_note,frequency=p_frequency,next_due_on=p_next_due_on,
    anchor_day=case when v_item.frequency=p_frequency and v_item.next_due_on=p_next_due_on
      then v_item.anchor_day else extract(day from p_next_due_on)::smallint end,
    active=p_active,revision=revision+1,updated_at=now()
  where user_id=v_user and id=p_id returning * into v_item;
 end if;
 insert into public.finance_recurring_audit(user_id,schedule_id,revision,operation_id,before_data,after_data)
 values(v_user,v_item.id,v_item.revision,p_operation_id,v_before,to_jsonb(v_item));
 v_result:=jsonb_build_object('id',v_item.id,'revision',v_item.revision,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;
