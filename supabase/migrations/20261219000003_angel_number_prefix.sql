-- 행사별 번호 앞자리: 후원자는 앞자리+사연 번호를 한 번호로 입력한다 (명단·DB 의 number 는 그대로)
alter table public.angel_events add column if not exists number_prefix text not null default '';
alter table public.angel_events drop constraint if exists angel_events_number_prefix_digits;
alter table public.angel_events add constraint angel_events_number_prefix_digits check (number_prefix ~ '^[0-9]{0,6}$');
