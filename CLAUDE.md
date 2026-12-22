# 주부테크 (JubuTech)

## 플랜더 프로젝트 카드

> **초안 (2026-12-22, 대표 확인 전).** 저장소 문서와 실제 연결 상태에서 확인한 사실만 적었다. 운영 방식과 "미정" 항목을 대표가 확정하기 전에는 푸시·배포·환경 변수·DB 원격 변경을 하지 않는다.

- 운영 방식: A. 플랜더 운영형 (플랜더 자체 서비스로 보임 — **확인 필요**)
- 클라이언트: 플랜더 자체 서비스 / 담당자 미정 / 계정용 공용 이메일 미정
- 결정 기록:
  - 2026-10-22 팀장(안이슬) PHP 데모를 UI/UX 사양으로, 앱은 Expo·관리자는 Next.js (`docs/DECISION-codebase-direction.md`)
  - 2026-11-12 Supabase `jubutech` 프로젝트 생성(월 $10, 대표 승인) (`docs/SUPABASE-connect.md`)
  - 2026-12-22 카드 초안 작성

| 서비스 | 소유 | 계정·팀 | 플랜더 권한 | 상태 |
|---|---|---|---|---|
| 도메인 | 미정 | 없음 (`*.vercel.app` 사용 중) | | 미정 |
| GitHub | 플랜더 | `planderdev/jubutech` (공개 저장소) | 소유 | 사용 중 |
| Vercel | 플랜더 | 팀 `planderdevs-projects` — `jubutech`(웹 관리자·랜딩), `jubutech-app`(앱 웹 미리보기), `jubutech-php-demo`(팀장 PHP 시안) | 소유 | 사용 중 — 팀 플랜(Hobby/Pro) **확인 필요** |
| Supabase | 플랜더 | `planderdev's Org` — 프로젝트 `jubutech` (`ap-northeast-2`) | 소유 | 사용 중 (개발용 데이터) |
| Figma | 플랜더 | `planderofficial` — PLANDER_PROJECT 팀 「주부테크 앱 UI」 | 소유 | 참고용 |
| Expo/EAS | 미정 | 로그인 안 됨 | | 미정 (스토어 빌드 전 필요) |
| 카카오·네이버 로그인 | 미정 | 개발자 콘솔 앱 없음 | | 미정 (`docs/KAKAO-LOGIN-setup.md`) |
| Apple Developer · Google Play | 미정 | 없음 | | 미정 |
| Resend | 미사용 | | | |

- 환경 변수 (이름만):
  - 웹 `apps/web`: `ADMIN_ACCESS_KEY`, `AUTH_SECRET`, `AUTH_NAVER_ID`, `AUTH_NAVER_SECRET`, `AUTH_KAKAO_ID`, `AUTH_KAKAO_SECRET`, `NEXT_PUBLIC_DEMO_LOGIN`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - 모바일 `apps/mobile`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_AUTH_ENABLED`, `EXPO_PUBLIC_WEB_URL`
- 개인정보: 회원 가입·응모(연락처·주소)를 받게 되면 처리방침의 수탁자·보관 항목 확정 필요 (`docs/RELEASE-checklist-stage1.md`)
