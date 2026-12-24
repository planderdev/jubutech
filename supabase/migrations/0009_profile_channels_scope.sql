-- 회원 SNS 채널 공개 범위 축소 (2026-12-22 보안 점검 반영). 0001~0008 위에 적용한다.
--
-- 이전: "profile_channels: public read" 가 using (true) 라서 공개 키만 있으면 누구나 모든 회원의
--       SNS 주소(url)·팔로워 수를 읽을 수 있었다.
-- 이후: 읽을 수 있는 사람은 셋뿐이다.
--   1) 본인 — 기존 "profile_channels: owner write"(for all)가 읽기도 포함한다.
--   2) 그 회원이 응모한 캠페인의 광고주 — 응모자 검토에 필요하다. 회원이 응모를 취소하면(cancelled) 다시 못 본다.
--   3) 관리자.
-- 광고주 조건은 applications·campaigns 의 RLS 를 그대로 탄다(광고주는 자기 캠페인의 응모만 읽을 수 있다).
drop policy if exists "profile_channels: public read" on public.profile_channels;

drop policy if exists "profile_channels: advertiser read applicants" on public.profile_channels;
create policy "profile_channels: advertiser read applicants" on public.profile_channels for select
  using (exists (
    select 1 from public.applications a join public.campaigns c on c.id = a.campaign_id
    where a.profile_id = profile_channels.profile_id
      and c.advertiser_id = auth.uid()
      and a.status <> 'cancelled'
  ));

drop policy if exists "profile_channels: admin all" on public.profile_channels;
create policy "profile_channels: admin all" on public.profile_channels for all
  using (public.is_admin()) with check (public.is_admin());
