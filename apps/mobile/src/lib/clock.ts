import * as shared from "@jubutech/shared";

/**
 * 앱 시계를 실제 시각으로 (2026-12-22). 이 파일은 루트 레이아웃이 **가장 먼저** import 한다 — 화면이 그려지기 전에
 *  1) 시계 모드를 real 로 바꾸고 (`appNow()` 가 지금 시각을 돌려준다. 모집 상태·D-day·마감 알림이 오늘 기준)
 *  2) 10월 21일 기준으로 적힌 데모 픽스처의 날짜를 오늘 기준으로 통째로 옮긴다 (DB 에서 읽은 행은 옮기지 않는다).
 * 앱을 켠 채 자정을 넘기면 픽스처는 다음 실행 때 다시 맞춰진다.
 */
shared.setClockMode("real");
export const DEMO_SHIFT_DAYS = shared.applyDemoShift(shared.demoShiftDays(), shared as unknown as Record<string, unknown>);

export const now = shared.appNow;
export const today = shared.appToday;
