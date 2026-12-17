-- 같은 장소 시간 겹침을 허용한다 (화면에서 경고하고 '그래도 예약'을 고르면 등록).
-- 대신 장소·시간·부서가 모두 같은 예약은 막는다 (SQLSTATE 23505)
alter table public.reservations drop constraint if exists reservations_no_overlap;
create unique index if not exists reservations_no_duplicate on public.reservations (room_id, start_at, end_at, department);

-- 차세대 구글 시트에서 가져온 칸. 예약을 손으로 지워도 이 줄은 남아서 같은 칸이 다시 들어오지 않는다.
-- 정책이 없으므로 서버(service role)만 읽고 쓴다
create table if not exists public.sheet_imports (
  key            text primary key,
  reservation_id uuid references public.reservations(id) on delete set null,
  created_at     timestamptz not null default now()
);
alter table public.sheet_imports enable row level security;
