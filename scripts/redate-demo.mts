// 개발 DB 의 데모 행 날짜를 "오늘 기준 스냅샷"으로 옮기는 SQL 을 출력한다 (실행은 하지 않는다 — MCP execute_sql 이나 SQL 편집기에 붙여 넣는다).
//   npm run db:redate                 → 오늘(KST) 기준
//   npm run db:redate -- 2027-01-05   → 그 날짜 기준
// 지금 DB 에 들어 있는 데모 체험단(cp1)의 모집 시작일을 익명 키로 읽어, 이미 옮겨진 일수와 목표 일수의 차이만큼만 옮긴다.
// 대상은 데모 UUID(00000000-0000-4000-8000-…) 행뿐이다: campaigns · info_articles · notices.
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import * as shm from "../packages/shared/src/index";
const sh = ((shm as Record<string, unknown>).default ?? shm) as typeof shm;
const { DEMO_CAMPAIGNS, DEMO_NOW, demoUuid, toKst, daysBetween, kstIso } = sh;

const args = process.argv.slice(2);
const envPath = args.find((a) => a.includes(".env")) ?? "apps/mobile/.env.local";
const target = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? kstIso(new Date()).slice(0, 10);
const env = Object.fromEntries(fs.readFileSync(envPath, "utf8").split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
const sb = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
const cp1 = DEMO_CAMPAIGNS[0];
const { data, error } = await sb.from("campaigns").select("recruitment_start_at").eq("id", demoUuid(cp1.id)).maybeSingle();
if (error || !data) { console.error("데모 체험단(cp1)을 읽지 못했어요:", error?.message ?? "행 없음 — seed.sql 의 campaigns 블록을 먼저 넣으세요"); process.exit(1); }
const current = daysBetween(cp1.recruitmentStartAt.slice(0, 10), toKst(data.recruitment_start_at as string).slice(0, 10));
const wanted = daysBetween(DEMO_NOW.slice(0, 10), target);
const d = wanted - current;
console.error(`지금 DB: 데모 기준일 +${current}일 · 목표(${target}): +${wanted}일 · 옮길 일수: ${d}`);
if (!d) { console.error("이미 맞춰져 있어요. 출력할 SQL 이 없습니다."); process.exit(0); }
const demo = "id::text like '00000000-0000-4000-8000-%'";
const iv = `interval '${d} days'`;
console.log(`-- 데모 행 날짜를 ${d}일 옮긴다 (목표 기준일 ${target}). scripts/redate-demo.mts 가 만든 SQL
update public.campaigns set
  recruit_start = recruit_start + ${d}, recruit_end = recruit_end + ${d}, announce_date = announce_date + ${d}, mission_end = mission_end + ${d},
  recruitment_start_at = recruitment_start_at + ${iv}, recruitment_end_at = recruitment_end_at + ${iv}, announcement_at = announcement_at + ${iv},
  review_due_at = review_due_at + ${iv}, exposure_start_at = exposure_start_at + ${iv}, exposure_end_at = exposure_end_at + ${iv}
where ${demo};
update public.info_articles set source_date = source_date + ${d}, published_at = published_at + ${iv}, apply_end_at = apply_end_at + ${iv} where ${demo};
update public.notices set created_at = created_at + ${iv} where ${demo};`);
