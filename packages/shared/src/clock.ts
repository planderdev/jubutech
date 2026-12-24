/**
 * 앱 시계와 데모 날짜 옮기기.
 *
 * - `DEMO_NOW`: 데모 픽스처(PHP `fixtures.php`)가 만들어진 기준 시각. 픽스처 안의 날짜는 모두 이 날을 "오늘"로 보고 적혀 있다.
 * - 시계 모드 `demo`(기본): `appNow()` 가 `DEMO_NOW` 를 돌려준다 — 웹(admin7)·점검 스크립트·시드 생성기가 결과를 고정하려고 쓴다.
 * - 시계 모드 `real`: `appNow()` 가 지금 시각(KST)을 돌려준다 — 모바일 앱이 시작할 때 켠다(2026-12-22).
 *
 * 실제 시계로 바꾸면 10월 날짜의 데모 데이터는 전부 "지난 일"이 된다. 그래서 앱은 시작할 때 픽스처 날짜를
 * `demoShiftDays()` 일만큼 통째로 옮겨(`applyDemoShift`) "오늘 기준 스냅샷"으로 만든다. DB 에서 읽은 행은 옮기지 않는다
 * (개발 DB 의 데모 행은 `npm run db:redate` 가 만든 SQL 로 한 번에 옮긴다).
 */
export const DEMO_NOW = "2026-10-21T12:00:00+09:00";

export type ClockMode = "demo" | "real";
let mode: ClockMode = "demo";
export function setClockMode(next: ClockMode): void { mode = next; }
export function clockMode(): ClockMode { return mode; }

const pad = (n: number) => String(n).padStart(2, "0");
/** Date → 앱이 쓰는 KST ISO ("2026-12-22T15:04:05+09:00") */
export function kstIso(d: Date): string {
  const k = new Date(d.getTime() + 9 * 3600000);
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}:${pad(k.getUTCSeconds())}+09:00`;
}
/** 지금 시각. 시계 모드가 `demo` 면 `DEMO_NOW` */
export function appNow(): string { return mode === "real" ? kstIso(new Date()) : DEMO_NOW; }
/** 오늘 날짜(KST, "YYYY-MM-DD") */
export function appToday(): string { return appNow().slice(0, 10); }

const DAY = 86400000;
const dayNumber = (ymd: string) => Math.round(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / DAY);
/** 두 날짜("YYYY-MM-DD…") 사이 일수 (to − from) */
export function daysBetween(from: string, to: string): number { return dayNumber(to) - dayNumber(from); }
/** 날짜 부분만 `days` 일 옮긴다. 시각·시간대 표기는 그대로 */
export function shiftYmd(ymd: string, days: number): string {
  const d = new Date((dayNumber(ymd) + days) * DAY);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
/** 데모 기준일을 `today` 로 옮기려면 며칠을 더해야 하는지 (실제 시계가 아니면 0) */
export function demoShiftDays(today: string = kstIso(new Date()).slice(0, 10)): number { return daysBetween(DEMO_NOW.slice(0, 10), today); }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:\+09:00|Z))$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const shiftMonth = (ym: string, days: number) => shiftYmd(`${ym}-15`, days).slice(0, 7);

/** 문자열 하나를 옮긴다. 날짜("YYYY-MM-DD")·일시(…+09:00/Z)·월("YYYY-MM") 꼴이 아니면 그대로 */
export function shiftDateString(s: string, days: number): string {
  if (!days) return s;
  if (DATE_RE.test(s)) return shiftYmd(s, days);
  const m = DATETIME_RE.exec(s);
  if (m) return shiftYmd(m[1], days) + m[2];
  if (MONTH_RE.test(s)) return shiftMonth(s, days);
  return s;
}

/** 값 안의 모든 날짜 문자열(과 "YYYY-MM" 키)을 옮긴 **새 값**을 돌려준다. 원본은 그대로 */
export function rebaseDates<T>(value: T, days: number): T {
  if (!days) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return shiftDateString(v, days);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) { const nk = MONTH_RE.test(k) ? shiftMonth(k, days) : k; if (!(nk in out)) out[nk] = walk(x); }
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

let appliedShift = 0;
/** 지금까지 `applyDemoShift` 로 옮겨 둔 일수 */
export function appliedDemoShift(): number { return appliedShift; }
/**
 * `DEMO_*` 픽스처를 **제자리에서** 옮긴다(화면이 픽스처를 직접 import 하는 곳이 많아 새 값을 돌려주는 방식으로는 다 닿지 않는다).
 * `registry` 에는 `import * as shared from "@jubutech/shared"` 를 넘긴다 — 이름이 `DEMO_` 로 시작하는 객체·배열만 건드린다.
 * 여러 번 불러도 목표 일수와의 차이만큼만 옮긴다.
 */
export function applyDemoShift(days: number, registry: Record<string, unknown>): number {
  const delta = days - appliedShift;
  if (!delta) return appliedShift;
  const seen = new WeakSet<object>();
  const walk = (v: unknown): void => {
    if (!v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { const x = v[i]; if (typeof x === "string") v[i] = shiftDateString(x, delta); else walk(x); } return; }
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      const x = o[k];
      if (typeof x === "string") o[k] = shiftDateString(x, delta); else walk(x);
      if (MONTH_RE.test(k)) { const nk = shiftMonth(k, delta); if (nk !== k && !(nk in o)) { o[nk] = o[k]; delete o[k]; } }
    }
  };
  for (const [name, v] of Object.entries(registry)) if (name.startsWith("DEMO_") && v && typeof v === "object") walk(v);
  appliedShift = days;
  return appliedShift;
}
