# 주부테크 (JubuTech)

## 플랜더 프로젝트 카드

> 2026-12-22 대표 확인: 운영 방식 A 확정. "미정"·"확인 필요"로 남은 항목(도메인, Vercel 팀 플랜, Expo/EAS, 네이버, 스토어 계정)은 해당 작업 전에 대표에게 묻는다.

- 운영 방식: A. 플랜더 운영형 — 지금은 전부 플랜더 계정으로 만들고, 나중에 클라이언트에게 이관한다(`accounts-rule` 5장 이전 체크리스트)
- 클라이언트: 있음(이관 대상) — 회사명·담당자·계정용 공용 이메일 미기재(이관 전에 대표에게 확인)
- 결정 기록:
  - 2026-10-22 팀장(안이슬) PHP 데모를 UI/UX 사양으로, 앱은 Expo·관리자는 Next.js (`docs/DECISION-codebase-direction.md`)
  - 2026-11-12 Supabase `jubutech` 프로젝트 생성(월 $10, 대표 승인) (`docs/SUPABASE-connect.md`)
  - 2026-12-23 카카오 개발자 앱 "주부테크" 생성(대표 승인: 회사명 "주부테크", 카테고리 라이프스타일, 운영정책 확인란 동의). 카카오 로그인 ON, 동의항목(닉네임 필수·프로필 사진 선택), 리다이렉트 URI 등록. 같은 날 Supabase 인증 주소(Site URL·Redirect URL 5개) 등록
  - 2026-12-22 운영 방식 재확인(대표 결정, 같은 날 세 번째): **일단 전부 플랜더 계정으로 만들고 나중에 클라이언트에게 이관한다.** 카카오 개발자 앱도 플랜더 계정으로 만든다 — 아래 "클라이언트 계정·초대" 결정을 대체한다. 이메일을 받지 않는 것은 그대로. 이관 때 할 일: GitHub·Vercel·Supabase 이전, 카카오 앱 소유자 변경, 키 재발급, 처리방침 위탁 항목 수정
  - 2026-12-22 (대체됨) 카카오 로그인(대표 정정, 같은 날): 개발자 앱은 **클라이언트 카카오 계정**으로 만들고 플랜더는 초대받아 작업한다. 아래 "회사 공용 계정" 결정을 대체한다. 이메일을 받지 않는 것은 그대로. 카드 머리의 운영 방식(A·플랜더 자체 서비스)과 어긋나므로 다른 서비스까지 바꿀지는 대표 확인 필요
  - 2026-12-22 (대체됨) 카카오 로그인(대표 결정): 개발자 앱은 회사 공용 카카오 계정으로 만든다. 이메일은 받지 않는다 — 닉네임·프로필 사진만, Supabase 는 "Allow users without an email" 을 켠다. 비즈 앱 전환은 이메일이 필요해질 때 다시 정한다
  - 2026-12-22 회원 SNS 채널 공개 범위 축소(대표 승인): 개발 DB 에 0009 적용 — 본인·응모한 캠페인의 광고주·관리자만 읽기(응모 취소 시 광고주 열람 종료)
  - 2026-12-22 생활력 점수 본인 비공개(대표 승인): 개발 DB 에 0008 적용 — 점수를 profile_trust 표로 분리, profiles.trust_score 열 삭제(모두 0점이라 손실 없음). 본인은 trust.visibleToUsers 를 켰을 때만 읽음
  - 2026-12-22 프로필 본인 수정 가능 항목 제한(대표 승인): 개발 DB 에 0007 적용 — 회원은 닉네임·지역·태그·소개·브랜드만 직접 수정, 포인트·생활력·레벨·배지·계정 상태는 관리자·서버 함수만
  - 2026-12-22 프로필 공개 범위 축소(대표 승인): 개발 DB 에 0006 적용 — profiles 는 본인·관리자만 읽고, 공개는 public_profiles(ids) 5개 열만
  - 2026-12-22 관리자 웹(apps/web)도 실제 시각 기준으로 변경(대표 요청). 운영 사이트(jubutech.vercel.app) 재배포는 하지 않음
  - 2026-12-22 모바일 앱 날짜 기준을 실제 시각으로 변경(대표 요청). 개발 DB 데모 행 날짜 +62일(`npm run db:redate`)
  - 2026-12-22 카드 작성, 대표가 운영 방식 A 확정. 같은 날 GitHub 푸시와 개발 DB 데모 시드(체험단 8건·공지 2건) 승인

| 서비스 | 소유 | 계정·팀 | 플랜더 권한 | 상태 |
|---|---|---|---|---|
| 도메인 | 미정 | 없음 (`*.vercel.app` 사용 중) | | 미정 |
| GitHub | 플랜더 | `planderdev/jubutech` (공개 저장소) | 소유 | 사용 중 |
| Vercel | 플랜더 | 팀 `planderdevs-projects` — `jubutech`(웹 관리자·랜딩), `jubutech-app`(앱 웹 미리보기), `jubutech-php-demo`(팀장 PHP 시안) | 소유 | 사용 중 — 팀 플랜(Hobby/Pro) **확인 필요** |
| Supabase | 플랜더 | `planderdev's Org` — 프로젝트 `jubutech` (`ap-northeast-2`) | 소유 | 사용 중 (개발용 데모 데이터: 회원 7·정보 글 12·카테고리 8·체험단 8·공지 2·운영 규칙 38) |
| Figma | 플랜더 | `planderofficial` — PLANDER_PROJECT 팀 「주부테크 앱 UI」 | 소유 | 참고용 |
| Expo/EAS | 미정 | 로그인 안 됨 | | 미정 (스토어 빌드 전 필요) |
| 카카오 로그인 | 플랜더 (이관 예정) | 플랜더 카카오 계정의 개발자 앱 "주부테크" (앱 ID `1706801`, 비즈 앱 아님) | 소유(Owner) | 콘솔 설정 완료(2026-12-23) — Supabase 에 키 입력 대기 (`docs/KAKAO-LOGIN-setup.md`). 이메일은 받지 않음(닉네임·프로필 사진만). 이관 때 앱 소유자를 클라이언트 계정으로 변경 |
| 네이버 로그인 | 미정 | 개발자 콘솔 앱 없음 | | 미정 (2단계) |
| Apple Developer · Google Play | 미정 | 없음 | | 미정 |
| Resend | 미사용 | | | |

- 환경 변수 (이름만):
  - 웹 `apps/web`: `ADMIN_ACCESS_KEY`, `AUTH_SECRET`, `AUTH_NAVER_ID`, `AUTH_NAVER_SECRET`, `AUTH_KAKAO_ID`, `AUTH_KAKAO_SECRET`, `NEXT_PUBLIC_DEMO_LOGIN`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - 모바일 `apps/mobile`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_AUTH_ENABLED`, `EXPO_PUBLIC_WEB_URL`
- 개인정보: 플랜더 계정으로 운영하는 동안은 클라이언트 처리방침의 위탁(수탁자)에 플랜더를 적는다(이관 후 삭제). 회원 가입·응모(연락처·주소)를 받게 되면 처리방침의 수탁자·보관 항목 확정 필요 (`docs/RELEASE-checklist-stage1.md`)
