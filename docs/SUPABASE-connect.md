# Supabase 연결 절차 (1단계 W8)

프로젝트 ref 가 생기면 이 순서대로 한다. 2026-11-10 기준 준비는 끝났고, **프로젝트 생성만 남았다.**

## 현재 상태 (2026-11-12 연결)

| 항목 | 상태 |
|---|---|
| 프로젝트 | `jubutech` (ref `khepqjkblymwzuufzull`, `ap-northeast-2`, planderdev's Org, 월 $10) — 대표님 승인 후 생성 |
| 스키마 | `0001`~`0010` 적용 (`0005_security.sql`: 트리거 함수 rpc 차단, 광고주 평가 통계 뷰 → 함수 / `0006_profiles_public_scope.sql`: 프로필 공개 범위 축소 / `0007_profiles_self_update_guard.sql`: 본인 수정 가능 항목 제한 / `0008_profile_trust.sql`: 생활력 점수 분리 / `0009_profile_channels_scope.sql`: SNS 채널 공개 범위 축소) |
| 데이터 | 데모 회원 7명(`*@jubutech.invalid`, 로그인 불가)·정보 카테고리 8개·정보 글 12개, 2026-12-22 체험단 8건·공지 2건 추가(`seed.sql` 의 해당 두 블록). 응모·후기·커뮤니티·지갑 등 회원 데이터 시드는 아직 |
| 앱 연결 | 로그인 없이 읽는 공개 묶음을 DB 에서 읽는다 — `apps/mobile/src/lib/content.tsx`: 재테크 정보(글·카테고리), 체험단, 공지, 운영 규칙(`app_settings`). 묶음마다 행이 없으면 그 묶음만 데모를 쓴다(2026-12-22 2차). 2026-12-22 시드 뒤로 네 묶음 모두 DB 를 읽는다 — `npm run db:verify-remote` 가 익명 키로 읽은 값이 데모 원본과 같은지 비교한다. 응모·후기·커뮤니티·지갑·일지 등 회원 데이터는 아직 데모 저장소(로그인 필요) |
| 로그인 | `EXPO_PUBLIC_AUTH_ENABLED=1` 일 때만 켜진다. 카카오 제공자를 켜기 전에는 비워 둔다(데모 계정으로 둘러봄) |
| 앱 웹 배포 | Vercel `jubutech-app` (https://jubutech-app.vercel.app) — `scripts/deploy-app-web.sh` |
| 남은 보안 경고 | `is_admin()`·`delete_my_account()`·`brand_rating_stats()`·`public_profiles()` 실행 권한(의도), 유출 비밀번호 검사 꺼짐(이메일 로그인 안 씀) |

### 회원 데이터 연결 (2026-12-23, 코드 완료 · `0010` 원격 적용)

- **DB 규칙 `0010_member_flows.sql` — 2026-12-23 개발 DB에 적용(대표 승인).** 적용 뒤 함수 20개 본문이 저장소 파일과 같은지 md5 로 대조했고(전부 일치), 트리거 10개·정책 교체·`reward.signupAmount` 를 확인했다. 보안 점검(advisors)은 경고만 — 로그인 회원이 부를 수 있는 `decide_review`·`award_comment_like`·`my_apply_block_until` 은 의도한 것이고 함수 안에서 권한을 다시 본다. 응모·후기·포인트·커뮤니티·초대·문의의 쓰기 규칙을 서버에서 강제한다(회원이 스스로 선정·승인·포인트 적립을 못 하게). 후기 검수는 `decide_review()` 함수 하나로만 한다. 점검: `npm run check:flows` (임베디드 Postgres, 97항목), `check:rls`, `db:check`.
- **앱** — 로그인이 켜진 빌드(`EXPO_PUBLIC_AUTH_ENABLED=1`)는 `apps/mobile/src/lib/live-store.tsx` 가 회원 데이터를 Supabase 에서 읽고 쓴다(`member-data.ts`). 화면은 그대로 `useDemo()` 를 쓴다. 로그인 전(손님)은 공개 글만 보고 내 기록은 비어 있으며, 쓰는 동작은 로그인 화면으로 보낸다. 로그인을 켜지 않은 빌드는 예전처럼 기기 안 데모(`demo-store.tsx`).
- **확인한 것** — 타입 점검, 손님 화면(마이·커뮤니티·체험단·로그인)에서 데모 회원 데이터가 나오지 않는 것, 커뮤니티 읽기가 실제 DB로 가는 것.
- **아직 확인하지 못한 것** — 로그인한 회원의 읽기·쓰기 전체(응모·후기·글쓰기 등). 실제 카카오 로그인 한 번이 필요하다(동의 화면의 "동의하고 계속하기"는 대표가 누른다).
- **남은 것** — 관리자 웹(`/admin7`)은 아직 브라우저 안 데모 데이터다(선정·후기 검수를 실제 DB에 하려면 연결 필요). 후기 기한 초과 처리(예약 작업), 서버 푸시, 출금은 없음.

### 날짜 기준 (2026-12-22)

- 모바일 앱은 **실제 시각**으로 모집 상태·D-day·마감 알림을 계산한다 (`packages/shared/src/clock.ts` 의 `appNow()`, 앱 시작 시 `apps/mobile/src/lib/clock.ts` 가 켠다).
- 데모 픽스처는 2026-10-21 을 "오늘"로 보고 적혀 있어, 앱이 시작할 때 날짜만 오늘 기준으로 통째로 옮긴다(`applyDemoShift`). DB 에서 읽은 행은 앱이 옮기지 않는다.
- 그래서 개발 DB 의 데모 행(체험단·정보 글·공지)은 직접 옮겨 둬야 한다: `npm run db:redate` 가 지금 DB 상태를 읽어 필요한 만큼만 옮기는 SQL 을 출력한다(실행은 MCP `execute_sql` 이나 SQL 편집기). 2026-12-22 에 +62일 적용.
- DB 의 데모 행은 그날 이후 실제 시간처럼 흘러간다(마감이 지나면 모집 종료). 다시 "오늘 기준"으로 되돌리려면 `npm run db:redate` 를 다시 돌린다. `seed.sql` 자체는 10월 날짜 그대로 둔다(생성 결과 고정).
- 웹(admin7·광고주 센터·사용자 웹)도 같은 날 실제 시각으로 바꿨다: `apps/web/src/lib/clock.ts` 를 `lib/store.ts`·`components/providers.tsx` 가 첫 줄에서 import 한다. 웹은 원래 동작 시각(`new Date()`)은 실제였고 `DEMO_*` 픽스처만 10월 날짜라 "기한 지난 미제출" 같은 숫자가 어긋나 있었다(2건 → 스냅샷대로 1건). 브라우저 저장 키는 `jubutech:demo:v4`.
- 점검 스크립트·시드 생성기(`check:shared`, `db:check`, `db:seed`)는 결과를 고정하려고 데모 시계 그대로 둔다.
- 점검: `npm run check:clock`, `npm run db:verify-remote`.

### 보안 점검 (2026-12-22, 읽기 전용)

| 항목 | 결과 |
|---|---|
| 저장소(공개)에 올라간 env·비밀값 | `.env.example` 2개뿐. 추적 파일에서 JWT·secret 키·관리자 키 패턴 없음 |
| 배포된 앱 번들(jubutech-app) | 공개용 publishable 키 1개만. service_role·secret 키 없음 (`sb_secret_` 문자열은 supabase-js 의 접두사 검사 코드) |
| RLS | public 테이블 31개 전부 켜짐 |
| 앱이 익명으로 읽는 테이블 쓰기 | `campaigns`·`notices`·`app_settings`·`info_articles`·`info_categories` 는 `is_admin()` 또는 본인(`auth.uid()`)만 쓸 수 있다 — 익명 키로는 쓰기 불가(정책 정의 확인) |
| Supabase 보안 어드바이저 | 경고만(의도로 기록한 것): `is_admin()`·`brand_rating_stats()`·`delete_my_account()`·`public_profiles()` 실행 권한, 유출 비밀번호 검사 꺼짐 |

### 프로필 공개 범위 축소 (2026-12-22 적용, `0006_profiles_public_scope.sql`)

점검에서 나온 문제: `profiles: public read` 정책이 `using (true)` 라서 공개 키만 있으면 누구나 모든 회원의 `name`(실명)·`masked_contact`·`points`·`trust_score`·`account_status` 를 읽을 수 있었다(가상 데모 회원 7명뿐이라 실제 노출은 없었다).

| | 적용 전 | 적용 후 |
|---|---|---|
| 공개 키로 `profiles` 읽기 | 7행, 15개 열 전부 | 0행 |
| 로그인 회원 | 모든 회원 전체 열 | 본인 행만 (`profiles: self read`) |
| 관리자 | 전체 | 전체 (`profiles: admin all`, 그대로) |
| 남의 닉네임 등 | `profiles` 직접 조회 | `rpc('public_profiles', { ids })` → `id`·`nickname`·`level`·`badges`·`region` 5개 열만 |

- `public_profiles(ids uuid[])` 는 id 를 알아야만 조회된다(전체 회원 목록 불가). 한 번에 200명까지, 201번째부터는 무시한다.
- 뷰가 아니라 함수인 이유: 0005 에서 정한 대로 SECURITY DEFINER 뷰(어드바이저 오류 등급)를 피한다. 그래서 어드바이저의 "SECURITY DEFINER 함수 실행 가능" 경고에 `public_profiles` 가 하나 더 붙는다(의도).
- 앱에서 쓸 때: 글·후기 목록을 읽은 뒤 작성자 id 를 모아 한 번 호출한다. PostgREST 임베드(`author:profiles(nickname)`)는 남의 행이 안 읽혀서 쓸 수 없다.
- `region` 은 그대로 공개되므로 **시 단위까지만 저장한다**(예: `성남시`). 동·상세 주소를 넣지 않는다.
- 점검: `npm run check:rls` (임베디드 Postgres 에서 익명·회원·관리자 역할로 읽기·수정 범위 확인, 원격 DB 는 건드리지 않음).

### 프로필 본인 수정 가능 항목 제한 (2026-12-22 적용, `0007_profiles_self_update_guard.sql`)

점검에서 나온 문제: `profiles: self update` 가 열을 가리지 않아서, 로그인한 회원이 API 로 자기 `points`·`trust_score`·`level`·`badges`·`account_status`(정지 해제)·`name`·`masked_contact` 를 직접 바꿀 수 있었다(`role` 만 막혀 있었다).

- 회원이 직접 바꿀 수 있는 열: `nickname`·`region`·`tags`·`intro`·`brand`. 그 밖의 열이 하나라도 달라지면 수정 전체를 거절한다(오류 코드 `42501`).
- 방식: `profiles` 의 `before update` 트리거(`guard_profile_self_update`). **허용 목록**이라 나중에 열을 추가해도 기본은 "회원이 못 바꿈"이다. 회원이 바꿀 수 있어야 하는 열을 추가하면 함수의 `editable` 목록에 넣는다.
- 막지 않는 경로: 관리자(`is_admin()`), `service_role`, 그리고 SECURITY DEFINER 함수(앞으로 만들 포인트 적립 등). 생활력 점수는 0008 부터 `profiles` 가 아니라 `profile_trust` 에 있다. **포인트·레벨·배지를 바꾸는 기능은 앱에서 `profiles` 를 직접 고치지 말고 서버 쪽 함수로 만든다.**
- 열 권한(`grant update (열)`)으로 하지 않은 이유: 그러면 관리자가 자기 로그인으로 회원 정지·포인트 조정을 못 하게 된다.
- 확인 범위: 동작은 `npm run check:rls` 로 임베디드 Postgres 에서 확인했다(회원의 7개 열 수정 거절, 허용 5개 열 수정 통과, 관리자·서버 함수·생활력 트리거 통과). 개발 DB 에서는 트리거가 걸려 있고 켜져 있는 것까지 확인했다 — 실제 로그인 토큰으로 해 보는 확인은 로그인 연결 뒤에 한다.

### 생활력 점수를 본인에게도 안 보이게 (2026-12-22 적용, `0008_profile_trust.sql`)

점검에서 나온 문제: 점수가 `profiles.trust_score` 열에 있어서 본인 행을 읽을 수 있는 회원은 자기 점수도 읽을 수 있었다. 운영 규칙 `trust.visibleToUsers=false` 와 어긋났다.

- 점수를 **`profile_trust` 표**(`profile_id`·`score`·`updated_at`)로 옮기고 `profiles.trust_score` 열은 없앴다. 행이 없으면 0점이다(이벤트가 한 번이라도 쌓여야 행이 생긴다).
- 읽기는 변동 이력(`trust_events`)과 같은 규칙: 관리자는 항상, 본인은 `app_settings` 의 `trust.visibleToUsers` 가 `true` 일 때만. 관리자 설정에서 규칙을 켜면 DB 도 따라 열린다.
- 쓰기는 누구에게도 열지 않았다(API 역할은 읽기 권한만). 점수는 `trust_events` 에 이벤트가 들어갈 때 트리거(`apply_trust_event`)만 고친다. 관리자가 점수를 조정할 때도 이벤트를 넣는다.
- 열 권한(`grant select (열)`)으로 막지 않은 이유: 그러면 `profiles` 의 `select *` 가 전부 실패하고 관리자도 자기 로그인으로 점수를 못 읽는다.
- 개발 DB 의 점수는 7명 모두 0점이었다(생활력 이벤트를 넣은 적이 없다) — 열을 없애며 잃은 값은 없다. 데이터가 있는 DB 에 적용해도 점수가 보존되는 것은 로컬에서 확인했다.
- 확인: 공개 키로 `profile_trust` 는 권한 거부(42501), `profiles.trust_score` 는 없는 열(42703). 회원·관리자 역할별 동작은 `npm run check:rls`. `npm run db:check` 도 이제 마이그레이션 전체를 적용해 본다.

### 회원 SNS 채널 공개 범위 축소 (2026-12-22 적용, `0009_profile_channels_scope.sql`)

점검에서 나온 문제: `profile_channels: public read` 가 `using (true)` 라서 공개 키만 있으면 누구나 모든 회원의 SNS 주소·팔로워 수를 읽을 수 있었다(지금 0행이라 실제 노출은 없었다).

- 읽을 수 있는 사람: **본인**(기존 `owner write`), **그 회원이 응모한 캠페인의 광고주**(`advertiser read applicants`), **관리자**(`admin all`).
- 광고주는 응모 상태가 `cancelled`(회원이 응모 취소)가 되면 다시 못 본다. 탈락(`rejected`)·완료 뒤에는 계속 보인다 — 이 범위를 더 줄일지는 정하지 않았다.
- 쓰기는 본인과 관리자만(광고주는 읽기만).
- 확인: 동작은 `npm run check:rls` 로 임베디드 Postgres 에서 확인했다(익명 0행, 회원은 자기 것만, 광고주는 자기 캠페인 응모자 것만, 취소 뒤 안 보임, 광고주 수정 불가). 개발 DB 는 표가 비어 있어서 정책이 바뀐 것까지만 확인했다.

이로써 2026-12-22 점검에서 나온 회원 정보 관련 항목(프로필 공개 읽기, 본인 수정 범위, 생활력 점수, SNS 채널)은 모두 적용했다. 로그인을 연결하면 실제 로그인 토큰으로 `check:rls` 와 같은 항목을 개발 DB 에서 한 번 확인한다.

데모 회원 정리(운영 데이터가 쌓이기 전에): `delete from auth.users where email like '%@jubutech.invalid';` — 프로필과 그 회원의 글·캠페인이 함께 지워진다.

### 관리자 「실서비스 운영」 (2026-12-23, 코드 완료 · 로그인 전 화면까지 확인)

회원 앱이 실제 DB 에 쓰기 시작하면 운영자도 같은 DB 를 봐야 한다. 예전 `/admin7/*` 화면은 브라우저 안 데모 데이터라 실제 회원에게 닿지 않는다.

- 위치: `/admin7/live` (요약 · 응모 선정 · 후기 검수 · 캠페인 공개/모집 · 커뮤니티 검토 · 문의 답변 · 회원 정지). 코드: `apps/web/src/lib/admin-live.ts`, `components/admin/live.tsx`, `app/admin7/live/*`.
- 문은 두 겹: ① 접속 키(미들웨어, 기존) ② 관리자 계정 로그인(카카오 + `profiles.role = admin`). 데이터를 여는 것은 ②이고 DB 의 RLS("… admin all")가 판단한다. 서비스 키는 쓰지 않는다.
- 후기 결과는 `decide_review()` 로만 확정(리워드·알림 한 번에). 선정·미선정은 `applications` 수정 → 트리거가 알림을 보낸다.
- 켜는 법: `NEXT_PUBLIC_SUPABASE_URL` · `NEXT_PUBLIC_SUPABASE_ANON_KEY` · `NEXT_PUBLIC_ADMIN_LIVE=1`. 켜지면 관리자 메뉴에는 실제 운영 화면만 남고, 데모 계정·데모 데이터 화면(예전 `/admin7/*`)은 주소로 들어와도 `/admin7/live` 로 보낸다(2026-12-23 대표 지시: 실제 개발에서 데모 계정 내용 제외).
- 아직 필요한 것(대표 확인): Supabase Redirect URLs 에 `<관리자 주소>/admin7/live` 등록, 운영자 계정에 admin 권한 부여(SQL), 운영 사이트 환경 변수·재배포.
- 확인한 것: 타입 점검, 로컬에서 접속 키 → 로그인 안내 화면, 예전 주소(`/admin7/users`)가 실제 운영 화면으로 넘어가고 메뉴에 데모 화면이 없는 것. 확인 못 한 것: 관리자 로그인 이후의 목록·저장(관리자 계정이 아직 없다).
- 아직 없는 화면: 캠페인 등록·수정, 공지·정보 글, 포인트 수동 지급, 운영 규칙(app_settings).

### 실제 빌드에서 데모 계정 내용 제외 (2026-12-23, 대표 지시)

- 앱: 검토용 데모(서연맘 계정·예시 글·예시 체험단·예시 리뷰)는 `EXPO_PUBLIC_DEMO=1` 을 직접 켠 빌드에서만 나온다(`lib/supabase.ts` `demoMode`).
- 로그인이 켜진 실제 빌드는 DB 에서 읽은 것만 보여 준다. 읽지 못했거나 행이 없으면 빈 목록이고 예시로 채우지 않는다(`lib/content.tsx`). 체험단 상세의 예시 리뷰도 나오지 않는다.
- 로그인 설정이 빠진 빌드는 데모 계정으로 넘어가지 않고 "지금은 앱을 이용할 수 없어요" 안내만 보여 준다(`app/_layout.tsx`). 스토어 빌드에 환경 변수가 빠져도 데모가 출시되지 않는다.
- 확인: 로그인 켠 미리보기(체험단 목록은 DB 값, 상세 리뷰 0건), 설정 없는 미리보기(안내 화면), `EXPO_PUBLIC_DEMO=1` 미리보기(예전 데모 그대로).
- 개발 DB 의 데모 회원 계정 4개(서연맘 등, 로그인 불가·딸린 데이터 없음)는 2026-12-23 대표 승인으로 삭제했다. `supabase/seed.sql` 을 다시 넣으면 되살아나므로 운영 DB 에는 시드의 회원 부분을 넣지 않는다.
- 남은 것: 데모 광고주 2 · 운영 1 계정과 그 계정이 소유한 예시 체험단 8건. 계정을 지우면 체험단도 함께 지워지므로 실제 캠페인을 등록할 때 함께 정리한다(대표 결정).

## 0. 지금 준비된 것

| 항목 | 위치 | 확인 방법 |
|---|---|---|
| 스키마 4개 | `supabase/migrations/0001_init.sql` ~ `0004_app_model.sql` | `npm run db:check` 가 임베디드 Postgres(PGlite)에 전부 적용 |
| 데모 시드 | `supabase/seed.sql` (생성 파일) | `npm run db:seed` 로 다시 만든다 |
| 행 ↔ 앱 객체 변환 | `packages/shared/src/db-map.ts` | `npm run db:check` 가 시드를 다시 읽어 `DEMO_*` 와 같은지 비교 (회원·체험단·응모·후기·정보·글·댓글·지갑·생활력·일지) |
| 규칙 판단 | `packages/shared/src/*.ts` | `npm run check:shared` |
| 클라이언트 | `apps/mobile/src/lib/supabase.ts`, `apps/web` | 환경 변수가 비면 데모 모드로 동작 |

## 1. 프로젝트 만들기 (대표님 결정)

- 조직 `planderdev's Org` 에 새로 만들면 **월 $10** 이 든다(2026-11-10 Supabase 비용 조회).
- 다른 무료 조직이나 기존 프로젝트를 쓰려면 ref 만 알려 주면 된다. 다른 서비스 프로젝트에 섞지 않는다.
- 지역은 다른 프로젝트처럼 `ap-northeast-2`(서울).

## 2. 스키마·시드 적용

1. `0001` → `0002` → `0003` → `0004` 순서로 적용한다(MCP `apply_migration` 또는 `supabase db push`).
2. **개발용 프로젝트에만** `seed.sql` 을 넣는다. 데모 회원은 비밀번호 없는 계정이라 로그인할 수 없다.
3. 타입을 만든다: MCP `generate_typescript_types` 결과로 `packages/shared/src/database.ts` 를 교체.
4. 보안 점검: MCP `get_advisors`(security) 결과의 RLS 경고를 0003·0004 에서 정리.

## 3. 환경 변수

| 앱 | 키 |
|---|---|
| 모바일 `apps/mobile/.env` | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` |
| 웹 `apps/web/.env.local` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`(서버 전용) |

카카오 로그인은 `docs/KAKAO-LOGIN-setup.md` (REST 키·시크릿, Redirect URL).

## 4. 데이터 어댑터 교체 (코드 작업)

- 모바일 `lib/demo-store.tsx`: 로그인 상태면 `hydrate` 에서 AsyncStorage 대신 DB 를 읽고(`rowTo*`), 각 동작은 `*ToRow` 로 쓴다. 비로그인은 지금처럼 기기 데모.
- 웹 `lib/store.ts`(zustand): admin7·광고주 센터부터 같은 변환 함수로 바꾼다. 이때 앱과 관리자가 처음으로 같은 데이터를 본다.
- 운영 규칙: `app_settings` 를 읽어 `resolveRules` 로 덮어쓴다(앱 `useRules`, 웹 `useRules`).
- 후기 승인·리워드·생활력은 한 번에 처리하는 RPC(`decide_review`)로 묶는다(0003 주석).

## 5. 결정이 필요한 것 (연결과 함께)

- **가입 축하 1,000P:** `0001` 가입 트리거가 가입 즉시 1,000포인트와 원장 행을 만든다. 운영 규칙 키에는 없고, 점검표 1-6 "가입 즉시 1,000P 문구"와 같은 문제다. 지급하려면 `reward.signupAmount` 키로 옮기고, 아니면 트리거에서 뺀다. (시드는 이 행을 지운다)
- **계정 삭제 RPC:** `0003` 의 `delete_my_account` 는 세무 보존 기록(5년)과 충돌하는지 확인 후 적용.
- **광고주 평가 시드:** `DEMO_BRAND_RATINGS` 는 실제 응모 없는 예시라 시드에 넣지 않았다.

## 6. 웹 배포 (Vercel `jubutech`, 2026-11-12 확인)

- 기존 Vercel 프로젝트 `jubutech`(https://jubutech.vercel.app, Root Directory `apps/web`)를 이어 쓴다.
- 저장소 루트의 `vercel.json`·`.vercelignore` 는 팀장 PHP 데모(`jubutech-php-demo`)용이라 `apps` 를 업로드에서 뺀다. 루트에서 `vercel deploy` 하면 "Root Directory apps/web does not exist" 로 실패한다.
- 그래서 `scripts/deploy-web.sh` 가 웹에 필요한 파일만 임시 폴더에 모아 올린다. 미리보기는 그대로, 운영은 `--prod`.
- 환경 변수 `ADMIN_ACCESS_KEY`·`AUTH_SECRET` 은 Production 에만 있다. 미리보기에서는 `/admin7` 이 404, `/api/auth/session` 이 500 이다(설계대로). 미리보기에서도 관리자를 보려면 두 값을 Preview 대상에도 추가한다.
- `/Users/plander/jubutech`(이전 모노레포 폴더)도 같은 프로젝트에 연결돼 있다. 거기서 배포하면 이 코드를 덮어쓴다.
