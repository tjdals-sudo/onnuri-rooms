-- 엔젤트리 제거: 20261219000000·000002·000003 이 바꾼 것을 그 전(20261218000000 까지) 상태로 되돌린다.
-- 여러 번 실행해도 된다. angel* 계정은 이 마이그레이션 전에 지워 두어야 login_id 검사를 되돌릴 수 있다.

-- 1. 엔젤트리 표·함수 (정책·트리거·인덱스는 표와 함께 지워진다)
drop table if exists public.angel_stories;
drop table if exists public.angel_events;
drop function if exists public.angel_register(uuid, int, text, text);
drop function if exists public.broadcast_angel_change();

-- 2. 관리자 판별 함수 (20261003000000_init.sql)
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.current_admin_login_id()
returns text language sql stable security definer set search_path = public as $$
  select login_id from public.admins where user_id = auth.uid();
$$;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.current_admin_login_id() to authenticated;

drop function if exists public.is_angel_admin();

-- 3. admins / login_logs 정책 (20261003000000_init.sql)
drop policy if exists admins_select on public.admins;
create policy admins_select on public.admins for select to authenticated using (public.is_admin());

drop policy if exists login_logs_self_insert on public.login_logs;
create policy login_logs_self_insert on public.login_logs for insert to authenticated
  with check (public.is_admin() and admin_id = auth.uid());

-- 4. admins 열·검사·설명 (20261023000000_more_admins.sql)
alter table public.admins drop column if exists must_change_password;
alter table public.admins drop constraint if exists admins_login_id_check;
alter table public.admins add constraint admins_login_id_check check (login_id ~ '^admin[1-9][0-9]?$');
comment on table public.admins is '관리자 계정(admin1~admin99). auth.users 와 1:1';
