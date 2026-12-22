# 카카오 로그인 연결 절차 (모바일 · 2026-10-30 작성, 2026-12-22 갱신)

앱 코드는 준비돼 있다(`apps/mobile/src/lib/auth.tsx`, `app/login.tsx`, `app/auth/callback.tsx`). 아래 계정 설정만 하면 동작한다.
방식: **Supabase Auth 의 카카오 OAuth** — 네이티브 카카오 SDK 없이 시스템 브라우저로 로그인하므로 Expo Go 에서도 되고, 앱스토어 심사용 빌드에서도 같은 코드를 쓴다.

**지금 상태 (2026-12-23, 최신): 로그인을 켜고 미리보기에 배포했다. 남은 확인은 실제 가입 한 번.**
- 카카오 앱을 **비즈 앱으로 전환**했다 — 대표가 준 사업자등록증의 등록번호를 넣자 카카오비즈니스에 등록된 사업자 정보(상호 "퀸메이커")가 불러와졌고, 확인란 동의 후 저장(대표 승인). 앱 기본 정보의 회사명도 "퀸메이커" 로 맞췄다. 사업자 등록번호·대표자·주소는 이 저장소(공개)에 적지 않는다.
- 동의항목: 닉네임 필수, 프로필 사진 선택, **카카오계정(이메일) 선택 동의**("값이 없으면 입력 요청" 은 끔).
- 결과: KOE205 가 사라지고 카카오 동의 화면이 뜬다(서비스명 "주부테크", 회사 "퀸메이커", 필수 닉네임 / 선택 프로필 사진·이메일).
- 앱: `apps/mobile/.env.local` 에 `EXPO_PUBLIC_AUTH_ENABLED=1` 추가 → `scripts/deploy-app-web.sh --prod` 로 https://jubutech-app.vercel.app 갱신. 배포본 `/login` 의 "카카오로 3초 만에 시작" 이 카카오 동의 화면까지 가는 것을 확인.
- **아직 안 한 확인:** 동의 버튼을 눌러 실제로 가입되는지(돌아온 뒤 세션, `profiles` 행·가입 포인트 생성), 2026-12-22 보안 변경이 실제 로그인 토큰으로도 맞는지. 동의는 본인 카카오 계정의 일이라 대표가 직접 누른다.
- 2026-12-23 정리: 로그인 화면의 데모 안내는 로그인이 켜진 빌드에서 숨겼다. 로그인한 회원 데이터는 Supabase 에서 읽는다(`docs/SUPABASE-connect.md` "회원 데이터 연결") — 실제 로그인으로는 아직 확인 전.

**이전에 막혔던 곳 (2026-12-23, 해결됨): 카카오가 KOE205 로 로그인을 거절했다.**
- Supabase 쪽은 정상이다 — `/auth/v1/settings` 의 `external.kakao=true`, 대시보드에서 Kakao enabled·Allow users without an email 둘 다 ON.
- 그런데 Supabase 는 카카오로 보낼 때 범위를 항상 `account_email profile_image profile_nickname` 으로 요청한다(인증 주소의 `scope` 값으로 확인, Supabase Auth 소스 `internal/api/provider/kakao.go` 도 같음). 앱에서 범위를 빼는 방법은 없다(`scopes` 옵션은 추가만 된다).
- 우리 카카오 앱은 비즈 앱이 아니라 `account_email` 이 "권한 없음" 이고, 카카오는 설정되지 않은 범위가 오면 "잘못된 요청 (KOE205)" 를 낸다. 로그인된 카카오 계정으로 인증 주소를 열어 직접 확인했다.
- Supabase 공식 안내의 "이메일을 빼고 Allow users without an email 을 켜면 된다" 는 이 구성에서는 맞지 않았다. 그 스위치는 카카오가 이메일을 **돌려주지 않았을 때** 가입을 허용할 뿐, 요청 범위를 바꾸지 않는다.
- 풀 길 두 가지(대표 결정 필요): ① 카카오 앱을 비즈 앱으로 전환해 이메일 동의항목을 **선택 동의**로 켠다(개인 개발자는 본인인증 + 카카오비즈니스 약관 동의 + 앱 아이콘 등록, 사업자는 사업자 정보 등록). 동의 화면에 이메일이 선택 항목으로 보이고 동의한 사람의 이메일은 Supabase 에 저장된다. ② Supabase 의 카카오 리다이렉트를 쓰지 않고 카카오 OIDC 로 직접 로그인한 뒤 `signInWithIdToken` 으로 넘긴다(코드 교환용 서버 함수 필요, 이메일 범위 없이 가능).
- **대표 결정(2026-12-23): ① 비즈 앱 전환.** 이메일은 "받지 않음" 에서 **"선택 동의로 받음"** 으로 바뀐다 — 동의한 회원의 이메일만 Supabase `auth.users` 에 저장된다. 처리방침 수집 항목에 이메일(선택)을 넣어야 한다. 진행: 앱 아이콘 등록 완료(앱 아이콘 `apps/mobile/assets/images/icon.png` 축소본) → **대표가 콘솔 "앱 → 일반 → 비즈니스 정보" 에서 "개인 개발자 비즈 앱 전환"(본인인증 + 카카오비즈니스 약관 동의) 또는 "사업자 정보 등록"** → 그 뒤 동의항목에서 `account_email` 을 선택 동의로 설정 → 로그인 재확인.
- 이 문제가 풀릴 때까지 앱의 로그인 스위치(`EXPO_PUBLIC_AUTH_ENABLED`)는 켜지 않았고 미리보기도 재배포하지 않았다.

**콘솔 설정 상태 (2026-12-23):** 카카오 콘솔 설정(아래 1번)과 Supabase 2-1 은 끝났다. 남은 것은 **2-1 하나** — Supabase 의 Kakao 제공자에 REST API 키·클라이언트 시크릿을 넣고 "Allow users without an email" 을 켜는 일(키 입력은 대표가 직접). 그 뒤 3·4 를 한다.
- 카카오 앱: "주부테크" (앱 ID `1706801`, 회사명 "주부테크", 카테고리 라이프스타일, 비즈 앱 아님). 대표가 로그인한 플랜더 카카오 계정이 Owner.
- 카카오 로그인 사용 설정 ON. 동의항목: 닉네임 필수, 프로필 사진 선택, 이메일은 "권한 없음"(비즈 앱 아님) 그대로.
- 기본 REST API 키에 리다이렉트 URI `https://khepqjkblymwzuufzull.supabase.co/auth/v1/callback` 등록. 클라이언트 시크릿은 키 발급 때부터 활성화 ON 이었다.
- 아직 확인 못 한 것: 실제 로그인. Supabase 가 `account_email` 범위를 함께 요청해 카카오가 KOE205 로 거절하는지는 2-1 뒤에 로그인해 봐야 안다. 거절되면 개인 개발자 비즈 앱 전환(본인인증 + 앱 아이콘 등록)으로 이메일 권한을 받는 길이 있다.
- 콘솔이 권하는 것(미설정): 연결 해제 웹훅 — 사용자가 카카오 쪽에서 연결을 끊었을 때 알림을 받아 개인정보를 지우는 용도. 운영 전 할 일.

**이전 상태 (2026-12-22):** Supabase 에 카카오 제공자가 꺼져 있다(`/auth/v1/settings` 의 `external.kakao=false`). 로그인을 켠 채(`EXPO_PUBLIC_AUTH_ENABLED=1`) 웹으로 실행해 "카카오로 시작" → Supabase 인증 주소(`provider=kakao`, PKCE, `redirect_to=…/auth/callback`)까지 가는 것을 확인했다. 그 뒤는 아래 1 과 2-1 을 해야 진행된다. **2-2(Site URL·Redirect URLs)는 같은 날 등록을 마쳤다** — 대시보드에서 저장 후 새로고침해 Site URL 과 Redirect URL 5개를 확인.
같은 날 고친 것: 로그인을 켜면 웹 빌드가 서버 렌더에서 `window is not defined` 로 죽던 문제(`lib/supabase.ts` 의 세션 저장소).

**정한 것 (2026-12-22 대표 결정, 프로젝트 카드에 기록):**
1. 카카오 개발자 앱은 **플랜더 카카오 계정**으로 만든다. 다른 서비스(GitHub·Vercel·Supabase)와 같이 지금은 플랜더 계정으로 운영하고, **나중에 클라이언트에게 이관**한다. 이관 때는 클라이언트 계정을 앱 멤버로 초대한 뒤 소유자를 넘기고, 클라이언트 시크릿을 재발급해 Supabase 값을 바꾼다.
2. **이메일은 선택 동의로 받는다 (2026-12-23 변경 — 처음엔 받지 않기로 했으나, Supabase 가 항상 이메일 항목을 요청해 KOE205 가 나서 비즈 앱 전환 뒤 선택 동의로 열었다).** 동의하지 않아도 닉네임·프로필 사진만으로 가입된다. 그래서 아래 1-4 의 이메일 동의항목은 건너뛰고, 2-1 에서 **Allow users without an email 을 반드시 켠다**. 개인정보처리방침에는 닉네임·프로필 사진을 수집 항목으로 적는다. 이메일이 필요해지면 그때 비즈 앱 전환을 다시 정한다.

키·시크릿은 저장소·채팅에 적지 않는다. 카카오 콘솔에서 복사해 Supabase 대시보드에 바로 붙여 넣는다.

## 1. 카카오 개발자 콘솔 (https://developers.kakao.com)

메뉴 이름은 2026-12 기준 Supabase 공식 안내(https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao)를 따랐다.

1. (완료) 플랜더 카카오 계정으로 로그인 → **앱** → **앱 생성** (앱 이름 "주부테크", 회사명, 카테고리).
2. (리다이렉트 URI 등록·시크릿 활성화 완료) **앱 설정 → 앱 → 플랫폼 키** → `REST API 키` 의 더보기 → **수정**. 이 화면에서 세 가지를 한다.
   - `REST API 키` 값 = Supabase 의 **Client ID**
   - **카카오 로그인 리다이렉트 URI** 에 `https://khepqjkblymwzuufzull.supabase.co/auth/v1/callback` 등록
   - **카카오 로그인 클라이언트 시크릿** 코드 확인 후 **활성화** = Supabase 의 **Client Secret**
3. (완료) **제품 설정 → 카카오 로그인 → 일반** → 사용 설정 **ON**.
4. (완료) **제품 설정 → 카카오 로그인 → 동의항목**:
   - 닉네임(`profile_nickname`) 필수, 프로필 사진(`profile_image`) 선택
   - 카카오계정 이메일(`account_email`) 은 받지 않기로 했으므로 설정하지 않는다(비즈 앱에서만 설정할 수 있는 항목이다).
5. 테스트 계정: 앱이 개발 단계일 때 팀원으로 등록한 카카오 계정만 로그인되는지는 **콘솔에서 확인 필요**(예전 안내 기준). 로그인이 "권한 없음"으로 막히면 앱 설정 → 팀 관리에서 테스터 계정을 초대한다.

## 2. Supabase 대시보드 (프로젝트 `jubutech`)

1. (완료 2026-12-23, 대표가 직접 입력) **Authentication → Sign In / Providers → Kakao**: Enabled ON, Client ID·Client Secret 입력 → Save.
   - **Allow users without an email** 도 ON — 이메일을 받지 않으므로 필수다. (켜지 않으면 가입이 거절된다)
2. **Authentication → URL Configuration** (2026-12-22 완료 — 이전 값은 Site URL `http://localhost:3000`, Redirect URLs 없음):
   - Site URL: `https://jubutech-app.vercel.app`
   - Redirect URLs (전부 추가):
     - `https://jubutech-app.vercel.app/auth/callback` (앱 웹 미리보기)
     - `http://localhost:8083/auth/callback`, `http://localhost:8086/auth/callback` (로컬 웹 확인)
     - `jubutech://auth/callback` (빌드 앱, `app.json` scheme)
     - `exp://**` (Expo Go 개발)
   - 여기에 없는 주소로는 돌아오지 못하고 Site URL 로 보내진다.
3. 가입 즉시 `profiles` 행과 가입 포인트는 `handle_new_user` 트리거가 만든다(이미 적용).

## 3. 앱 켜기 (1·2 가 끝난 뒤)

1. `apps/mobile/.env.local` 에 `EXPO_PUBLIC_AUTH_ENABLED=1` 추가(주소·공개 키는 이미 있다). 비워 두면 지금처럼 데모(서연맘)로 둘러본다.
2. 확인: `curl -s -H "apikey: <공개 키>" https://khepqjkblymwzuufzull.supabase.co/auth/v1/settings` 의 `external.kakao` 가 `true`.
3. 웹 미리보기 재배포: `scripts/deploy-app-web.sh --prod` (빌드 때 위 값이 번들에 들어간다).

## 4. 동작 확인

1. 웹 미리보기(또는 `npm run web -w apps/mobile`, Expo Go) → 마이 탭 → 로그인 → "카카오로 시작" → 카카오 동의 → 앱으로 돌아오면 마이 탭에 카카오 닉네임.
2. Supabase → Authentication → Users 에 사용자, `profiles` 에 행·`point_logs` 에 가입 포인트가 생겼는지 확인.
3. 2026-12-22 보안 변경(프로필 읽기·수정 범위, 생활력 점수, SNS 채널)을 실제 로그인 토큰으로 한 번 확인한다(`docs/SUPABASE-connect.md`).
4. 실패 시: Supabase Auth Logs 에서 `redirect_to` 불일치(2-2 미등록), 카카오 `KOE006`(리다이렉트 URI 미등록)·`KOE101`(키 오류)·`KOE205`(동의항목에 없는 항목 요청 — 이메일을 안 받는데 "Allow users without an email" 이 꺼져 있거나, 그래도 나면 비즈 앱 전환이 필요)를 본다.

## 5. 아직 안 한 것 / 결정 필요
- **웹과 계정 통합**: 웹(apps/web)은 Auth.js(JWT, `AUTH_KAKAO_ID`)로 카카오를 쓴다. 한 계정으로 합치려면 웹도 Supabase Auth 로 옮기는 것이 단순하다(W8 에서 함께).
- 응모·후기·지갑 데이터는 아직 데모 회원(서연맘) 기준. 로그인 사용자로 바꾸는 일은 Supabase 연결(W8)과 함께.
  → 로그인만 연결한 직후에는 **마이 탭 이름은 카카오 닉네임인데 응모·지갑 내용은 데모(서연맘)** 인 섞인 상태가 된다. 다음 작업이 회원 데이터 연결이다.
- 네이버 로그인은 Supabase 기본 제공자에 없어 2단계(커스텀 OIDC 또는 웹 전용)로 미룬다.
- 지역 인증(1-4 「내 지역 지원금」의 `User.region`)은 카카오 프로필에 주소가 없으므로 온보딩에서 직접 고르는 화면이 필요하다.
