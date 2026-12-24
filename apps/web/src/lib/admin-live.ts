"use client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { demoUuid, rowToApplication, rowToCampaign, rowToReview, toKst, type ApplicationRow, type DemoApplication, type DemoCampaign, type InquiryCategory, type Review, type ReviewRow, type ReviewStatus } from "@jubutech/shared";
import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * 실서비스 운영 데이터 — 관리자 화면(`/admin7/live/*`)이 Supabase 를 직접 읽고 쓴다.
 * 권한은 DB 가 정한다: 로그인한 계정의 `profiles.role` 이 admin 일 때만 RLS("… admin all")가 열린다.
 * 접속 키(미들웨어)는 바깥 문이고, 데이터에 닿는 것은 관리자 계정 로그인이다. 서비스 키는 쓰지 않는다.
 * 예전 `/admin7/*` 화면들은 브라우저 안 데모 데이터(`lib/store.ts`)다. 실서비스 운영이 켜진 배포에서는 보이지 않는다.
 */
export const adminLiveEnabled = process.env.NEXT_PUBLIC_ADMIN_LIVE === "1" && !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** 실서비스 운영이 켜지면 관리자 메뉴는 이것뿐이다 — 데모 계정·데모 데이터 화면(예전 `/admin7/*`)은 메뉴에서 빠지고 주소로 들어와도 여기로 돌려보낸다 */
export const LIVE_MENU = [
  { href: "/admin7/live", label: "요약", icon: "home" },
  { href: "/admin7/live/applications", label: "응모 선정", icon: "check" },
  { href: "/admin7/live/reviews", label: "후기 검수", icon: "comment" },
  { href: "/admin7/live/campaigns", label: "캠페인", icon: "campaign" },
  { href: "/admin7/live/community", label: "커뮤니티 검토", icon: "list" },
  { href: "/admin7/live/inquiries", label: "문의", icon: "bell" },
  { href: "/admin7/live/members", label: "회원", icon: "community" },
] as const;

let client: SupabaseClient | null = null;
/** 브라우저 한 곳에서만 만든다(세션·토큰 갱신이 겹치지 않게). 생성 타입과 표 모양이 어긋날 수 있어 타입 없는 클라이언트로 쓴다 */
function db(): SupabaseClient {
  if (!client) client = supabaseBrowser() as unknown as SupabaseClient;
  if (!client) throw new Error("Supabase 환경 변수가 없어요.");
  return client;
}

export type Result = { ok: true; message: string } | { ok: false; message: string };
type PgError = { message: string } | null;
const fail = (error: PgError, fallback = "저장하지 못했어요. 잠시 뒤 다시 해 주세요."): Result => ({ ok: false, message: /[가-힣]/.test(error?.message ?? "") ? error!.message : fallback });

/* ───────── 관리자 로그인 ───────── */
export interface AdminSession { status: "signed-out" | "not-admin" | "admin"; uid: string | null; name: string }

export async function getAdminSession(): Promise<AdminSession> {
  const { data } = await db().auth.getSession();
  const user = data.session?.user;
  if (!user) return { status: "signed-out", uid: null, name: "" };
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name = String(meta.name ?? meta.full_name ?? meta.nickname ?? "");
  const { data: admin } = await db().rpc("is_admin");
  return { status: admin === true ? "admin" : "not-admin", uid: user.id, name };
}

/** 회원 앱과 같은 카카오 로그인. 돌아올 주소는 Supabase 의 Redirect URLs 에 등록돼 있어야 한다 */
export async function signInAdmin(): Promise<Result> {
  const { error } = await db().auth.signInWithOAuth({ provider: "kakao", options: { redirectTo: `${window.location.origin}/admin7/live` } });
  return error ? fail(error, "로그인을 시작하지 못했어요.") : { ok: true, message: "" };
}
export async function signOutAdmin(): Promise<void> {
  await db().auth.signOut();
}

/* ───────── 읽기 ───────── */
interface ProfileLite { id: string; nickname: string; masked_contact: string | null; account_status: string; role: string; points: number; created_at: string; region: string | null }

async function profilesOf(ids: string[]): Promise<Map<string, ProfileLite>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, ProfileLite>();
  for (let i = 0; i < uniq.length; i += 200) {
    const { data } = await db().from("profiles").select("id,nickname,masked_contact,account_status,role,points,created_at,region").in("id", uniq.slice(i, i + 200));
    for (const p of (data ?? []) as ProfileLite[]) map.set(p.id, p);
  }
  return map;
}

export interface CampaignLive extends DemoCampaign { uuid: string; dbStatus: string; applied: number; selected: number }
type CampaignRowAny = Parameters<typeof rowToCampaign>[0] & { status: string };

export async function loadCampaigns(): Promise<CampaignLive[]> {
  const [c, a] = await Promise.all([
    db().from("campaigns").select("*").order("created_at", { ascending: false }),
    db().from("applications").select("campaign_id,status"),
  ]);
  const apps = (a.data ?? []) as { campaign_id: string; status: string }[];
  return ((c.data ?? []) as CampaignRowAny[]).map((r) => ({
    ...rowToCampaign(r), uuid: r.id, dbStatus: r.status,
    applied: apps.filter((x) => x.campaign_id === r.id && x.status !== "cancelled").length,
    selected: apps.filter((x) => x.campaign_id === r.id && ["selected", "submitted", "completed"].includes(x.status)).length,
  }));
}

export interface ApplicationLive extends DemoApplication { uuid: string; campaignTitle: string; brand: string; capacity: number; nickname: string; contact: string; channelUrl: string; reason: string; accountStatus: string }

export async function loadApplications(): Promise<ApplicationLive[]> {
  const { data } = await db().from("applications").select("*").order("created_at", { ascending: false }).limit(1000);
  const rows = (data ?? []) as ApplicationRow[];
  const [campaigns, profiles] = await Promise.all([loadCampaigns(), profilesOf(rows.map((r) => r.profile_id))]);
  return rows.map((r) => {
    const a = rowToApplication(r);
    const c = campaigns.find((x) => x.uuid === r.campaign_id);
    const p = profiles.get(r.profile_id);
    return { ...a, uuid: r.id, campaignTitle: c?.title ?? "(캠페인 없음)", brand: c?.brand ?? "", capacity: c?.capacity ?? 0, nickname: a.answers?.nickname || p?.nickname || "", contact: a.answers?.contact ?? "", channelUrl: a.answers?.channelUrl ?? "", reason: a.answers?.reason ?? "", accountStatus: p?.account_status ?? "" };
  });
}

export interface ReviewLive extends Review { uuid: string; campaignTitle: string; brand: string; nickname: string; dueAt: string; minChars: number; photoNeed: number; keywords: string[] }

export async function loadReviews(): Promise<ReviewLive[]> {
  const { data } = await db().from("reviews").select("*").order("submitted_at", { ascending: false }).limit(1000);
  const rows = (data ?? []) as ReviewRow[];
  const apps = await loadApplications();
  const campaigns = await loadCampaigns();
  return rows.map((r) => {
    const a = apps.find((x) => x.uuid === r.application_id);
    const c = a ? campaigns.find((x) => x.id === a.campaignId) : undefined;
    return { ...rowToReview(r), uuid: r.id, campaignTitle: c?.title ?? "(캠페인 없음)", brand: c?.brand ?? "", nickname: a?.nickname ?? "", dueAt: c?.reviewDueAt ?? "", minChars: c?.mission?.minChars ?? 0, photoNeed: c?.mission?.photoCount ?? 0, keywords: c?.mission?.requiredKeywords ?? [] };
  });
}

export interface PostLive { id: string; title: string; body: string; topic: string; status: string; note: string; nickname: string; authorId: string; createdAt: string; reports: { id: string; reason: string; status: string; createdAt: string }[] }

/** 검토 대기·가려진 글과 신고가 걸린 글 */
export async function loadModeration(): Promise<PostLive[]> {
  const rep = await db().from("reports").select("id,target_id,reason,status,created_at").eq("target_type", "post").order("created_at", { ascending: false });
  const reports = (rep.data ?? []) as { id: string; target_id: string; reason: string; status: string; created_at: string }[];
  const reported = [...new Set(reports.filter((r) => r.status === "open").map((r) => r.target_id))];
  const [q, byReport] = await Promise.all([
    db().from("posts").select("id,title,body,topic,status,moderation_note,author_id,created_at").in("status", ["review", "hidden"]).order("created_at", { ascending: false }),
    reported.length ? db().from("posts").select("id,title,body,topic,status,moderation_note,author_id,created_at").in("id", reported) : Promise.resolve({ data: [] }),
  ]);
  type Row = { id: string; title: string; body: string; topic: string | null; status: string; moderation_note: string | null; author_id: string; created_at: string };
  const rows = new Map<string, Row>();
  for (const r of [...((q.data ?? []) as Row[]), ...((byReport.data ?? []) as Row[])]) rows.set(r.id, r);
  const profiles = await profilesOf([...rows.values()].map((r) => r.author_id));
  return [...rows.values()].sort((x, y) => y.created_at.localeCompare(x.created_at)).map((r) => ({
    id: r.id, title: r.title, body: r.body, topic: r.topic ?? "", status: r.status, note: r.moderation_note ?? "", nickname: profiles.get(r.author_id)?.nickname ?? "탈퇴 회원", authorId: r.author_id, createdAt: toKst(r.created_at),
    reports: reports.filter((x) => x.target_id === r.id).map((x) => ({ id: x.id, reason: x.reason, status: x.status, createdAt: toKst(x.created_at) })),
  }));
}

export interface InquiryLive { id: string; category: InquiryCategory; body: string; answer: string; status: "open" | "answered"; nickname: string; createdAt: string }

export async function loadInquiries(): Promise<InquiryLive[]> {
  const { data } = await db().from("inquiries").select("*").order("created_at", { ascending: false }).limit(500);
  const rows = (data ?? []) as { id: string; profile_id: string; category: InquiryCategory; body: string; answer: string | null; status: "open" | "answered"; created_at: string }[];
  const profiles = await profilesOf(rows.map((r) => r.profile_id));
  return rows.map((r) => ({ id: r.id, category: r.category, body: r.body, answer: r.answer ?? "", status: r.status, nickname: profiles.get(r.profile_id)?.nickname ?? "탈퇴 회원", createdAt: toKst(r.created_at) }));
}

export interface MemberLive { id: string; nickname: string; role: string; region: string; points: number; accountStatus: string; joinedAt: string; applications: number }

export async function loadMembers(): Promise<MemberLive[]> {
  const [p, a] = await Promise.all([
    db().from("profiles").select("id,nickname,masked_contact,account_status,role,points,created_at,region").order("created_at", { ascending: false }).limit(2000),
    db().from("applications").select("profile_id"),
  ]);
  const apps = (a.data ?? []) as { profile_id: string }[];
  return ((p.data ?? []) as ProfileLite[]).map((r) => ({ id: r.id, nickname: r.nickname, role: r.role, region: r.region ?? "", points: r.points, accountStatus: r.account_status, joinedAt: toKst(r.created_at), applications: apps.filter((x) => x.profile_id === r.id).length }));
}

export interface Overview { members: number; pendingApplications: number; pendingReviews: number; moderation: number; openReports: number; openInquiries: number; openCampaigns: number }

export async function loadOverview(): Promise<Overview> {
  const count = async (table: string, f: (q: ReturnType<ReturnType<SupabaseClient["from"]>["select"]>) => unknown) => {
    const { count: n } = (await f(db().from(table).select("id", { count: "exact", head: true }))) as { count: number | null };
    return n ?? 0;
  };
  const [members, pendingApplications, pendingReviews, moderation, openReports, openInquiries, openCampaigns] = await Promise.all([
    count("profiles", (q) => q.eq("role", "member")),
    count("applications", (q) => q.eq("status", "pending")),
    count("reviews", (q) => q.eq("status", "pending")),
    count("posts", (q) => q.eq("status", "review")),
    count("reports", (q) => q.eq("status", "open")),
    count("inquiries", (q) => q.eq("status", "open")),
    count("campaigns", (q) => q.eq("status", "open").eq("publication_status", "published")),
  ]);
  return { members, pendingApplications, pendingReviews, moderation, openReports, openInquiries, openCampaigns };
}

/* ───────── 쓰기 ───────── */
/** 선정·미선정·되돌리기. 선정·미선정으로 바꾸면 회원에게 알림이 간다(DB 트리거) */
export async function setApplicationStatus(id: string, status: "pending" | "selected" | "rejected"): Promise<Result> {
  const { data, error } = await db().from("applications").update({ status }).eq("id", demoUuid(id)).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "바꿀 수 없는 응모예요. 권한을 확인해 주세요." };
  return { ok: true, message: status === "selected" ? "선정했어요. 회원에게 알림이 갔어요." : status === "rejected" ? "미선정으로 처리했어요." : "신청 완료로 되돌렸어요." };
}

/** 후기 결과 확정 — 리워드·생활력·알림은 DB 함수가 한 번에 처리한다 */
export async function decideReview(id: string, status: ReviewStatus, feedback?: string, rating?: number): Promise<Result> {
  const fb = (feedback ?? "").trim();
  if ((status === "revision" || status === "rejected") && !fb) return { ok: false, message: status === "revision" ? "보완할 내용을 입력해 주세요." : "반려 사유를 입력해 주세요." };
  const { error } = await db().rpc("decide_review", { p_review: demoUuid(id), p_status: status, p_feedback: fb || null, p_rating: status === "approved" ? rating ?? null : null });
  if (error) return fail(error);
  return { ok: true, message: status === "approved" ? "승인했어요. 리워드가 회원 지갑에 들어갔어요." : status === "revision" ? "보완을 요청했어요." : "반려했어요." };
}

export async function setCampaign(uuid: string, patch: { status?: "open" | "closed" | "done"; publication_status?: "draft" | "published" | "hidden" }): Promise<Result> {
  const { data, error } = await db().from("campaigns").update(patch).eq("id", uuid).select("id");
  if (error) return fail(error);
  return data?.length ? { ok: true, message: "저장했어요." } : { ok: false, message: "바꿀 수 없는 캠페인이에요." };
}

/** 글 공개·숨김 확정. 그 글에 열려 있던 신고도 함께 닫는다(공개 = 기각, 숨김 = 처리) */
export async function decidePost(id: string, decision: "published" | "hidden", note?: string): Promise<Result> {
  const { data, error } = await db().from("posts").update({ status: decision, moderation_note: decision === "hidden" ? note?.trim() || "운영자 숨김" : null }).eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "바꿀 수 없는 글이에요." };
  await db().from("reports").update({ status: decision === "published" ? "dismissed" : "resolved", resolved_at: new Date().toISOString() }).eq("target_type", "post").eq("target_id", id).eq("status", "open");
  return { ok: true, message: decision === "published" ? "공개로 확정했어요." : "숨겼어요." };
}

export async function answerInquiry(id: string, answer: string): Promise<Result> {
  const text = answer.trim();
  if (!text) return { ok: false, message: "답변을 입력해 주세요." };
  const { data, error } = await db().from("inquiries").update({ answer: text, status: "answered" }).eq("id", id).select("id");
  if (error) return fail(error);
  return data?.length ? { ok: true, message: "답변을 저장했어요." } : { ok: false, message: "저장하지 못했어요." };
}

export async function setMemberStatus(id: string, status: "active" | "suspended"): Promise<Result> {
  const { data, error } = await db().from("profiles").update({ account_status: status }).eq("id", id).select("id");
  if (error) return fail(error);
  return data?.length ? { ok: true, message: status === "suspended" ? "이용을 정지했어요." : "정지를 풀었어요." } : { ok: false, message: "바꿀 수 없는 회원이에요." };
}
