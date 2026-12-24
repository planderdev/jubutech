-- 생활력 점수를 본인에게도 안 보이게 (2026-12-22 보안 점검 반영). 0001~0007 위에 적용한다.
--
-- 이전: 점수가 profiles.trust_score 열에 있어서, 본인 행을 읽을 수 있는 회원은 자기 점수도 읽을 수 있었다.
--       운영 규칙 trust.visibleToUsers 가 false 인데도 DB 에서는 보였다(변동 이력 trust_events 는 이미 규칙을 따른다).
-- 이후: 점수를 profile_trust 표로 옮긴다. 읽기는 trust_events 와 같은 규칙 — 관리자는 항상, 본인은
--       app_settings 'trust.visibleToUsers' 가 true 일 때만. 쓰기는 누구에게도 열지 않는다(이벤트 트리거만 고친다).
--       열 권한(grant select (열))으로 막지 않은 이유: 그러면 profiles 의 select * 가 전부 실패하고 관리자도 못 읽는다.

create table public.profile_trust (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  score int not null default 0,
  updated_at timestamptz not null default now()
);
-- 행이 없으면 0점이다(이벤트가 한 번이라도 쌓여야 행이 생긴다).
insert into public.profile_trust (profile_id, score)
  select id, trust_score from public.profiles where trust_score <> 0;

alter table public.profile_trust enable row level security;
create policy "profile_trust: admin read" on public.profile_trust for select using (public.is_admin());
create policy "profile_trust: own read when visible" on public.profile_trust for select
  using (auth.uid() = profile_id and coalesce((select (value)::boolean from public.app_settings where key = 'trust.visibleToUsers'), false));
-- API 역할에는 읽기만 준다. 점수 조정은 trust_events 에 이벤트를 넣어서 한다.
revoke all on public.profile_trust from anon, authenticated;
grant select on public.profile_trust to authenticated;

-- 이벤트가 쌓이면 점수 표에 반영 (이전에는 profiles.trust_score 를 올렸다)
create or replace function public.apply_trust_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profile_trust (profile_id, score) values (new.profile_id, new.delta)
  on conflict (profile_id) do update set score = public.profile_trust.score + excluded.score, updated_at = now();
  return new;
end $$;
revoke execute on function public.apply_trust_event() from public, anon, authenticated;

alter table public.profiles drop column trust_score;
