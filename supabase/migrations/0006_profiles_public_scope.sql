-- 프로필 공개 범위 축소 (2026-12-22 보안 점검 반영). 0001~0005 위에 적용한다.
--
-- 이전: "profiles: public read" 가 using (true) 라서 공개 키만 있으면 누구나 모든 회원의
--       실명(name)·가린 연락처(masked_contact)·포인트·생활력 점수(trust_score)·계정 상태까지 읽을 수 있었다.
-- 이후: profiles 원본은 본인과 관리자만 읽는다. 남에게 보이는 것은 public_profiles(ids) 가 돌려주는
--       닉네임·레벨·배지·지역(시 단위로 저장한다) 5개 열뿐이다.

-- 1) 원본 테이블: 전체 공개 읽기를 없애고 본인 읽기만 둔다. 관리자는 기존 "profiles: admin all" 로 계속 읽는다.
drop policy if exists "profiles: public read" on public.profiles;
drop policy if exists "profiles: self read" on public.profiles;
create policy "profiles: self read" on public.profiles for select using (auth.uid() = id);

-- 2) 공개용 조회: 글·후기에 붙은 작성자 id 로 닉네임 등을 찾는 용도.
--    0005 와 같은 이유로 SECURITY DEFINER 뷰 대신 함수로 둔다. id 를 알아야만 조회되고(전체 목록 불가) 한 번에 200명까지.
create or replace function public.public_profiles(ids uuid[])
returns table (id uuid, nickname text, level int, badges text[], region text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nickname, p.level, p.badges, p.region
  from public.profiles p
  where p.id = any (ids[1:200]);
$$;
revoke execute on function public.public_profiles(uuid[]) from public;
grant execute on function public.public_profiles(uuid[]) to anon, authenticated;
