-- Audited category renaming and safe archival; existing category IDs remain stable.
alter table public.finance_categories add column if not exists updated_at timestamptz not null default now();
create table public.finance_category_audit (
 id uuid primary key default gen_random_uuid(), user_id uuid not null,
 category_id uuid not null, revision bigint not null, operation_id uuid not null,
 before_data jsonb not null, after_data jsonb not null, recorded_at timestamptz not null default now(),
 foreign key(user_id,category_id) references public.finance_categories(user_id,id) on delete restrict,
 foreign key(user_id,operation_id) references public.finance_operations(user_id,id) on delete restrict,
 unique(category_id,revision)
);
alter table public.finance_category_audit enable row level security;
create policy finance_category_audit_read on public.finance_category_audit for select to authenticated using(auth.uid()=user_id);
revoke all on public.finance_category_audit from anon,authenticated;
grant select on public.finance_category_audit to authenticated;

create or replace function public.update_finance_category(
 p_operation_id uuid,p_category_id uuid,p_expected_revision bigint,p_name text,p_archive boolean
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_hash text; v_op public.finance_operations%rowtype;
 v_category public.finance_categories%rowtype; v_before jsonb; v_result jsonb; v_name text:=trim(coalesce(p_name,''));
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_category_id is null or p_expected_revision is null
  or p_archive is null or char_length(v_name) not between 1 and 60
  then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_category_id,p_expected_revision,v_name,p_archive)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash)
 values(v_user,p_operation_id,'update_category',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'update_category' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 select * into v_category from public.finance_categories where user_id=v_user and id=p_category_id for update;
 if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
 if v_category.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 if p_archive and v_category.archived_at is null and (
   exists(select 1 from public.finance_transactions where user_id=v_user and category_id=p_category_id)
   or exists(select 1 from public.finance_budgets where user_id=v_user and category_id=p_category_id)
  ) then raise exception using errcode='22023',message='CATEGORY_IN_USE'; end if;
 v_before:=to_jsonb(v_category);
 update public.finance_categories set name=v_name,normalized_name=lower(v_name),
  archived_at=case when p_archive then coalesce(archived_at,now()) else null end,
  revision=revision+1,updated_at=now()
 where user_id=v_user and id=p_category_id returning * into v_category;
 insert into public.finance_category_audit(user_id,category_id,revision,operation_id,before_data,after_data)
 values(v_user,v_category.id,v_category.revision,p_operation_id,v_before,to_jsonb(v_category));
 v_result:=jsonb_build_object('category_id',v_category.id,'revision',v_category.revision,
  'archived_at',v_category.archived_at,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;
revoke all on function public.update_finance_category(uuid,uuid,bigint,text,boolean) from public,anon;
grant execute on function public.update_finance_category(uuid,uuid,bigint,text,boolean) to authenticated;
