import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_NOTIFY_PREFS, commentToRow, demoUuid, fromDemoUuid, journalToRow, postToRow, rowToApplication, rowToComment, rowToJournal, rowToMember, rowToPoint, rowToPost, rowToReview, rowToTrustEvent, toKst,
  type ApplicationRow, type BrandRating, type CommentRow, type DemoApplication, type DemoCampaign, type DemoComment, type DemoJournal, type DemoMember, type DemoNotification, type DemoPoint, type DemoPost,
  type DemoReport, type Inquiry, type InquiryCategory, type InviteCode, type JournalRow, type ModerationWord, type NotifyPrefs, type PointLogRow, type PostRow, type ProfileRow, type Review, type ReviewRow, type TrustEvent, type TrustEventRow,
} from "@jubutech/shared";
import { supabase } from "@/lib/supabase";

/**
 * 실제 회원 데이터 — Supabase 를 읽고 쓰는 한 곳. 화면은 `lib/live-store.tsx` 를 거쳐서만 쓴다.
 * 행 ↔ 앱 객체 변환은 `packages/shared/src/db-map.ts` (시드 왕복 검증과 같은 함수).
 * 무엇을 읽고 쓸 수 있는지는 DB 의 RLS·트리거가 정한다(0006~0010). 여기서는 본인 것만 요청하지만, 막는 것은 서버다.
 */
// 표마다 생성 타입을 맞추면 변환 함수와 이중으로 관리하게 되므로 여기서는 타입 없는 클라이언트로 쓴다(모양은 db-map 이 보증)
const db = supabase as unknown as SupabaseClient;

/** 새 행 id — 서버에 넣기 전에 화면이 먼저 그 id 로 이동할 수 있게 기기에서 만든다 (UUID v4) */
export function newId(): string {
  const b = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type Result<T = unknown> = ({ ok: true } & T) | { ok: false; message: string };
type PgError = { message: string; code?: string } | null;
/** 서버가 한국어로 돌려준 거절 사유(트리거의 raise)는 그대로, 그 밖의 오류는 일반 문구로 */
function fail(error: PgError, fallback: string): { ok: false; message: string } {
  const m = error?.message ?? "";
  return { ok: false, message: /[가-힣]/.test(m) ? m : fallback };
}
const NETWORK = "연결이 불안정해요. 잠시 뒤 다시 해 주세요.";

/* ───────── 읽기 ───────── */
export interface CommunitySnapshot {
  posts: DemoPost[];
  comments: DemoComment[];
  words: ModerationWord[];
  /** 작성자 id → 닉네임 */
  names: Record<string, string>;
}

/** 공개 닉네임 — 한 번에 200명까지(public_profiles 제한) */
export async function fetchNames(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const uniq = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 200) {
    const { data } = await db.rpc("public_profiles", { ids: uniq.slice(i, i + 200) });
    for (const r of (data ?? []) as { id: string; nickname: string }[]) out[r.id] = r.nickname;
  }
  return out;
}

/** 커뮤니티 — 로그인 없이도 읽는다. 공개 글 + (로그인했으면) 검토 대기·가려진 내 글 */
export async function loadCommunity(): Promise<CommunitySnapshot> {
  const [p, w] = await Promise.all([
    db.from("posts").select("*").neq("status", "deleted").order("created_at", { ascending: false }).limit(200),
    db.from("moderation_words").select("id,word,action,created_at"),
  ]);
  const postRows = ((p.data ?? []) as PostRow[]).filter((r) => r.topic);
  const ids = postRows.map((r) => r.id);
  const [c, pl] = ids.length
    ? await Promise.all([db.from("comments").select("*").in("post_id", ids).order("created_at"), db.from("post_likes").select("post_id,profile_id").in("post_id", ids)])
    : [{ data: [] }, { data: [] }];
  const commentRows = (c.data ?? []) as CommentRow[];
  const cl = commentRows.length ? await db.from("comment_likes").select("comment_id,profile_id").in("comment_id", commentRows.map((r) => r.id)) : { data: [] };
  const postLikes = (pl.data ?? []) as { post_id: string; profile_id: string }[];
  const commentLikes = (cl.data ?? []) as { comment_id: string; profile_id: string }[];
  const names = await fetchNames([...postRows.map((r) => r.author_id), ...commentRows.map((r) => r.author_id)]).catch(() => ({}));
  return {
    posts: postRows.map((r) => rowToPost(r, postLikes.filter((l) => l.post_id === r.id).map((l) => l.profile_id))),
    comments: commentRows.map((r) => rowToComment({ ...r, status: r.status ?? "published" }, commentLikes.filter((l) => l.comment_id === r.id).map((l) => l.profile_id))),
    words: ((w.data ?? []) as { id: string; word: string; action: ModerationWord["action"]; created_at: string }[]).map((r) => ({ id: r.id, word: r.word, action: r.action, createdAt: toKst(r.created_at) })),
    names,
  };
}

export interface MemberSnapshot {
  member: DemoMember | null;
  applications: DemoApplication[];
  reviews: Review[];
  points: DemoPoint[];
  saved: string[];
  inviteCodes: InviteCode[];
  trustEvents: TrustEvent[];
  journals: DemoJournal[];
  journalGoals: Record<string, number>;
  notifications: DemoNotification[];
  notifyPrefs: NotifyPrefs | null;
  inquiries: Inquiry[];
  brandRatings: BrandRating[];
  reports: DemoReport[];
  /** 후기 기한 초과로 응모가 막힌 날짜(없으면 null) */
  blockedUntil: string | null;
  names: Record<string, string>;
}

const modeOf = (href: string): DemoNotification["mode"] => (href.startsWith("/article") ? "finance" : "campaigns");

/** 로그인한 회원 본인의 데이터. 표 하나가 실패해도 나머지는 보여 준다(그 묶음만 빈 값) */
export async function loadMember(uid: string, campaigns: DemoCampaign[]): Promise<MemberSnapshot> {
  const own = (table: string, col = "profile_id") => db.from(table).select("*").eq(col, uid);
  const [prof, apps, pts, saves, code, used, trust, jr, goals, noti, prefs, inq, ratings, reps, block] = await Promise.all([
    db.from("profiles").select("id,nickname,region,masked_contact,account_status,created_at").eq("id", uid).maybeSingle(),
    own("applications").order("created_at", { ascending: false }),
    own("point_logs").order("created_at", { ascending: false }),
    db.from("info_saves").select("article_id").eq("profile_id", uid),
    db.from("invite_codes").select("code,owner_id,created_at").eq("owner_id", uid).maybeSingle(),
    db.from("invite_uses").select("code,profile_id,created_at"),
    own("trust_events").order("created_at", { ascending: false }),
    own("journal_entries").order("trade_date", { ascending: false }),
    db.from("journal_goals").select("month,target_days").eq("profile_id", uid),
    own("notifications").order("created_at", { ascending: false }).limit(100),
    db.from("notify_prefs").select("selection,review,subsidy").eq("profile_id", uid).maybeSingle(),
    own("inquiries").order("created_at", { ascending: false }),
    own("brand_ratings"),
    db.from("reports").select("*").eq("reporter_id", uid),
    db.rpc("my_apply_block_until"),
  ]);
  const applications = ((apps.data ?? []) as ApplicationRow[]).map(rowToApplication);
  const rv = applications.length ? await db.from("reviews").select("*").in("application_id", ((apps.data ?? []) as ApplicationRow[]).map((r) => r.id)) : { data: [] };
  const uses = (used.data ?? []) as { code: string; profile_id: string; created_at: string }[];
  const mine = code.data as { code: string; owner_id: string; created_at: string } | null;
  const inviteCodes: InviteCode[] = [];
  if (mine) inviteCodes.push({ code: mine.code, ownerId: uid, createdAt: toKst(mine.created_at), uses: uses.filter((u) => u.code === mine.code).map((u) => ({ userId: u.profile_id, usedAt: toKst(u.created_at) })) });
  // 내가 쓴 친구 코드 — 코드 주인은 읽을 수 없으므로 비워 둔다
  const myUse = uses.find((u) => u.profile_id === uid && u.code !== mine?.code);
  if (myUse) inviteCodes.push({ code: myUse.code, ownerId: "", createdAt: toKst(myUse.created_at), uses: [{ userId: uid, usedAt: toKst(myUse.created_at) }] });
  const names = await fetchNames(uses.filter((u) => u.profile_id !== uid).map((u) => u.profile_id)).catch(() => ({}));
  const brandOf = (campaignId: string) => campaigns.find((c) => demoUuid(c.id) === campaignId)?.brand ?? "";
  return {
    member: prof.data ? rowToMember({ ...(prof.data as ProfileRow), masked_contact: (prof.data as ProfileRow).masked_contact ?? "" }) : null,
    applications,
    reviews: ((rv.data ?? []) as ReviewRow[]).map(rowToReview),
    points: ((pts.data ?? []) as PointLogRow[]).map(rowToPoint),
    saved: ((saves.data ?? []) as { article_id: string }[]).map((r) => fromDemoUuid(r.article_id)),
    inviteCodes,
    trustEvents: ((trust.data ?? []) as TrustEventRow[]).map(rowToTrustEvent),
    journals: ((jr.data ?? []) as JournalRow[]).map(rowToJournal),
    journalGoals: Object.fromEntries(((goals.data ?? []) as { month: string; target_days: number }[]).map((g) => [g.month, g.target_days])),
    notifications: ((noti.data ?? []) as { id: string; title: string; body: string | null; href: string | null; read: boolean; created_at: string }[]).map((n) => ({ id: n.id, memberId: uid, title: n.title, body: n.body ?? "", url: n.href ?? "", mode: modeOf(n.href ?? ""), read: n.read, createdAt: toKst(n.created_at) })),
    notifyPrefs: prefs.data ? { ...DEFAULT_NOTIFY_PREFS, ...(prefs.data as NotifyPrefs) } : null,
    inquiries: ((inq.data ?? []) as { id: string; category: InquiryCategory; body: string; status: Inquiry["status"]; answer: string | null; created_at: string }[]).map((q) => ({ id: q.id, memberId: uid, category: q.category, body: q.body, status: q.status, createdAt: toKst(q.created_at), ...(q.answer ? { answer: q.answer } : {}) })),
    brandRatings: ((ratings.data ?? []) as { id: string; application_id: string; campaign_id: string; stars: number; shipped_on_time: BrandRating["shippedOnTime"]; matched_guide: BrandRating["matchedGuide"]; comment: string | null; status: BrandRating["status"]; created_at: string }[]).map((r) => ({
      id: r.id, applicationId: r.application_id, campaignId: fromDemoUuid(r.campaign_id), brand: brandOf(r.campaign_id), memberId: uid, stars: r.stars, shippedOnTime: r.shipped_on_time, matchedGuide: r.matched_guide, status: r.status, createdAt: toKst(r.created_at), ...(r.comment ? { comment: r.comment } : {}),
    })),
    reports: ((reps.data ?? []) as { id: string; target_type: string; target_id: string; reason: string; status: DemoReport["status"]; created_at: string }[]).filter((r) => r.target_type === "post" || r.target_type === "comment").map((r) => ({ id: r.id, target: r.target_type as DemoReport["target"], targetId: fromDemoUuid(r.target_id), reporterId: uid, reason: r.reason, status: r.status, createdAt: toKst(r.created_at) })),
    blockedUntil: typeof block.data === "string" ? block.data : null,
    names,
  };
}
/* ───────── 쓰기: 체험단 ───────── */
const CHANNEL: Record<string, string> = { 인스타그램: "instagram", 블로그: "blog", 유튜브: "youtube", 설문: "survey" };

/** 응모. 취소했던 응모가 있으면 그 행을 다시 살린다(캠페인·회원당 한 행) */
export async function applyToCampaign(uid: string, c: DemoCampaign, a: Pick<DemoApplication, "answers" | "consentRecords">, cancelledId?: string): Promise<Result<{ application: DemoApplication }>> {
  const fields = { channel: CHANNEL[c.channel] ?? "blog", channel_url: a.answers.channelUrl, message: a.answers.reason, answers: a.answers, consent: a.consentRecords };
  const q = cancelledId
    ? db.from("applications").update({ ...fields, status: "pending" }).eq("id", demoUuid(cancelledId)).eq("profile_id", uid).select("*").single()
    : db.from("applications").insert({ id: newId(), campaign_id: demoUuid(c.id), profile_id: uid, ...fields }).select("*").single();
  const { data, error } = await q;
  if (error || !data) return error?.code === "23505" ? { ok: false, message: "이미 응모한 캠페인이에요." } : fail(error, NETWORK);
  return { ok: true, application: rowToApplication(data as ApplicationRow) };
}

export async function cancelApplication(uid: string, id: string): Promise<Result> {
  const { data, error } = await db.from("applications").update({ status: "cancelled" }).eq("id", demoUuid(id)).eq("profile_id", uid).eq("status", "pending").select("id");
  if (error) return fail(error, NETWORK);
  return data?.length ? { ok: true } : { ok: false, message: "모집 중인 신청 완료 건만 취소할 수 있어요." };
}

export async function saveShipping(uid: string, id: string, shipping: { recipient: string; address: string }): Promise<Result> {
  const { error } = await db.from("applications").update({ shipping }).eq("id", demoUuid(id)).eq("profile_id", uid);
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function submitReview(applicationId: string, existingId: string | undefined, input: { url?: string; content?: string; photoCount: number; check: Review["check"] }): Promise<Result<{ review: Review }>> {
  const fields = { url: input.url ?? null, content: input.content ?? null, photo_count: input.photoCount, check_result: input.check ?? null, status: "pending" };
  const q = existingId
    ? db.from("reviews").update(fields).eq("id", demoUuid(existingId)).select("*")
    : db.from("reviews").insert({ id: newId(), application_id: demoUuid(applicationId), ...fields }).select("*");
  const { data, error } = await q;
  if (error) return fail(error, NETWORK);
  if (!data?.length) return { ok: false, message: "후기 제출 대상이 아니에요." };
  return { ok: true, review: rowToReview(data[0] as ReviewRow) };
}

export async function rateBrand(uid: string, r: BrandRating): Promise<Result> {
  const { error } = await db.from("brand_ratings").insert({ id: r.id, application_id: demoUuid(r.applicationId), campaign_id: demoUuid(r.campaignId), profile_id: uid, stars: r.stars, shipped_on_time: r.shippedOnTime, matched_guide: r.matchedGuide, comment: r.comment ?? null });
  if (error) return error.code === "23505" ? { ok: false, message: "이미 평가한 체험이에요." } : fail(error, "평가할 수 있는 체험이 아니에요.");
  return { ok: true };
}

/* ───────── 쓰기: 정보 글 저장 · 초대 · 문의 · 알림 ───────── */
export async function setSaved(uid: string, articleId: string, on: boolean): Promise<Result> {
  const id = demoUuid(articleId);
  const { error } = on ? await db.from("info_saves").upsert({ profile_id: uid, article_id: id }) : await db.from("info_saves").delete().eq("profile_id", uid).eq("article_id", id);
  return error ? fail(error, NETWORK) : { ok: true };
}

/** 내 초대 코드를 돌려준다. 없으면 만든다 — 코드가 다른 회원 것과 겹치면(아주 드묾) 후보를 바꿔 다시 넣는다 */
export async function ensureInviteCode(uid: string, candidates: string[]): Promise<InviteCode | null> {
  const mine = () => db.from("invite_codes").select("code,created_at").eq("owner_id", uid).maybeSingle();
  let { data } = await mine();
  for (const code of candidates) {
    if (data) break;
    await db.from("invite_codes").insert({ code, owner_id: uid });
    ({ data } = await mine());
  }
  const row = data as { code: string; created_at: string } | null;
  return row ? { code: row.code, ownerId: uid, createdAt: toKst(row.created_at), uses: [] } : null;
}

export async function redeemInvite(uid: string, code: string): Promise<Result> {
  const { error } = await db.from("invite_uses").insert({ code, profile_id: uid });
  if (!error) return { ok: true };
  if (error.code === "23503") return { ok: false, message: "없는 초대 코드예요. 다시 확인해 주세요." };
  if (error.code === "23505") return { ok: false, message: "초대 코드는 한 번만 쓸 수 있어요." };
  return fail(error, NETWORK);
}

export async function addInquiry(uid: string, q: Inquiry): Promise<Result> {
  const { error } = await db.from("inquiries").insert({ id: q.id, profile_id: uid, category: q.category, body: q.body });
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function markNotificationsRead(uid: string, id?: string): Promise<Result> {
  let q = db.from("notifications").update({ read: true }).eq("profile_id", uid).eq("read", false);
  if (id) q = q.eq("id", id);
  const { error } = await q;
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function saveNotifyPrefs(uid: string, prefs: NotifyPrefs): Promise<Result> {
  const { error } = await db.from("notify_prefs").upsert({ profile_id: uid, ...prefs });
  return error ? fail(error, NETWORK) : { ok: true };
}

/* ───────── 쓰기: 커뮤니티 ───────── */
/** 글 저장. 공개 여부(공개·검토 대기·가려짐)는 서버가 정해 돌려준다 */
export async function savePost(post: DemoPost, isNew: boolean): Promise<Result<{ post: DemoPost }>> {
  const row = postToRow(post);
  const q = isNew
    ? db.from("posts").insert(row).select("*").single()
    : db.from("posts").update({ board: row.board, topic: row.topic, title: row.title, body: row.body, status: row.status, moderation_note: row.moderation_note }).eq("id", row.id).select("*").single();
  const { data, error } = await q;
  if (error || !data) return fail(error, NETWORK);
  return { ok: true, post: rowToPost(data as PostRow, post.likes) };
}

export async function deletePost(id: string): Promise<Result> {
  const { error } = await db.from("posts").update({ status: "deleted" }).eq("id", demoUuid(id));
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function setPostLike(uid: string, postId: string, on: boolean): Promise<Result> {
  const id = demoUuid(postId);
  const { error } = on ? await db.from("post_likes").upsert({ post_id: id, profile_id: uid }) : await db.from("post_likes").delete().eq("post_id", id).eq("profile_id", uid);
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function addComment(comment: DemoComment): Promise<Result<{ comment: DemoComment }>> {
  const { data, error } = await db.from("comments").insert(commentToRow(comment)).select("*").single();
  if (error || !data) return fail(error, NETWORK);
  return { ok: true, comment: rowToComment({ ...(data as CommentRow), status: (data as CommentRow).status ?? "published" }, []) };
}

export async function deleteComment(id: string): Promise<Result> {
  const { error } = await db.from("comments").delete().eq("id", demoUuid(id));
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function setCommentLike(uid: string, commentId: string, on: boolean): Promise<Result> {
  const id = demoUuid(commentId);
  const { error } = on ? await db.from("comment_likes").upsert({ comment_id: id, profile_id: uid }) : await db.from("comment_likes").delete().eq("comment_id", id).eq("profile_id", uid);
  return error ? fail(error, NETWORK) : { ok: true };
}

/** 신고. 누적 자동 숨김은 서버가 처리하므로, 신고 뒤 그 글이 아직 공개인지 다시 읽어 알려 준다 */
export async function reportPost(uid: string, report: DemoReport): Promise<Result<{ hidden: boolean }>> {
  const target = demoUuid(report.targetId);
  const { error } = await db.from("reports").insert({ id: report.id, reporter_id: uid, target_type: "post", target_id: target, reason: report.reason });
  if (error) return error.code === "23505" ? { ok: false, message: "이미 신고한 글이에요. 운영팀이 확인하고 있어요." } : fail(error, NETWORK);
  const { data } = await db.from("posts").select("id").eq("id", target).eq("status", "published");
  return { ok: true, hidden: !data?.length };
}

/* ───────── 쓰기: 매매일지 ───────── */
export async function saveJournal(j: DemoJournal): Promise<Result> {
  const { error } = await db.from("journal_entries").upsert({ ...journalToRow(j), updated_at: new Date().toISOString() });
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function deleteJournal(uid: string, id: string): Promise<Result> {
  const { error } = await db.from("journal_entries").delete().eq("id", demoUuid(id)).eq("profile_id", uid);
  return error ? fail(error, NETWORK) : { ok: true };
}

export async function setJournalGoal(uid: string, month: string, days: number): Promise<Result> {
  const { error } = await db.from("journal_goals").upsert({ profile_id: uid, month, target_days: days });
  return error ? fail(error, NETWORK) : { ok: true };
}
