/**
 * 프로필 공개 범위 점검 — `npm run check:rls`. 임베디드 Postgres(PGlite)에 0001~0009 + seed.sql 을 적용하고
 * 익명·로그인 회원·관리자 역할로 바꿔 가며 profiles·profile_trust·profile_channels 가 어디까지 읽히고 어디까지 고쳐지는지 본다. 원격 DB 는 건드리지 않는다.
 * auth.uid() 는 세션 설정값(app.uid)을 읽는 흉내로 바꾼다.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const base = new URL("../supabase/", import.meta.url).pathname;
const db = new PGlite();
await db.exec(`create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create role anon; create role authenticated;
  -- Supabase 기본 권한 흉내: 새 표는 두 역할에 전체 권한이 붙는다(실제 차단은 RLS·마이그레이션의 revoke 가 한다)
  grant usage on schema public, auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;`);
for (const f of ["0001_init", "0002_stage1", "0003_stage2", "0004_app_model", "0005_security", "0006_profiles_public_scope", "0007_profiles_self_update_guard", "0008_profile_trust", "0009_profile_channels_scope", "0010_member_flows"].map((n) => `migrations/${n}.sql`).concat("seed.sql")) {
  try { await db.exec(readFileSync(base + f, "utf8").replace(/create extension[^;]*;/g, "")); }
  catch (e: any) { console.log("FAIL", f, e.message); process.exit(1); }
}
let fails = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (!cond) fails++; console.log(cond ? "ok" : "FAIL", name, detail); };
const as = async <T,>(role: "anon" | "authenticated", uid: string | null, fn: () => Promise<T>): Promise<T> => {
  await db.exec(`set app.uid = '${uid ?? ""}'; set role ${role};`);
  try { return await fn(); } finally { await db.exec(`reset role; set app.uid = '';`); }
};
const rows = async (sql: string) => (await db.query(sql)).rows as any[];

const all = await rows(`select id from public.profiles order by created_at`);
const [me, other] = [all[0].id as string, all[1].id as string];
ok("시드 회원 수", all.length === 7, String(all.length));

// 익명
ok("익명: profiles 0행", (await as("anon", null, () => rows(`select * from public.profiles`))).length === 0);
const pub = await as("anon", null, () => rows(`select * from public.public_profiles(array['${me}','${other}']::uuid[])`));
ok("익명: public_profiles 2행", pub.length === 2);
ok("익명: public_profiles 열 5개만", JSON.stringify(Object.keys(pub[0] ?? {}).sort()) === JSON.stringify(["badges", "id", "level", "nickname", "region"]), Object.keys(pub[0] ?? {}).join(","));
ok("익명: id 없이 전체 조회 불가", (await as("anon", null, () => rows(`select * from public.public_profiles('{}'::uuid[])`))).length === 0);
const filler = (n: number) => Array.from({ length: n }, () => `gen_random_uuid()`).join(",");
ok("익명: 200번째 id 까지 조회", (await as("anon", null, () => rows(`select * from public.public_profiles(array[${filler(199)},'${me}']::uuid[])`))).length === 1);
ok("익명: 201번째 id 부터 무시", (await as("anon", null, () => rows(`select * from public.public_profiles(array[${filler(200)},'${me}']::uuid[])`))).length === 0);

// 로그인 회원
const mine = await as("authenticated", me, () => rows(`select id, name, points from public.profiles`));
ok("회원: 본인 1행만", mine.length === 1 && mine[0].id === me);
ok("회원: 남의 행 0행", (await as("authenticated", me, () => rows(`select * from public.profiles where id = '${other}'`))).length === 0);
ok("회원: 남의 공개 정보는 함수로", (await as("authenticated", me, () => rows(`select nickname from public.public_profiles(array['${other}']::uuid[])`))).length === 1);
const upd = await as("authenticated", me, () => rows(`update public.profiles set intro = '점검' where id = '${me}' returning id`));
ok("회원: 본인 소개 수정 가능", upd.length === 1);
const updOther = await as("authenticated", me, () => rows(`update public.profiles set intro = '점검' where id = '${other}' returning id`));
ok("회원: 남의 행 수정 불가", updOther.length === 0);

// 회원: 본인이 고칠 수 있는 항목 (0007)
const denied = async (sql: string) => { try { await as("authenticated", me, () => rows(sql)); return false; } catch (e: any) { return /직접 바꿀 수 있는 항목/.test(e.message); } };
const before = (await rows(`select points, level, badges, account_status, name, masked_contact, role from public.profiles where id = '${me}'`))[0];
ok("회원: 닉네임·지역·태그·소개·브랜드 수정 가능", (await as("authenticated", me, () => rows(`update public.profiles set nickname = '새닉', region = '성남시', tags = array['살림'], intro = '안녕하세요', brand = null where id = '${me}' returning id`))).length === 1);
for (const [label, set] of [["포인트", "points = points + 100000"], ["레벨", "level = 99"], ["배지", "badges = array['운영자 인증']"], ["계정 상태", "account_status = 'suspended'"], ["실명", "name = '다른이름'"], ["가린 연락처", "masked_contact = '010-****-9999'"], ["가입일", "created_at = now()"]] as const)
  ok(`회원: ${label} 직접 수정 거절`, await denied(`update public.profiles set ${set} where id = '${me}'`));
ok("회원: 허용 항목과 섞어 보내도 거절", await denied(`update public.profiles set intro = '섞기', points = 1 where id = '${me}'`));
const after = (await rows(`select points, level, badges, account_status, name, masked_contact, role from public.profiles where id = '${me}'`))[0];
ok("회원: 거절 뒤 값 그대로", JSON.stringify(before) === JSON.stringify(after));
ok("회원: 값이 같으면(변화 없음) 통과", (await as("authenticated", me, () => rows(`update public.profiles set points = points, intro = '그대로' where id = '${me}' returning id`))).length === 1);

// 서버 쪽 경로는 막지 않는다: SECURITY DEFINER 함수(포인트 적립 흉내), 생활력 트리거
await db.exec(`create function public._test_award(uid uuid) returns void language sql security definer set search_path = public as $$ update public.profiles set points = points + 10 where id = uid $$; grant execute on function public._test_award(uuid) to authenticated;`);
await as("authenticated", me, () => rows(`select public._test_award('${me}')`));
ok("서버: SECURITY DEFINER 함수의 포인트 적립 통과", (await rows(`select points from public.profiles where id = '${me}'`))[0].points === before.points + 10);

// 생활력 점수 (0008): 본인에게도 안 보인다. 운영 규칙을 켜면 본인 것만 보인다.
const score = async () => (await rows(`select score from public.profile_trust where profile_id = '${me}'`))[0]?.score ?? 0;
const s0 = await score();
await db.exec(`insert into public.trust_events (profile_id, kind, delta) select '${me}', kind, 3 from public.trust_events limit 1`);
ok("서버: 생활력 트리거가 점수 표에 반영", (await score()) === s0 + 3, `${s0} → ${await score()}`);
ok("profiles 에 trust_score 열 없음", (await rows(`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'trust_score'`)).length === 0);
const refused = async (role: "anon" | "authenticated", uid: string | null, sql: string) => { try { return (await as(role, uid, () => rows(sql))).length === 0; } catch { return true; } };
ok("익명: 점수 표 읽기 불가", await refused("anon", null, `select * from public.profile_trust`));
ok("회원: 규칙이 꺼져 있으면 자기 점수도 0행", (await as("authenticated", me, () => rows(`select * from public.profile_trust`))).length === 0);
ok("회원: 자기 점수 직접 수정 불가", await refused("authenticated", me, `update public.profile_trust set score = 999 where profile_id = '${me}' returning profile_id`));
ok("회원: 자기 점수 직접 넣기 불가", await refused("authenticated", me, `insert into public.profile_trust (profile_id, score) values ('${other}', 999) returning profile_id`));
ok("회원: 수정 시도 뒤 점수 그대로", (await score()) === s0 + 3);
await db.exec(`update public.app_settings set value = 'true' where key = 'trust.visibleToUsers'`);
const vis = await as("authenticated", me, () => rows(`select profile_id, score from public.profile_trust`));
ok("회원: 규칙을 켜면 자기 점수만 보임", vis.length === 1 && vis[0].profile_id === me && vis[0].score === s0 + 3);
ok("회원: 규칙을 켜도 수정은 불가", await refused("authenticated", me, `update public.profile_trust set score = 999 where profile_id = '${me}' returning profile_id`));
await db.exec(`update public.app_settings set value = 'false' where key = 'trust.visibleToUsers'`);

// SNS 채널 (0009): 본인, 그 회원이 응모한 캠페인의 광고주, 관리자만 읽는다
// 운영 계정(관리자)이 올린 캠페인도 있으므로 광고주 역할인 계정만 고른다 — 관리자는 원래 전부 본다
const pairs = await rows(`select distinct c.advertiser_id as adv, a.profile_id as app from public.applications a join public.campaigns c on c.id = a.campaign_id join public.profiles o on o.id = c.advertiser_id where a.status <> 'cancelled' and o.role = 'advertiser'`);
const members = (await rows(`select id from public.profiles where role = 'member'`)).map((r) => r.id as string);
const pick = pairs.map((p) => ({ adv: p.adv as string, app: p.app as string, stranger: members.find((m) => !pairs.some((q) => q.adv === p.adv && q.app === m)) })).find((p) => p.stranger && p.adv !== p.app)!;
ok("시드: 광고주·응모자·응모 안 한 회원 조합 있음", !!pick);
const { adv, app: applicant, stranger } = pick as { adv: string; app: string; stranger: string };
await db.exec(`insert into public.profile_channels (profile_id, type, url, followers) values ('${applicant}', 'instagram', 'https://example.com/a', 1200), ('${stranger}', 'blog', 'https://example.com/s', 300)`);
ok("익명: 채널 0행", (await as("anon", null, () => rows(`select * from public.profile_channels`))).length === 0);
const own = await as("authenticated", applicant, () => rows(`select profile_id from public.profile_channels`));
ok("회원: 자기 채널만", own.length === 1 && own[0].profile_id === applicant);
ok("회원: 남의 채널 0행", (await as("authenticated", stranger, () => rows(`select * from public.profile_channels where profile_id = '${applicant}'`))).length === 0);
ok("회원: 자기 채널 추가 가능", (await as("authenticated", stranger, () => rows(`insert into public.profile_channels (profile_id, type, url) values ('${stranger}', 'youtube', 'https://example.com/y') returning id`))).length === 1);
ok("회원: 남의 이름으로 채널 추가 불가", await refused("authenticated", stranger, `insert into public.profile_channels (profile_id, type, url) values ('${applicant}', 'youtube', 'https://example.com/x') returning id`));
const seen = await as("authenticated", adv, () => rows(`select profile_id from public.profile_channels`));
ok("광고주: 자기 캠페인 응모자의 채널은 보임", seen.some((r) => r.profile_id === applicant));
ok("광고주: 응모하지 않은 회원의 채널은 안 보임", !seen.some((r) => r.profile_id === stranger));
ok("광고주: 응모자 채널 수정 불가", await refused("authenticated", adv, `update public.profile_channels set followers = 999999 where profile_id = '${applicant}' returning id`));
await db.exec(`update public.applications a set status = 'cancelled' from public.campaigns c where c.id = a.campaign_id and c.advertiser_id = '${adv}' and a.profile_id = '${applicant}'`);
ok("광고주: 응모를 취소하면 다시 안 보임", (await as("authenticated", adv, () => rows(`select * from public.profile_channels where profile_id = '${applicant}'`))).length === 0);

// 관리자
await db.exec(`update public.profiles set role = 'admin' where id = '${other}'`);
ok("관리자: 전체 읽기", (await as("authenticated", other, () => rows(`select id from public.profiles`))).length === 7);
ok("관리자: 모든 회원 점수 읽기(규칙이 꺼져 있어도)", (await as("authenticated", other, () => rows(`select profile_id from public.profile_trust`))).length === (await rows(`select 1 from public.profile_trust`)).length && (await rows(`select 1 from public.profile_trust`)).length >= 1);
ok("관리자: 모든 채널 읽기", (await as("authenticated", other, () => rows(`select id from public.profile_channels`))).length === (await rows(`select 1 from public.profile_channels`)).length);
ok("관리자: 다른 회원 정지·포인트 조정 가능", (await as("authenticated", other, () => rows(`update public.profiles set account_status = 'suspended', points = points + 1 where id = '${me}' returning id`))).length === 1);

console.log(`fails: ${fails}`);
process.exit(fails ? 1 : 0);
