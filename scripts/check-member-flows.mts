/**
 * 회원 쓰기 규칙 점검 — `npm run check:flows`. 임베디드 Postgres(PGlite)에 0001~0010 + seed.sql 을 적용하고
 * 익명·회원·광고주·관리자 역할로 응모·후기·포인트·커뮤니티·초대·문의가 어디까지 되고 어디서 막히는지 본다. 원격 DB 는 건드리지 않는다.
 * auth.uid() 는 세션 설정값(app.uid)을 읽는 흉내로 바꾼다 (check-profiles-rls.mts 와 같은 방식).
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
const base = new URL("../supabase/", import.meta.url).pathname;
const db = new PGlite();
await db.exec(`create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  create role anon; create role authenticated;
  grant usage on schema public, auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;`);
const files = [...readdirSync(base + "migrations").filter((f) => f.endsWith(".sql")).sort().map((f) => "migrations/" + f), "seed.sql"];
for (const f of files) {
  try { await db.exec(readFileSync(base + f, "utf8").replace(/create extension[^;]*;/g, "")); }
  catch (e: any) { console.log("FAIL", f, e.message); process.exit(1); }
}

let fails = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (!cond) fails++; console.log(cond ? "ok" : "FAIL", name, cond ? "" : detail); };
const rows = async (sql: string) => (await db.query(sql)).rows as any[];
type Role = "anon" | "authenticated";
/** 역할을 바꿔 실행. 실패하면 { error } */
const run = async (role: Role, uid: string | null, sql: string): Promise<{ rows: any[]; error?: string }> => {
  await db.exec(`set app.uid = '${uid ?? ""}'; set role ${role};`);
  try { return { rows: (await db.query(sql)).rows as any[] }; }
  catch (e: any) { return { rows: [], error: String(e.message) }; }
  finally { await db.exec(`reset role; set app.uid = '';`); }
};
const mem = (uid: string, sql: string) => run("authenticated", uid, sql);
/** 거절됐는지: 오류가 났거나 바뀐 행이 없다 */
const refused = (r: { rows: any[]; error?: string }) => !!r.error || r.rows.length === 0;
const one = async (sql: string) => (await rows(sql))[0];

// ───── 준비: 새로 가입한 회원 4명, 관리자·광고주, 모집 중·마감 캠페인 ─────
const signup = async (nick: string) => (await one(`insert into auth.users (email, raw_user_meta_data) values ('${nick}@test.invalid', '{"nickname":"${nick}"}') returning id`)).id as string;
const [A, B, C, D] = [await signup("가"), await signup("나"), await signup("다"), await signup("라")];
const admin = await signup("운영");
await db.exec(`update public.profiles set role = 'admin' where id = '${admin}'`);
const camps = await rows(`select id, advertiser_id, brand, benefit_value from public.campaigns order by created_at, id`);
const open = camps.find((c) => c.benefit_value > 0) ?? camps[0];
const closed = camps.find((c) => c.id !== open.id)!;
const adv = open.advertiser_id as string;
await db.exec(`update public.campaigns set status = 'open', publication_status = 'published', recruitment_start_at = now() - interval '1 day', recruitment_end_at = now() + interval '5 days' where id = '${open.id}';
  update public.campaigns set recruitment_start_at = now() - interval '9 days', recruitment_end_at = now() - interval '1 day' where id = '${closed.id}';
  update public.profiles set role = 'advertiser' where id = '${adv}' and role <> 'admin';`);
const advIsAdmin = (await one(`select role from public.profiles where id = '${adv}'`)).role === "admin";

// ───── 1) 가입·포인트 ─────
const pa = await one(`select points, badges from public.profiles where id = '${A}'`);
ok("가입: 잔액 1,000", pa.points === 1000, String(pa.points));
ok("가입: 원장 1건(가입 리워드)", (await rows(`select 1 from public.point_logs where profile_id = '${A}' and kind = 'event' and amount = 1000`)).length === 1);
ok("회원: 포인트 원장 직접 넣기 불가", refused(await mem(A, `insert into public.point_logs (profile_id, amount, reason) values ('${A}', 999999, '조작') returning id`)));
ok("회원: 잔액 그대로", (await one(`select points from public.profiles where id = '${A}'`)).points === 1000);
ok("회원: 남의 원장 안 보임", (await mem(A, `select 1 from public.point_logs where profile_id = '${B}'`)).rows.length === 0);

// ───── 2) 응모 ─────
const ins = (uid: string, camp: string, extra = "") => mem(uid, `insert into public.applications (campaign_id, profile_id, channel, answers${extra ? ", status, selected_at" : ""}) values ('${camp}', '${uid}', 'blog', '{"nickname":"n","contact":"c","channelUrl":"","reason":"r","extra":[]}'${extra}) returning id, status, selected_at`);
const a1 = await ins(A, open.id, ", 'selected', now()");
ok("응모: '선정'으로 넣어도 '신청 완료'로 들어간다", a1.rows[0]?.status === "pending" && a1.rows[0]?.selected_at === null, a1.error ?? JSON.stringify(a1.rows));
const appA = a1.rows[0]?.id as string;
ok("응모: 마감된 캠페인 거절", /응모할 수 없는/.test((await ins(B, closed.id)).error ?? ""));
ok("응모: 남의 이름으로 불가", refused(await mem(A, `insert into public.applications (campaign_id, profile_id, channel) values ('${open.id}', '${B}', 'blog') returning id`)));
ok("응모: 같은 캠페인 두 번 불가", !!(await ins(A, open.id)).error);
await db.exec(`update public.profiles set account_status = 'suspended' where id = '${D}'`);
ok("응모: 정지 회원 거절", /이용이 제한/.test((await ins(D, open.id)).error ?? ""));
await db.exec(`update public.profiles set account_status = 'active' where id = '${D}'`);
await db.exec(`insert into public.trust_events (profile_id, kind, delta) values ('${C}', 'review_overdue', -20)`);
ok("응모: 후기 기한 초과 뒤 제한", /까지 응모할 수 없어요/.test((await ins(C, open.id)).error ?? ""));
ok("회원: 내 응모 제한일을 함수로 안다", (await mem(C, `select public.my_apply_block_until() as t`)).rows[0]?.t != null && (await mem(A, `select public.my_apply_block_until() as t`)).rows[0]?.t == null);
ok("회원: 스스로 선정 불가", /직접 바꿀 수 없어요/.test((await mem(A, `update public.applications set status = 'selected' where id = '${appA}' returning id`)).error ?? ""));
ok("회원: 선정 전 배송지 불가", /선정된 뒤/.test((await mem(A, `update public.applications set shipping = '{"recipient":"a","address":"b"}' where id = '${appA}' returning id`)).error ?? ""));
ok("회원: 응모 취소 가능", (await mem(A, `update public.applications set status = 'cancelled' where id = '${appA}' returning id`)).rows.length === 1);
ok("회원: 취소한 응모 다시 넣기 가능", (await mem(A, `update public.applications set status = 'pending', answers = '{"nickname":"n2","contact":"c","channelUrl":"","reason":"again","extra":[]}' where id = '${appA}' returning status`)).rows[0]?.status === "pending");
ok("회원: 답변만 몰래 바꾸기 불가", /직접 바꿀 수 없어요/.test((await mem(A, `update public.applications set answers = '{}' where id = '${appA}' returning id`)).error ?? ""));
const appB = (await ins(B, open.id)).rows[0]?.id as string;
ok("회원: 남의 응모 안 보임·못 고침", (await mem(B, `select 1 from public.applications where id = '${appA}'`)).rows.length === 0 && refused(await mem(B, `update public.applications set status = 'cancelled' where id = '${appA}' returning id`)));

// 선정 (광고주 또는 관리자)
const selector = advIsAdmin ? admin : adv;
const sel = await mem(selector, `update public.applications set status = 'selected' where id = '${appA}' returning selected_at`);
ok("선정: 캠페인 주인이 선정, 선정 시각 찍힘", sel.rows[0]?.selected_at != null, sel.error);
if (!advIsAdmin) ok("광고주: 응모 답변은 못 고침", /직접 바꿀 수 없어요/.test((await mem(adv, `update public.applications set answers = '{}' where id = '${appB}' returning id`)).error ?? ""));
ok("선정: 회원에게 알림 1건", (await rows(`select 1 from public.notifications where profile_id = '${A}' and href = '/application/${appA}' and title like '%선정되었어요'`)).length === 1);
ok("회원: 선정 뒤 배송지 입력 가능", (await mem(A, `update public.applications set shipping = '{"recipient":"가","address":"성남시"}' where id = '${appA}' returning id`)).rows.length === 1);
ok("회원: 선정 뒤 취소 불가", !!(await mem(A, `update public.applications set status = 'cancelled' where id = '${appA}' returning id`)).error);
ok("회원: 알림 직접 만들기 불가", refused(await mem(A, `insert into public.notifications (profile_id, title) values ('${A}', '가짜') returning id`)));
ok("회원: 알림 읽음 표시 가능", (await mem(A, `update public.notifications set read = true where profile_id = '${A}' returning id`)).rows.length === 1);

// ───── 3) 후기 ─────
ok("후기: 선정 안 된 응모는 거절", /제출 대상이 아니에요/.test((await mem(B, `insert into public.reviews (application_id, content) values ('${appB}', '후기') returning id`)).error ?? ""));
const rv = await mem(A, `insert into public.reviews (application_id, content, photo_count, status, rating, reviewed_at) values ('${appA}', '잘 썼어요', 3, 'pending', 5, now()) returning id, status, rating, reviewed_at`);
ok("후기: 제출, 별점·검수 시각은 비워짐", rv.rows[0]?.status === "pending" && rv.rows[0]?.rating === null && rv.rows[0]?.reviewed_at === null, rv.error);
const reviewA = rv.rows[0]?.id as string;
const self = await mem(A, `update public.reviews set status = 'approved', rating = 5, feedback = '통과' where id = '${reviewA}' returning status`);
ok("후기: 스스로 승인 불가", refused(self) || self.rows[0]?.status === "pending");
ok("후기: DB 값은 검토 대기 그대로", (await one(`select status, rating from public.reviews where id = '${reviewA}'`)).status === "pending");
ok("후기: 회원은 결과 확정 함수 못 씀", /권한이 없어요/.test((await mem(A, `select public.decide_review('${reviewA}', 'approved')`)).error ?? ""));
ok("후기: 익명은 결과 확정 함수 실행 불가", !!(await run("anon", null, `select public.decide_review('${reviewA}', 'approved')`)).error);
if (!advIsAdmin) ok("광고주: 후기 행 직접 수정 불가", refused(await mem(adv, `update public.reviews set status = 'approved' where id = '${reviewA}' returning id`)));
const rev = await mem(admin, `select public.decide_review('${reviewA}', 'revision', '사진을 더 넣어 주세요')`);
ok("검수: 보완 요청", !rev.error && (await one(`select status, feedback from public.reviews where id = '${reviewA}'`)).status === "revision", rev.error);
ok("검수: 보완 요청 알림", (await rows(`select 1 from public.notifications where profile_id = '${A}' and title = '후기를 조금 보완해 주세요' and body = '사진을 더 넣어 주세요'`)).length === 1);
ok("후기: 보완 뒤 다시 제출 → 검토 대기, 피드백 비움", (await mem(A, `update public.reviews set content = '사진 추가', photo_count = 5 where id = '${reviewA}' returning status, feedback`)).rows[0]?.status === "pending");
const before = (await one(`select points from public.profiles where id = '${A}'`)).points as number;
const appr = await mem(selector, `select public.decide_review('${reviewA}', 'approved', null, 5)`);
ok("검수: 승인", !appr.error, appr.error);
const logs = await rows(`select kind, amount from public.point_logs where profile_id = '${A}' order by created_at`);
ok("승인: 후기 리워드 1,000 적립", logs.filter((l) => l.kind === "review" && l.amount === 1000).length === 1, JSON.stringify(logs));
ok("승인: 받은 제품 가치 기록", open.benefit_value > 0 ? logs.filter((l) => l.kind === "product_value" && l.amount === open.benefit_value).length === 1 : true);
ok("승인: 잔액은 리워드만큼만 늘어남(제품 가치 제외)", (await one(`select points from public.profiles where id = '${A}'`)).points === before + 1000);
const te = await rows(`select kind, delta from public.trust_events where profile_id = '${A}'`);
ok("승인: 생활력 승인 +10·별점 +6", te.some((e) => e.kind === "review_approved" && e.delta === 10) && te.some((e) => e.kind === "review_rated" && e.delta === 6), JSON.stringify(te));
ok("승인: 점수 표 16", ((await one(`select score from public.profile_trust where profile_id = '${A}'`))?.score ?? 0) === 16);
ok("승인: 지갑 알림", (await rows(`select 1 from public.notifications where profile_id = '${A}' and href = '/wallet' and body like '%1,000원%'`)).length === 1);
ok("검수: 확정 뒤 다시 확정 불가", /이미 결과가 확정/.test((await mem(admin, `select public.decide_review('${reviewA}', 'rejected')`)).error ?? ""));
ok("후기: 승인 뒤 회원 수정 불가", refused(await mem(A, `update public.reviews set content = '바꿈' where id = '${reviewA}' returning id`)));
ok("승인: 두 번 쌓이지 않음", (await rows(`select 1 from public.point_logs where profile_id = '${A}' and kind = 'review'`)).length === 1);

// 광고주 평가
ok("평가: 후기 승인된 응모만", (await mem(A, `insert into public.brand_ratings (application_id, campaign_id, profile_id, stars, shipped_on_time, matched_guide) values ('${appA}', '${open.id}', '${A}', 5, 'yes', 'yes') returning id`)).rows.length === 1);
ok("평가: 승인 전 응모는 거절", refused(await mem(B, `insert into public.brand_ratings (application_id, campaign_id, profile_id, stars, shipped_on_time, matched_guide) values ('${appB}', '${open.id}', '${B}', 1, 'no', 'no') returning id`)));

// ───── 4) 커뮤니티 ─────
const post = (uid: string, title: string, body: string, topic = "자유", extra = "") => mem(uid, `insert into public.posts (board, topic, author_id, title, body${extra ? ", status, views, sponsored" : ""}) values ('free', '${topic}', '${uid}', '${title}', '${body}'${extra}) returning id, status, views, sponsored, moderation_note`);
const p1 = await post(A, "장보기 팁", "마트 마감 세일을 노려요", "자유", ", 'published', 9999, true");
ok("글: 공개, 조회수·협찬 표시는 서버 값", p1.rows[0]?.status === "published" && p1.rows[0]?.views === 0 && p1.rows[0]?.sponsored === false, p1.error ?? JSON.stringify(p1.rows));
const p2 = await post(A, "안내", "토토 사이트 추천합니다", "자유", ", 'published', 0, false");
ok("글: 금칙어(띄어 써도) → 가려짐", p2.rows[0]?.status === "hidden" && /금칙어/.test(p2.rows[0]?.moderation_note ?? ""), JSON.stringify(p2.rows));
ok("글: 검토 금칙어 → 검토 대기", (await post(A, "문의", "리딩방 들어가도 되나요")).rows[0]?.status === "review");
ok("글: 홍보 링크 → 검토 대기", (await post(A, "모집", "체험단 모집합니다 https://open.kakao.com/o/abc")).rows[0]?.status === "review");
ok("글: 일반 링크는 공개", (await post(A, "참고", "정부24 https://www.gov.kr 에서 봤어요")).rows[0]?.status === "published");
ok("글: 주식 주제의 종목 권유 → 검토 대기", (await post(A, "오늘", "이 종목 꼭 사세요", "주식·재테크")).rows[0]?.status === "review");
ok("글: 같은 말도 다른 주제면 공개", (await post(A, "오늘", "이 과자 꼭 사세요", "자유")).rows[0]?.status === "published");
ok("글: 남의 이름으로 불가", refused(await mem(B, `insert into public.posts (board, topic, author_id, title, body) values ('free', '자유', '${A}', 't', 'b') returning id`)));
ok("글: 빈 제목 거절", /제목과 내용/.test((await post(A, " ", "내용")).error ?? ""));
const hiddenId = p2.rows[0]?.id as string, pubId = p1.rows[0]?.id as string;
ok("글: 작성자는 가려진 자기 글을 본다", (await mem(A, `select 1 from public.posts where id = '${hiddenId}'`)).rows.length === 1);
ok("글: 남은 가려진 글을 못 본다", (await mem(B, `select 1 from public.posts where id = '${hiddenId}'`)).rows.length === 0 && (await run("anon", null, `select 1 from public.posts where id = '${hiddenId}'`)).rows.length === 0);
ok("글: 작성자가 상태만 '공개'로 못 바꿈", (await mem(A, `update public.posts set status = 'published' where id = '${hiddenId}' returning status`)).rows[0]?.status === "hidden");
ok("글: 내용을 고치면 다시 판단 → 공개", (await mem(A, `update public.posts set body = '죄송합니다, 지웠어요' where id = '${hiddenId}' returning status, moderation_note`)).rows[0]?.status === "published");
ok("글: 조회수·작성자 못 바꿈", (await mem(A, `update public.posts set views = 5000, author_id = '${B}' where id = '${pubId}' returning views, author_id`)).rows[0]?.views === 0);
ok("글: 남의 글 못 고침", refused(await mem(B, `update public.posts set title = '바꿈' where id = '${pubId}' returning id`)));

const cm = await mem(B, `insert into public.comments (post_id, author_id, body) values ('${pubId}', '${B}', '좋은 정보 감사해요') returning id`);
ok("댓글: 공개 글에 남김", cm.rows.length === 1, cm.error);
ok("댓글: 금칙어 거절", /운영 정책/.test((await mem(B, `insert into public.comments (post_id, author_id, body) values ('${pubId}', '${B}', '원금 보장 상품 있어요') returning id`)).error ?? ""));
const hid2 = (await post(A, "안내2", "도박사이트 주소")).rows[0]?.id as string;
ok("댓글: 가려진 글에는 불가", /남길 수 없는 글/.test((await mem(B, `insert into public.comments (post_id, author_id, body) values ('${hid2}', '${B}', '안녕') returning id`)).error ?? ""));
const cmId = cm.rows[0]?.id as string;
const trustB = async () => (await rows(`select 1 from public.trust_events where profile_id = '${B}' and kind = 'comment_liked'`)).length;
await mem(B, `insert into public.comment_likes (comment_id, profile_id) values ('${cmId}', '${B}')`);
ok("도움돼요: 자기 댓글은 생활력 없음", (await trustB()) === 0);
await mem(A, `insert into public.comment_likes (comment_id, profile_id) values ('${cmId}', '${A}')`);
await mem(A, `delete from public.comment_likes where comment_id = '${cmId}' and profile_id = '${A}'`);
await mem(A, `insert into public.comment_likes (comment_id, profile_id) values ('${cmId}', '${A}')`);
ok("도움돼요: 남이 누르면 한 번만 +1", (await trustB()) === 1);
await mem(C, `select public.award_comment_like('${cmId}')`);
ok("도움돼요: 누르지 않고 함수만 불러도 안 쌓임", (await trustB()) === 1);
ok("도움돼요: 남의 이름으로 불가", refused(await mem(A, `insert into public.comment_likes (comment_id, profile_id) values ('${cmId}', '${C}') returning comment_id`)));

// 신고 누적
const rep = (uid: string) => mem(uid, `insert into public.reports (reporter_id, target_type, target_id, reason) values ('${uid}', 'post', '${pubId}', '광고 같아요') returning id`);
ok("신고: 접수", (await rep(B)).rows.length === 1);
ok("신고: 같은 글 두 번 불가", !!(await rep(B)).error);
ok("신고: 내 신고만 보임", (await mem(B, `select 1 from public.reports`)).rows.length === 1 && (await mem(C, `select 1 from public.reports`)).rows.length === 0);
await rep(C);
ok("신고: 2명까지는 공개 유지", (await one(`select status from public.posts where id = '${pubId}'`)).status === "published");
await rep(D);
const hiddenPost = await one(`select status, moderation_note from public.posts where id = '${pubId}'`);
ok("신고: 3명째에 자동 숨김", hiddenPost.status === "hidden" && hiddenPost.moderation_note === "신고 3명 누적", JSON.stringify(hiddenPost));
ok("신고: 작성자 생활력 -10 한 번", (await rows(`select delta from public.trust_events where profile_id = '${A}' and kind = 'post_hidden'`)).map((r) => r.delta).join() === "-10");
ok("신고: 가려진 글은 고쳐도 그대로", (await mem(A, `update public.posts set body = '고쳤어요' where id = '${pubId}' returning status`)).rows[0]?.status === "hidden");
ok("글: 작성자가 지우기", (await mem(A, `update public.posts set status = 'deleted' where id = '${hiddenId}' returning status`)).rows[0]?.status === "deleted");
ok("글: 지운 글은 못 고침", /지운 글/.test((await mem(A, `update public.posts set status = 'published' where id = '${hiddenId}' returning status`)).error ?? ""));

// ───── 5) 초대 코드 · 문의 · 정보 글 ─────
ok("초대: 내 코드 만들기", (await mem(A, `insert into public.invite_codes (code, owner_id) values ('JUBU-ABC234', '${A}') returning code`)).rows.length === 1);
ok("초대: 형식이 틀리면 거절", !!(await mem(B, `insert into public.invite_codes (code, owner_id) values ('free-points', '${B}') returning code`)).error);
ok("초대: 내 코드는 못 씀", /내 초대 코드/.test((await mem(A, `insert into public.invite_uses (code, profile_id) values ('JUBU-ABC234', '${A}') returning code`)).error ?? ""));
ok("초대: 없는 코드 거절", !!(await mem(B, `insert into public.invite_uses (code, profile_id) values ('JUBU-ZZZZ99', '${B}') returning code`)).error);
ok("초대: 친구 코드 사용", (await mem(B, `insert into public.invite_uses (code, profile_id) values ('JUBU-ABC234', '${B}') returning code`)).rows.length === 1);
ok("초대: 한 사람은 한 번만", !!(await mem(B, `insert into public.invite_uses (code, profile_id) values ('JUBU-ABC234', '${B}') returning code`)).error);
ok("초대: 보너스가 '우선권'이면 생활력 없음", (await rows(`select 1 from public.trust_events where kind = 'invite_bonus'`)).length === 0);
await db.exec(`update public.app_settings set value = '"trust"' where key = 'invite.bonus'`);
await mem(C, `insert into public.invite_uses (code, profile_id) values ('JUBU-ABC234', '${C}')`);
ok("초대: 보너스가 '생활력'이면 양쪽 +5", (await rows(`select profile_id from public.trust_events where kind = 'invite_bonus' and delta = 5`)).map((r) => r.profile_id).sort().join() === [A, C].sort().join());

const q = await mem(A, `insert into public.inquiries (profile_id, category, body) values ('${A}', 'reward', '리워드는 언제 들어오나요') returning id`);
ok("문의: 남기기·읽기", q.rows.length === 1 && (await mem(A, `select 1 from public.inquiries`)).rows.length === 1);
ok("문의: 답변 칸은 회원이 못 고침", refused(await mem(A, `update public.inquiries set answer = '자답', status = 'answered' where id = '${q.rows[0]?.id}' returning id`)));
ok("문의: 답변된 상태로 넣기 불가", refused(await mem(A, `insert into public.inquiries (profile_id, category, body, status, answer) values ('${A}', 'etc', 'x', 'answered', 'y') returning id`)));
ok("문의: 남의 문의 안 보임", (await mem(B, `select 1 from public.inquiries`)).rows.length === 0);
ok("문의: 관리자는 답변", (await mem(admin, `update public.inquiries set answer = '승인 다음 날 들어와요', status = 'answered' where id = '${q.rows[0]?.id}' returning id`)).rows.length === 1);

const art = (await one(`select id from public.info_articles limit 1`)).id as string;
await db.exec(`update public.info_articles set status = 'hidden' where id = '${art}'`);
ok("정보 글: 숨긴 글은 익명·회원에게 안 보임", (await run("anon", null, `select 1 from public.info_articles where id = '${art}'`)).rows.length === 0 && (await mem(A, `select 1 from public.info_articles where id = '${art}'`)).rows.length === 0);
ok("정보 글: 관리자는 숨긴 글도 봄", (await mem(admin, `select 1 from public.info_articles where id = '${art}'`)).rows.length === 1);
ok("정보 글: 저장하기", (await mem(A, `insert into public.info_saves (profile_id, article_id) select '${A}', id from public.info_articles where status = 'published' limit 1 returning article_id`)).rows.length === 1);

// 매매일지: 나만
const j = await mem(A, `insert into public.journal_entries (profile_id, trade_date, side, stock_name, unit_price, quantity) values ('${A}', current_date, 'buy', '삼성전자', 70000, 3) returning id`);
ok("일지: 쓰기", j.rows.length === 1, j.error);
ok("일지: 남에게 안 보임", (await mem(B, `select 1 from public.journal_entries`)).rows.length === 0 && (await run("anon", null, `select 1 from public.journal_entries`)).rows.length === 0);

// 계정 삭제
ok("탈퇴: 본인 계정 삭제", !(await mem(D, `select public.delete_my_account()`)).error && (await rows(`select 1 from public.profiles where id = '${D}'`)).length === 0);

console.log(`fails: ${fails}`);
process.exit(fails ? 1 : 0);
