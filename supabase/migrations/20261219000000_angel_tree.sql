-- 엔젤트리 후원: 행사·사연 표, 등록 함수, 변경 방송
-- 상태는 열로 두지 않는다: sent_at 있음=발송 완료, registered_at 있음=등록·미발송, 둘 다 없음=미등록

create table if not exists public.angel_events (
  id uuid primary key default gen_random_uuid(),
  year int not null unique,
  is_open boolean not null default false,
  headers jsonb not null default '[]',
  wiped_at timestamptz,
  created_at timestamptz default now()
);
-- 열린 행사는 하나만
create unique index if not exists angel_events_one_open on public.angel_events (is_open) where is_open;

create table if not exists public.angel_stories (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.angel_events on delete cascade,
  number int not null,
  cells jsonb not null default '[]',
  sponsor_name text,
  sponsor_phone text,
  registered_at timestamptz,
  registered_via text check (registered_via in ('본인', '관리자', '파일')),
  sent_at timestamptz,
  sent_via text check (sent_via in ('본인', '관리자', '파일')),
  missing_from_file boolean not null default false,
  unique (event_id, number)
);
-- 전화번호별 등록 건수 조회용
create index if not exists angel_stories_phone on public.angel_stories (event_id, sponsor_phone);

-- 로그인하지 않은 접근은 전부 막는다 (anon 정책 없음)
alter table public.angel_events enable row level security;
alter table public.angel_stories enable row level security;

drop policy if exists angel_events_admin on public.angel_events;
create policy angel_events_admin on public.angel_events
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists angel_stories_admin on public.angel_stories;
create policy angel_stories_admin on public.angel_stories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 등록: 'ok' | 'not_found' | 'taken' | 'limit'
create or replace function public.angel_register(p_event uuid, p_number int, p_name text, p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare
  cur text;
  found_row boolean;
  n int;
begin
  perform pg_advisory_xact_lock(hashtext(p_event::text || p_phone));

  select sponsor_phone, true into cur, found_row
    from public.angel_stories where event_id = p_event and number = p_number;
  if found_row is not true then
    return 'not_found';
  end if;
  -- 같은 전화번호로 다시 누른 경우: 아무것도 바꾸지 않고 성공
  if cur = p_phone then
    return 'ok';
  end if;

  select count(*) into n from public.angel_stories where event_id = p_event and sponsor_phone = p_phone;
  if n >= 3 then
    return 'limit';
  end if;

  update public.angel_stories
    set sponsor_name = p_name, sponsor_phone = p_phone, registered_at = now(), registered_via = '본인'
    where event_id = p_event and number = p_number and registered_at is null;
  if not found then
    return 'taken';
  end if;
  return 'ok';
end $$;

revoke all on function public.angel_register(uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.angel_register(uuid, int, text, text) to service_role;

-- 실시간: 사연이 바뀌면 관리자 채널(angel-admin)로 "바뀌었다" 신호만 방송 (내용 없음)
create or replace function public.broadcast_angel_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform realtime.send('{}'::jsonb, 'change', 'angel-admin', false);
  exception when others then
    raise warning 'realtime.send failed: %', sqlerrm;
  end;
  return coalesce(new, old);
end $$;

drop trigger if exists trg_angel_stories_broadcast on public.angel_stories;
create trigger trg_angel_stories_broadcast
  after insert or update or delete on public.angel_stories
  for each statement execute function public.broadcast_angel_change();
