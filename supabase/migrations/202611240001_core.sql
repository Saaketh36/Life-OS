-- Phase 1 core identity. Apply with Supabase CLI after a project is provisioned.
create schema if not exists private;

create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  reporting_timezone text not null default 'Asia/Kolkata',
  currency text not null default 'INR' check (currency = 'INR'),
  privacy_mode boolean not null default false,
  revision bigint not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance_hidden boolean not null default false,
  notifications_enabled boolean not null default true,
  generic_push_preview boolean not null default true,
  revision bigint not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function private.touch_updated_at();
drop trigger if exists user_preferences_touch_updated_at on public.user_preferences;
create trigger user_preferences_touch_updated_at before update on public.user_preferences
for each row execute function private.touch_updated_at();

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.profiles(user_id) values (new.id) on conflict do nothing;
  insert into public.user_preferences(user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created_lifeos on auth.users;
create trigger on_auth_user_created_lifeos after insert on auth.users
for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
drop policy if exists profiles_owner_read on public.profiles;
create policy profiles_owner_read on public.profiles for select to authenticated using (auth.uid() = user_id);
drop policy if exists preferences_owner_read on public.user_preferences;
create policy preferences_owner_read on public.user_preferences for select to authenticated using (auth.uid() = user_id);

revoke all on public.profiles, public.user_preferences from anon, authenticated;
grant select on public.profiles, public.user_preferences to authenticated;
create or replace function public.update_profile(p_expected_revision bigint,p_display_name text,p_reporting_timezone text,p_privacy_mode boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); v_profile public.profiles%rowtype;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 if p_display_name is null or char_length(trim(p_display_name))>80 or p_reporting_timezone is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_reporting_timezone) then raise exception using errcode='22023',message='VALIDATION_ERROR'; end if;
 select * into v_profile from public.profiles where user_id=v_user for update;
 if p_expected_revision is null or v_profile.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 update public.profiles set display_name=trim(p_display_name),reporting_timezone=p_reporting_timezone,privacy_mode=p_privacy_mode,revision=revision+1,updated_at=now() where user_id=v_user returning * into v_profile;
 return jsonb_build_object('display_name',v_profile.display_name,'reporting_timezone',v_profile.reporting_timezone,'privacy_mode',v_profile.privacy_mode,'revision',v_profile.revision);
end $$;
create or replace function public.update_preferences(p_expected_revision bigint,p_balance_hidden boolean,p_notifications_enabled boolean,p_generic_push_preview boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare v_user uuid:=auth.uid(); v_preferences public.user_preferences%rowtype;
begin
 if v_user is null then raise exception using errcode='28000',message='AUTH_REQUIRED'; end if;
 select * into v_preferences from public.user_preferences where user_id=v_user for update;
 if p_expected_revision is null or v_preferences.revision<>p_expected_revision then raise exception using errcode='40001',message='REVISION_CONFLICT'; end if;
 update public.user_preferences set balance_hidden=p_balance_hidden,notifications_enabled=p_notifications_enabled,generic_push_preview=p_generic_push_preview,revision=revision+1,updated_at=now() where user_id=v_user returning * into v_preferences;
 return jsonb_build_object('balance_hidden',v_preferences.balance_hidden,'notifications_enabled',v_preferences.notifications_enabled,'generic_push_preview',v_preferences.generic_push_preview,'revision',v_preferences.revision);
end $$;
revoke all on function public.update_profile(bigint,text,text,boolean) from public,anon;
revoke all on function public.update_preferences(bigint,boolean,boolean,boolean) from public,anon;
grant execute on function public.update_profile(bigint,text,text,boolean) to authenticated;
grant execute on function public.update_preferences(bigint,boolean,boolean,boolean) to authenticated;
-- Signup policy must also be disabled in the Supabase Auth project settings; this migration cannot set hosted Auth configuration.

