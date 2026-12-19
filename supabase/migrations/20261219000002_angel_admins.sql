-- 엔젤트리 전용 계정(angel1~angel99)과 첫 로그인 비밀번호 변경
-- is_admin()        = 장소 예약 관리자(admin*) — 장소·예약·부서·이력·접속 기록·시트 상태
-- is_angel_admin()  = 비밀번호를 바꾼 모든 직원(admin*·angel*) — 엔젤트리 행사·사연
-- must_change_password = true 인 계정은 본인 admins 줄 조회와 본인 접속 기록 쓰기 말고는 아무것도 못 한다.
-- 이 표시는 서버(service role)만 지운다. 사용자가 admins 를 고치는 정책·함수는 만들지 않는다.

alter table public.admins drop constraint if exists admins_login_id_check;
alter table public.admins add constraint admins_login_id_check check (login_id ~ '^(admin|angel)[1-9][0-9]?$');
alter table public.admins add column if not exists must_change_password boolean not null default false;
comment on table public.admins is '직원 계정(admin1~99 장소 예약, angel1~99 엔젤트리 전용). auth.users 와 1:1';

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins
    where user_id = auth.uid() and starts_with(login_id, 'admin') and not must_change_password
  );
$$;

create or replace function public.is_angel_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and not must_change_password);
$$;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_angel_admin() to anon, authenticated;

-- admins: 장소 예약 관리자는 전부(이름 표시용), 그 밖의 계정은 본인 줄만
drop policy if exists admins_select on public.admins;
create policy admins_select on public.admins for select to authenticated
  using (public.is_admin() or user_id = auth.uid());

-- login_logs: 등록된 계정이면 본인 기록만 쓴다 (아이디도 본인 것이어야 한다). 조회는 그대로 is_admin()
drop policy if exists login_logs_self_insert on public.login_logs;
create policy login_logs_self_insert on public.login_logs for insert to authenticated
  with check (admin_id = auth.uid() and admin_login_id = public.current_admin_login_id());

-- 엔젤트리 표
drop policy if exists angel_events_admin on public.angel_events;
create policy angel_events_admin on public.angel_events
  for all to authenticated using (public.is_angel_admin()) with check (public.is_angel_admin());
drop policy if exists angel_stories_admin on public.angel_stories;
create policy angel_stories_admin on public.angel_stories
  for all to authenticated using (public.is_angel_admin()) with check (public.is_angel_admin());
