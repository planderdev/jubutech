// 익명 키로 원격 DB 를 읽어 앱 변환 함수 결과가 데모 원본과 같은지 비교 (키는 출력하지 않는다)
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import * as shm from "../packages/shared/src/index";
const sh = ((shm as Record<string, unknown>).default ?? shm) as typeof shm;
const { DEMO_CAMPAIGNS, DEMO_NOTICES, rowToCampaign, toKst, resolveRules, rebaseDates, daysBetween } = sh;
const env = Object.fromEntries(fs.readFileSync(process.argv[2], "utf8").split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
const sb = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
const [cp, n, st] = await Promise.all([sb.from("campaigns").select("*"), sb.from("notices").select("*"), sb.from("app_settings").select("key,value")]);
if (cp.error || n.error || st.error) { console.error("읽기 실패", cp.error?.message, n.error?.message, st.error?.message); process.exit(1); }
// jsonb 는 키 순서를 바꿔 돌려주므로 키를 정렬해 비교한다
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => p.localeCompare(q))) : x));
const got = new Map(cp.data!.map((r) => { const c = rowToCampaign(r as never); return [c.id, c]; }));
// 개발 DB 의 데모 행은 `npm run db:redate` 로 날짜가 옮겨져 있을 수 있다 → cp1 로 옮겨진 일수를 구해 원본도 같은 만큼 옮겨 비교한다
const g1 = got.get(DEMO_CAMPAIGNS[0].id);
const shift = g1 ? daysBetween(DEMO_CAMPAIGNS[0].recruitmentStartAt.slice(0, 10), g1.recruitmentStartAt.slice(0, 10)) : 0;
let diff = 0;
for (const d of rebaseDates(DEMO_CAMPAIGNS, shift)) { const g = got.get(d.id); const same = g && canon(g) === canon(d); if (!same) { diff++; const keys = g ? Object.keys(d).filter((k) => canon((g as never)[k]) !== canon((d as never)[k])) : ["(행 없음)"]; console.log("다름", d.id, keys.join(",")); } }
const notices = n.data!.map((r) => ({ id: r.id, title: r.title, pinned: r.pinned, createdAt: toKst(r.created_at) }));
const rules = resolveRules(st.data as never);
console.log(`campaigns: DB ${cp.data!.length}건 / 데모 ${DEMO_CAMPAIGNS.length}건 · 데모 기준일 +${shift}일 · 다른 건 ${diff}`);
console.log(`notices: DB ${notices.length}건 / 데모 ${DEMO_NOTICES.length}건 · 제목 일치 ${notices.every((x) => DEMO_NOTICES.some((d) => d.title === x.title))}`);
console.log(`app_settings: ${st.data!.length}행 · 기본값과 다른 규칙 ${JSON.stringify(rules) === JSON.stringify(resolveRules(null)) ? "없음" : "있음"}`);
process.exit(diff ? 1 : 0);
