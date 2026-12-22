/**
 * 프로필 공개 범위 점검 — `npm run check:rls`. 임베디드 Postgres(PGlite)에 0001~0006 + seed.sql 을 적용하고
 * 익명·로그인 회원 역할로 바꿔 가며 profiles 가 어디까지 읽히는지 본다. 원격 DB 는 건드리지 않는다.
 * auth.uid() 는 세션 설정값(app.uid)을 읽는 흉내로 바꾼다.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const base = new URL("../supabase/", import.meta.url).pathname;
const db = new PGlite();
await db.exec(`create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create role anon; create role authenticated;`);
for (const f of ["0001_init", "0002_stage1", "0003_stage2", "0004_app_model", "0005_security", "0006_profiles_public_scope"].map((n) => `migrations/${n}.sql`).concat("seed.sql")) {
  try { await db.exec(readFileSync(base + f, "utf8").replace(/create extension[^;]*;/g, "")); }
  catch (e: any) { console.log("FAIL", f, e.message); process.exit(1); }
}
// Supabase 기본 권한 흉내: 두 역할에 public 스키마 전체 권한을 준다(실제 차단은 RLS 가 한다)
await db.exec(`grant usage on schema public, auth to anon, authenticated; grant all on all tables in schema public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;`);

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

// 관리자
await db.exec(`update public.profiles set role = 'admin' where id = '${other}'`);
ok("관리자: 전체 읽기", (await as("authenticated", other, () => rows(`select id from public.profiles`))).length === 7);

console.log(`fails: ${fails}`);
process.exit(fails ? 1 : 0);
