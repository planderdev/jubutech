import * as shared from "@jubutech/shared";

/**
 * 웹(admin7·광고주 센터·사용자 웹) 시계를 실제 시각으로 (2026-12-22, 모바일 `apps/mobile/src/lib/clock.ts` 와 같은 방식).
 *  1) 시계 모드를 real 로 — shared 의 `appNow()` 와 기본 인자(`now = appNow()`)가 지금 시각을 쓴다.
 *  2) 2026-10-21 을 "오늘"로 보고 적힌 `DEMO_*` 픽스처(응모·후기·생활력·대기자·초대 코드 등)의 날짜를 오늘 기준으로 통째로 옮긴다.
 *     `mock.ts` 의 예전 데모 자료(캠페인·글)는 원래부터 오늘 기준 상대 날짜라 건드리지 않는다.
 * 이 파일은 `lib/store.ts` 와 `components/providers.tsx` 가 **첫 줄에서** import 한다 — 스토어가 픽스처를 복사해 시드를 만들기 전에 옮겨야 한다.
 * 서버 렌더(빌드·SSR)에서도 실행되지만 날짜가 들어간 화면은 스토어 하이드레이션 뒤에만 그려지므로(AppShell 스켈레톤) HTML 에 구워지지 않는다.
 */
shared.setClockMode("real");
export const DEMO_SHIFT_DAYS = shared.applyDemoShift(shared.demoShiftDays(), shared as unknown as Record<string, unknown>);
