-- Savings allocations are tracking entries; they never post another cash transaction.
create table public.finance_goals (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 80),
 target_minor bigint not null check(target_minor between 1 and 100000000000000), target_on date,
 archived_at timestamptz, revision bigint not null default 1,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,id)
);
create table public.finance_goal_contributions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null,goal_id uuid not null,
 amount_minor bigint not null check(amount_minor between 1 and 100000000000000),
 note text check(note is null or char_length(note)<=200), contributed_at timestamptz not null default now(),
 operation_id uuid not null, unique(user_id,operation_id),
 foreign key(user_id,goal_id) references public.finance_goals(user_id,id),
 foreign key(user_id,operation_id) references public.finance_operations(user_id,id)
);
create table public.finance_goal_audit (
 id uuid primary key default gen_random_uuid(),user_id uuid not null,goal_id uuid not null,
 revision bigint not null,operation_id uuid not null,before_data jsonb,after_data jsonb not null,
 recorded_at timestamptz not null default now(),unique(goal_id,revision),
 foreign key(user_id,goal_id) references public.finance_goals(user_id,id),
 foreign key(user_id,operation_id) references public.finance_operations(user_id,id)
);
create index finance_goal_contributions_goal on public.finance_goal_contributions(user_id,goal_id);
alter table public.finance_goals enable row level security;
alter table public.finance_goal_contributions enable row level security;
alter table public.finance_goal_audit enable row level security;
create policy finance_goals_read on public.finance_goals for select to authenticated using(auth.uid()=user_id);
create policy finance_goal_contributions_read on public.finance_goal_contributions for select to authenticated using(auth.uid()=user_id);
create policy finance_goal_audit_read on public.finance_goal_audit for select to authenticated using(auth.uid()=user_id);
revoke all on public.finance_goals,public.finance_goal_contributions,public.finance_goal_audit from public,anon,authenticated;
grant select on public.finance_goals,public.finance_goal_contributions,public.finance_goal_audit to authenticated;

create or replace function public.save_finance_goal(p_operation_id uuid,p_id uuid,p_expected_revision bigint,
 p_name text,p_target_minor bigint,p_target_on date,p_archive boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_op public.finance_operations%rowtype;v_item public.finance_goals%rowtype;v_hash text;v_result jsonb;v_before jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or char_length(trim(coalesce(p_name,''))) not between 1 and 80
 or p_target_minor not between 1 and 100000000000000 or p_archive is null
 or (p_id is null)<>(p_expected_revision is null) then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_id,p_expected_revision,trim(p_name),p_target_minor,p_target_on,p_archive)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'save_goal',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'save_goal' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 if p_id is null then
  if p_archive then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
  insert into public.finance_goals(user_id,name,target_minor,target_on) values(v_user,trim(p_name),p_target_minor,p_target_on) returning * into v_item;
 else
  select * into v_item from public.finance_goals where user_id=v_user and id=p_id for update;
  if not found then raise exception using errcode='P0002',message='NOT_FOUND'; end if;
  if v_item.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
  v_before:=to_jsonb(v_item);
  update public.finance_goals set name=trim(p_name),target_minor=p_target_minor,target_on=p_target_on,
   archived_at=case when p_archive then coalesce(archived_at,now()) else null end,
   revision=revision+1,updated_at=now() where user_id=v_user and id=p_id returning * into v_item;
 end if;
 insert into public.finance_goal_audit(user_id,goal_id,revision,operation_id,before_data,after_data)
 values(v_user,v_item.id,v_item.revision,p_operation_id,v_before,to_jsonb(v_item));
 v_result:=jsonb_build_object('id',v_item.id,'revision',v_item.revision,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;

create or replace function public.contribute_finance_goal(p_operation_id uuid,p_goal_id uuid,p_amount_minor bigint,p_note text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_op public.finance_operations%rowtype;v_hash text;v_id uuid;v_result jsonb;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_operation_id is null or p_amount_minor not between 1 and 100000000000000
 or p_note is not null and char_length(p_note)>200 then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 v_hash:=encode(extensions.digest(jsonb_build_array(p_goal_id,p_amount_minor,p_note)::text,'sha256'),'hex');
 insert into public.finance_operations(user_id,id,command,request_hash) values(v_user,p_operation_id,'contribute_goal',v_hash) on conflict do nothing;
 select * into v_op from public.finance_operations where user_id=v_user and id=p_operation_id for update;
 if v_op.command<>'contribute_goal' or v_op.request_hash<>v_hash then raise exception using errcode='23505',message='IDEMPOTENCY_CONFLICT'; end if;
 if v_op.response is not null then return v_op.response||jsonb_build_object('replayed',true); end if;
 perform 1 from public.finance_goals where user_id=v_user and id=p_goal_id and archived_at is null for update;
 if not found then raise exception using errcode='22023',message='GOAL_UNAVAILABLE'; end if;
 insert into public.finance_goal_contributions(user_id,goal_id,amount_minor,note,operation_id)
 values(v_user,p_goal_id,p_amount_minor,p_note,p_operation_id) returning id into v_id;
 v_result:=jsonb_build_object('contribution_id',v_id,'replayed',false);
 update public.finance_operations set response=v_result where user_id=v_user and id=p_operation_id;
 return v_result;
end $$;
revoke all on function public.save_finance_goal(uuid,uuid,bigint,text,bigint,date,boolean),
 public.contribute_finance_goal(uuid,uuid,bigint,text) from public,anon;
grant execute on function public.save_finance_goal(uuid,uuid,bigint,text,bigint,date,boolean),
 public.contribute_finance_goal(uuid,uuid,bigint,text) to authenticated;
