-- 프로필 본인 수정 가능 항목 제한 (2026-12-22 보안 점검 반영). 0001~0006 위에 적용한다.
--
-- 이전: "profiles: self update" 가 열을 가리지 않아서, 로그인한 회원이 API 로 자기 points·trust_score·level·badges·
--       account_status(정지 해제)·name·masked_contact 를 직접 바꿀 수 있었다(role 만 정책으로 막혀 있었다).
-- 이후: 회원이 직접 바꿀 수 있는 것은 nickname·region·tags·intro·brand 뿐이다. 그 밖의 열이 달라지면 수정 전체를 거절한다.
--       허용 목록 방식이라 나중에 열을 추가해도 기본은 "회원이 못 바꿈"이다.
--
-- 막지 않는 경로:
--  - 관리자(is_admin())의 수정 — 기존 "profiles: admin all" 그대로.
--  - 서버 쪽 경로: service_role, 그리고 SECURITY DEFINER 함수·트리거(apply_trust_event 의 생활력 반영, 앞으로 만들 포인트 적립 등).
--    이때 current_user 는 anon·authenticated 가 아니라 함수 소유자라서 아래 조건에 걸리지 않는다.
create or replace function public.guard_profile_self_update() returns trigger
language plpgsql set search_path = public as $$
declare
  editable constant text[] := array['nickname', 'region', 'tags', 'intro', 'brand'];
begin
  if current_user in ('anon', 'authenticated')
     and not public.is_admin()
     and (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
    raise exception '프로필에서 직접 바꿀 수 있는 항목은 닉네임·지역·태그·소개·브랜드뿐입니다'
      using errcode = '42501';
  end if;
  return new;
end $$;
-- 트리거 전용 함수: API(rpc)로 직접 부르지 못하게 한다(0005 와 같은 처리). 트리거는 계속 동작한다.
revoke execute on function public.guard_profile_self_update() from public, anon, authenticated;

drop trigger if exists profiles_guard_self_update on public.profiles;
create trigger profiles_guard_self_update before update on public.profiles
  for each row execute function public.guard_profile_self_update();
