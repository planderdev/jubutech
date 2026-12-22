import "@/lib/clock";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, type Href } from "expo-router";
import {
  DEFAULT_NOTIFY_PREFS, EMPTY_SUBSIDY_PROFILE, REDEEM_MESSAGE, appNow, canRateBrand, demoApplication, demoCampaignState, generateInviteCode, isInviteCodeFormat, makeNotification, moderateText, moderationMessage,
  moderationNote, normalizeInviteCode, resolveRules, setMemberNames, subsidyDueAlerts,
  type BrandRating, type DemoComment, type DemoJournal, type DemoMember, type DemoNotification, type DemoPost, type DemoReport, type Inquiry, type ModerationWord, type NotifyPrefs, type SubsidyProfile,
} from "@jubutech/shared";
import { useAuth } from "@/lib/auth";
import { useContent } from "@/lib/content";
import type { DemoStore, Persisted } from "@/lib/demo-store";
import { noticeDialog } from "@/lib/dialog";
import * as api from "@/lib/member-data";
import { presentLocalNotification } from "@/lib/push";
import { planReviewReminders, planSubsidyReminders, syncReviewReminders, syncSubsidyReminders } from "@/lib/reminders";
import { StoreContext } from "@/lib/store-context";

/**
 * 실제 회원 저장소 — 로그인이 켜진 빌드에서 `useDemo()` 가 읽는 값. 데모 저장소(`demo-store.tsx`)와 같은 인터페이스다.
 * - 로그인한 회원: 응모·후기·지갑·저장·초대·커뮤니티·매매일지·알림·문의를 Supabase 에서 읽고 쓴다(`member-data.ts`).
 * - 로그인 전(손님): 공개 글(체험단·정보·커뮤니티)만 본다. 내 기록은 비어 있고, 쓰는 동작은 로그인 화면으로 보낸다.
 * - 결과가 서버 판단에 달린 동작(응모·후기·글쓰기·신고·문의)은 서버 응답을 기다렸다가 화면을 바꾼다.
 *   좋아요·저장·일지처럼 내 것만 바꾸는 동작은 화면을 먼저 바꾸고, 저장에 실패하면 알리고 서버 값으로 되돌린다.
 * - 포인트 적립·후기 승인·선정·생활력은 앱이 하지 않는다. 서버(관리자 화면·DB 함수)가 한 결과를 읽기만 한다.
 */
const EMPTY: Persisted = {
  applications: [], reviews: [], points: [], saved: [], inviteCodes: [], trustEvents: [], posts: [], comments: [], reports: [], journals: [], journalGoals: {}, ruleOverrides: {},
  brandRatings: [], notifications: [], notifyPrefs: DEFAULT_NOTIFY_PREFS, subsidyProfile: EMPTY_SUBSIDY_PROFILE, subsidyNotified: [], inquiries: [],
};
/** 회원이 바뀌면 비워야 하는 묶음(커뮤니티 공개 글은 남긴다) */
const MEMBER_EMPTY = { applications: [], reviews: [], points: [], saved: [], inviteCodes: [], trustEvents: [], reports: [], journals: [], journalGoals: {}, brandRatings: [], notifications: [], inquiries: [] } satisfies Partial<Persisted>;

/** 기기에만 두는 것 — 맞춤 지원금 세 질문의 답(처리방침: 서버에 두지 않는다), 이미 알린 글, 기기가 만든 알림(마감 임박), 알림 설정 사본 */
interface Device { subsidyProfile: SubsidyProfile; subsidyNotified: string[]; localNotifications: DemoNotification[]; notifyPrefs: NotifyPrefs }
const DEVICE0: Device = { subsidyProfile: EMPTY_SUBSIDY_PROFILE, subsidyNotified: [], localNotifications: [], notifyPrefs: DEFAULT_NOTIFY_PREFS };
const DEVICE_KEY = "jubutech.device.v1";
const GUEST: DemoMember = { id: "guest", nickname: "", maskedContact: "", joinedAt: "", accountStatus: "active" };
/** 응모 동의 문안 판 — `packages/shared/src/legal.ts` 의 문안이 바뀌면 올린다 */
const CONSENT_VERSION = "2026-11-01";
const LOGIN_NEEDED = "로그인하면 이용할 수 있어요.";

export function LiveProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const content = useContent();
  const uid = auth.status === "signed-in" && auth.user ? auth.user.id : null;
  const [state, setState] = useState<Persisted>(EMPTY);
  const [device, setDevice] = useState<Device>(DEVICE0);
  const [profile, setProfile] = useState<DemoMember | null>(null);
  const [words, setWords] = useState<ModerationWord[]>([]);
  const [blockedUntil, setBlockedUntil] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const deviceLoaded = useRef(false);
  const rules = useMemo(() => resolveRules(content.ruleRows ?? []), [content.ruleRows]);
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const campaigns = content.campaigns;
  const campaignsRef = useRef(campaigns);
  campaignsRef.current = campaigns;

  const nickname = auth.user?.nickname;
  const member = useMemo<DemoMember>(
    () => (uid ? profile ?? { id: uid, nickname: nickname ?? "주부", maskedContact: "", joinedAt: appNow().slice(0, 10), accountStatus: "active" } : GUEST),
    [uid, profile, nickname],
  );

  // 기기 저장분
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(DEVICE_KEY)
      .then((raw) => { if (alive && raw) setDevice({ ...DEVICE0, ...(JSON.parse(raw) as Partial<Device>) }); })
      .catch(() => {})
      .finally(() => { deviceLoaded.current = true; });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (deviceLoaded.current) AsyncStorage.setItem(DEVICE_KEY, JSON.stringify(device)).catch(() => {});
  }, [device]);

  /** 서버에서 다시 읽는다 — 로그인·로그아웃, 저장 실패 뒤, 새로고침 */
  const refresh = useCallback(async () => {
    const [community, me] = await Promise.all([api.loadCommunity().catch(() => null), uid ? api.loadMember(uid, campaignsRef.current).catch(() => null) : Promise.resolve(null)]);
    if (community) { setMemberNames(community.names); setWords(community.words); }
    if (uid && me) {
      // 내 초대 코드는 가입 뒤 처음 읽을 때 만들어 둔다(코드가 겹치면 다른 후보로)
      if (!me.inviteCodes.some((c) => c.ownerId === uid)) {
        const code = await api.ensureInviteCode(uid, [generateInviteCode(uid), generateInviteCode(`${uid}#1`), generateInviteCode(`${uid}#2`)]).catch(() => null);
        if (code) me.inviteCodes.unshift(code);
      }
      setMemberNames(me.names);
      if (me.member) setMemberNames({ [uid]: me.member.nickname });
      setProfile(me.member);
      setBlockedUntil(me.blockedUntil);
      const prefs = me.notifyPrefs;
      if (prefs) setDevice((d) => ({ ...d, notifyPrefs: prefs }));
    }
    if (!uid) { setProfile(null); setBlockedUntil(null); }
    setState((s) => ({
      ...s,
      ...(community ? { posts: community.posts, comments: community.comments } : {}),
      ...(uid
        ? me ? { applications: me.applications, reviews: me.reviews, points: me.points, saved: me.saved, inviteCodes: me.inviteCodes, trustEvents: me.trustEvents, reports: me.reports, journals: me.journals, journalGoals: me.journalGoals, brandRatings: me.brandRatings, notifications: me.notifications, inquiries: me.inquiries } : {}
        : MEMBER_EMPTY),
    }));
  }, [uid]);

  useEffect(() => {
    if (auth.status === "loading") return;
    let alive = true;
    refresh().catch(() => {}).finally(() => { if (alive) setHydrated(true); });
    return () => { alive = false; };
  }, [auth.status, refresh]);

  const needLogin = useCallback((): { ok: false; message: string } => {
    router.push("/login" as Href);
    return { ok: false, message: LOGIN_NEEDED };
  }, []);
  /** 화면을 먼저 바꾼 동작의 서버 저장 — 실패하면 알리고 서버 값으로 되돌린다 */
  const sync = useCallback((p: Promise<api.Result>) => {
    p.then((r) => { if (!r.ok) { noticeDialog("저장하지 못했어요", r.message); refresh().catch(() => {}); } })
      .catch(() => { noticeDialog("저장하지 못했어요", "연결이 불안정해요. 잠시 뒤 다시 해 주세요."); refresh().catch(() => {}); });
  }, [refresh]);

  /* ───────── 체험단 ───────── */
  const apply = useCallback<DemoStore["apply"]>(async (c, input) => {
    if (!uid) return needLogin();
    if (demoCampaignState(c, appNow()) !== "open") return { ok: false, message: "현재 응모할 수 없는 캠페인이에요." };
    if (blockedUntil) { const d = new Date(blockedUntil); return { ok: false, message: `후기 기한을 넘긴 적이 있어 ${d.getMonth() + 1}월 ${d.getDate()}일까지 응모할 수 없어요.` }; }
    if (demoApplication(uid, c.id, state.applications)) return { ok: false, message: "이미 응모한 캠페인이에요." };
    const cancelled = state.applications.find((a) => a.memberId === uid && a.campaignId === c.id && a.selectionStatus === "cancelled");
    const r = await api.applyToCampaign(uid, c, {
      answers: { nickname: input.nickname.trim(), contact: input.contact.trim(), channelUrl: input.channelUrl.trim(), reason: input.reason.trim(), extra: input.extra.map((v) => v.trim()) },
      consentRecords: { required: true, optional: input.optionalConsent, version: CONSENT_VERSION },
    }, cancelled?.id);
    if (!r.ok) return r;
    setState((s) => ({ ...s, applications: [r.application, ...s.applications.filter((a) => a.id !== r.application.id)] }));
    return { ok: true, id: r.application.id };
  }, [uid, needLogin, blockedUntil, state.applications]);

  const cancelApplication = useCallback<DemoStore["cancelApplication"]>(async (id) => {
    if (!uid) return needLogin();
    const a = state.applications.find((x) => x.id === id);
    if (!a || a.selectionStatus !== "applied") return { ok: false, message: "모집 중인 신청 완료 건만 취소할 수 있어요." };
    const r = await api.cancelApplication(uid, id);
    if (!r.ok) return r;
    setState((s) => ({ ...s, applications: s.applications.map((x) => (x.id === id ? { ...x, selectionStatus: "cancelled" } : x)) }));
    return { ok: true, message: "응모를 취소했어요." };
  }, [uid, needLogin, state.applications]);

  const saveShipping = useCallback<DemoStore["saveShipping"]>((id, shipping) => {
    if (!uid) return;
    const next = { recipient: shipping.recipient.trim(), address: shipping.address.trim() };
    setState((s) => ({ ...s, applications: s.applications.map((x) => (x.id === id ? { ...x, shipping: next } : x)) }));
    sync(api.saveShipping(uid, id, next));
  }, [uid, sync]);

  const submitReview = useCallback<DemoStore["submitReview"]>(async (applicationId, input) => {
    if (!uid) return needLogin();
    const a = state.applications.find((x) => x.id === applicationId && x.memberId === uid);
    const old = state.reviews.find((x) => x.applicationId === applicationId);
    if (!a || a.selectionStatus !== "selected" || (old && (old.status === "approved" || old.status === "rejected"))) return { ok: false, message: "후기 제출 대상이 아니에요." };
    const url = input.url.trim();
    const text = input.content.trim();
    if (old && old.status === "pending" && (old.url ?? "") === url && (old.content ?? "") === text) return { ok: false, message: "이미 제출한 후기예요. 검토 결과를 기다려 주세요." };
    const r = await api.submitReview(applicationId, old?.id, { url: url || undefined, content: text || undefined, photoCount: input.photoCount, check: input.check });
    if (!r.ok) return r;
    setState((s) => ({ ...s, reviews: [r.review, ...s.reviews.filter((x) => x.id !== r.review.id)] }));
    return { ok: true, id: r.review.id, message: "후기를 제출했어요. 검토 결과를 기다려 주세요." };
  }, [uid, needLogin, state.applications, state.reviews]);

  /** 검수는 관리자 화면(admin7)·광고주가 한다 — 앱에서는 아무것도 하지 않는다(데모 전용 버튼의 자리) */
  const decideReview = useCallback<DemoStore["decideReview"]>(() => {}, []);

  const rateBrand = useCallback<DemoStore["rateBrand"]>(async (input) => {
    if (!uid) return needLogin();
    const a = state.applications.find((x) => x.id === input.applicationId && x.memberId === uid);
    const rv = state.reviews.find((x) => x.applicationId === input.applicationId);
    const c = a ? campaignsRef.current.find((x) => x.id === a.campaignId) : undefined;
    if (!a || !c || !canRateBrand(a, rv, state.brandRatings)) return { ok: false, message: "평가할 수 있는 체험이 아니에요." };
    if (input.stars < 1 || input.stars > 5) return { ok: false, message: "별점을 골라 주세요." };
    const row: BrandRating = { id: api.newId(), applicationId: a.id, campaignId: c.id, brand: c.brand, memberId: uid, stars: input.stars, shippedOnTime: input.shippedOnTime, matchedGuide: input.matchedGuide, comment: input.comment.trim() || undefined, status: "visible", createdAt: appNow() };
    const r = await api.rateBrand(uid, row);
    if (!r.ok) return r;
    setState((s) => ({ ...s, brandRatings: [row, ...s.brandRatings] }));
    return { ok: true, message: "평가를 남겼어요. 고마워요!" };
  }, [uid, needLogin, state.applications, state.reviews, state.brandRatings]);

  /* ───────── 초대 ───────── */
  const myInviteCode = useCallback<DemoStore["myInviteCode"]>(
    () => state.inviteCodes.find((c) => c.ownerId === member.id) ?? { code: generateInviteCode(member.id), ownerId: member.id, createdAt: appNow(), uses: [] },
    [state.inviteCodes, member.id],
  );
  const usedInviteCode = useCallback<DemoStore["usedInviteCode"]>(() => state.inviteCodes.find((c) => c.uses.some((u) => u.userId === member.id)), [state.inviteCodes, member.id]);
  const redeemInvite = useCallback<DemoStore["redeemInvite"]>(async (input) => {
    if (!uid) return needLogin();
    const code = normalizeInviteCode(input);
    if (!isInviteCodeFormat(code)) return { ok: false, message: REDEEM_MESSAGE.format };
    if (state.inviteCodes.some((c) => c.ownerId === uid && c.code === code)) return { ok: false, message: REDEEM_MESSAGE.own };
    if (state.inviteCodes.some((c) => c.uses.some((u) => u.userId === uid))) return { ok: false, message: REDEEM_MESSAGE.already };
    const r = await api.redeemInvite(uid, code);
    if (!r.ok) return r;
    setState((s) => ({ ...s, inviteCodes: [...s.inviteCodes, { code, ownerId: "", createdAt: appNow(), uses: [{ userId: uid, usedAt: appNow() }] }] }));
    return { ok: true, message: `${code} 적용! 가입 보너스는 첫 체험단 응모 때 반영돼요.` };
  }, [uid, needLogin, state.inviteCodes]);

  /* ───────── 정보 글 저장 ───────── */
  const toggleSaved = useCallback<DemoStore["toggleSaved"]>((articleId) => {
    if (!uid) { needLogin(); return; }
    const on = !state.saved.includes(articleId);
    setState((s) => ({ ...s, saved: on ? [...s.saved, articleId] : s.saved.filter((x) => x !== articleId) }));
    sync(api.setSaved(uid, articleId, on));
  }, [uid, needLogin, sync, state.saved]);

  /* ───────── 커뮤니티 ───────── */
  const savePost = useCallback<DemoStore["savePost"]>(async (input) => {
    if (!uid) return needLogin();
    const title = input.title.trim();
    const body = input.body.trim();
    if (!title) return { ok: false, message: "제목을 적어 주세요." };
    if (!body) return { ok: false, message: "내용을 적어 주세요." };
    const old = input.id ? state.posts.find((p) => p.id === input.id && p.memberId === uid) : undefined;
    if (input.id && !old) return { ok: false, message: "수정할 수 없는 글이에요." };
    // 기기에서도 먼저 판단해 보내지만, 공개 여부는 서버가 다시 정해 돌려준다
    const verdict = moderateText({ title, body, topic: input.topic }, words, rulesRef.current);
    const status = verdict.action === "publish" ? "published" : verdict.action === "review" ? "review" : "hidden";
    const draft: DemoPost = old
      ? { ...old, topic: input.topic, title, body, status, moderationNote: moderationNote(verdict) }
      : { id: api.newId(), memberId: uid, topic: input.topic, title, body, status, moderationNote: moderationNote(verdict), createdAt: appNow(), likes: [], sourceJournalId: input.sourceJournalId ?? null };
    const r = await api.savePost(draft, !old);
    if (!r.ok) return r;
    const saved = r.post;
    setMemberNames({ [uid]: member.nickname });
    setState((s) => ({ ...s, posts: old ? s.posts.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...s.posts] }));
    return { ok: true, id: saved.id, message: moderationMessage({ action: saved.status === "published" ? "publish" : saved.status === "review" ? "review" : "hide", reasons: [] }) };
  }, [uid, needLogin, state.posts, words, member.nickname]);

  const deletePost = useCallback<DemoStore["deletePost"]>((id) => {
    if (!uid) return;
    setState((s) => ({ ...s, posts: s.posts.map((p) => (p.id === id && p.memberId === uid ? { ...p, status: "deleted" } : p)) }));
    sync(api.deletePost(id));
  }, [uid, sync]);

  const togglePostLike = useCallback<DemoStore["togglePostLike"]>((id) => {
    if (!uid) { needLogin(); return; }
    const on = !state.posts.find((p) => p.id === id)?.likes.includes(uid);
    setState((s) => ({ ...s, posts: s.posts.map((p) => (p.id === id ? { ...p, likes: on ? [...p.likes, uid] : p.likes.filter((x) => x !== uid) } : p)) }));
    sync(api.setPostLike(uid, id, on));
  }, [uid, needLogin, sync, state.posts]);

  const addComment = useCallback<DemoStore["addComment"]>(async (postId, body) => {
    if (!uid) return needLogin();
    const text = body.trim();
    if (!text) return { ok: false, message: "댓글 내용을 적어 주세요." };
    if (moderateText({ body: text }, words, rulesRef.current).action !== "publish") return { ok: false, message: "운영 정책에 맞지 않는 표현이 있어 남길 수 없어요." };
    const draft: DemoComment = { id: api.newId(), postId, memberId: uid, body: text, status: "published", createdAt: appNow(), likes: [] };
    const r = await api.addComment(draft);
    if (!r.ok) return r;
    setMemberNames({ [uid]: member.nickname });
    setState((s) => ({ ...s, comments: [...s.comments, r.comment] }));
    return { ok: true, message: "댓글을 남겼어요." };
  }, [uid, needLogin, words, member.nickname]);

  const deleteComment = useCallback<DemoStore["deleteComment"]>((id) => {
    if (!uid) return;
    setState((s) => ({ ...s, comments: s.comments.map((c) => (c.id === id && c.memberId === uid ? { ...c, status: "deleted" } : c)) }));
    sync(api.deleteComment(id));
  }, [uid, sync]);

  const toggleCommentLike = useCallback<DemoStore["toggleCommentLike"]>((id) => {
    if (!uid) { needLogin(); return; }
    const c = state.comments.find((x) => x.id === id);
    if (!c || c.memberId === uid) return;
    const on = !c.likes.includes(uid);
    setState((s) => ({ ...s, comments: s.comments.map((x) => (x.id === id ? { ...x, likes: on ? [...x.likes, uid] : x.likes.filter((m) => m !== uid) } : x)) }));
    sync(api.setCommentLike(uid, id, on));
  }, [uid, needLogin, sync, state.comments]);

  const reportPost = useCallback<DemoStore["reportPost"]>(async (postId, reason) => {
    if (!uid) return needLogin();
    const text = reason.trim();
    if (!text) return { ok: false, message: "신고 사유를 적어 주세요." };
    if (state.reports.some((r) => r.target === "post" && r.targetId === postId && r.reporterId === uid)) return { ok: false, message: "이미 신고한 글이에요. 운영팀이 확인하고 있어요." };
    const report: DemoReport = { id: api.newId(), target: "post", targetId: postId, reporterId: uid, reason: text, status: "open", createdAt: appNow() };
    const r = await api.reportPost(uid, report);
    if (!r.ok) return r;
    setState((s) => ({ ...s, reports: [report, ...s.reports], posts: r.hidden ? s.posts.map((p) => (p.id === postId ? { ...p, status: "hidden" } : p)) : s.posts }));
    return { ok: true, message: r.hidden ? "신고가 쌓여 글을 우선 가렸어요. 운영팀이 확인할게요." : "신고를 접수했어요. 운영팀이 확인할게요." };
  }, [uid, needLogin, state.reports]);

  /* ───────── 매매일지 (나만 본다) ───────── */
  const saveJournal = useCallback<DemoStore["saveJournal"]>(({ id, input, draft }) => {
    const num = (v: string) => Number(v || 0);
    const jid = id ?? api.newId();
    if (!uid) { needLogin(); return { id: jid }; }
    const next: DemoJournal = { ...input, id: jid, memberId: uid, market: "KR", tradeDate: input.tradeDate || appNow().slice(0, 10), stockName: input.stockName.trim(), symbol: input.symbol.trim(), unitPrice: num(input.unitPrice), quantity: num(input.quantity), fee: num(input.fee), tax: num(input.tax), targetPrice: num(input.targetPrice), stopLossPrice: num(input.stopLossPrice), checklistTemplateVersion: 1, draftStatus: draft ? "draft" : "complete" };
    setState((s) => ({ ...s, journals: s.journals.some((j) => j.id === jid) ? s.journals.map((j) => (j.id === jid ? next : j)) : [next, ...s.journals] }));
    sync(api.saveJournal(next));
    return { id: jid };
  }, [uid, needLogin, sync]);

  const deleteJournal = useCallback<DemoStore["deleteJournal"]>((id) => {
    if (!uid) return;
    setState((s) => ({ ...s, journals: s.journals.filter((j) => !(j.id === id && j.memberId === uid)) }));
    sync(api.deleteJournal(uid, id));
  }, [uid, sync]);

  const setJournalGoal = useCallback<DemoStore["setJournalGoal"]>((month, days) => {
    if (!uid) { needLogin(); return; }
    setState((s) => ({ ...s, journalGoals: { ...s.journalGoals, [month]: days } }));
    sync(api.setJournalGoal(uid, month, days));
  }, [uid, needLogin, sync]);

  /* ───────── 알림 · 설정 · 문의 ───────── */
  const readNotification = useCallback<DemoStore["readNotification"]>((id) => {
    if (device.localNotifications.some((n) => n.id === id)) { setDevice((d) => ({ ...d, localNotifications: d.localNotifications.map((n) => (n.id === id ? { ...n, read: true } : n)) })); return; }
    setState((s) => ({ ...s, notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
    if (uid) sync(api.markNotificationsRead(uid, id));
  }, [uid, sync, device.localNotifications]);
  const readAllNotifications = useCallback(() => {
    setDevice((d) => ({ ...d, localNotifications: d.localNotifications.map((n) => ({ ...n, read: true })) }));
    setState((s) => ({ ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
    if (uid) sync(api.markNotificationsRead(uid));
  }, [uid, sync]);
  const setNotifyPref = useCallback<DemoStore["setNotifyPref"]>((category, on) => {
    const next = { ...device.notifyPrefs, [category]: on };
    setDevice((d) => ({ ...d, notifyPrefs: next }));
    if (uid) sync(api.saveNotifyPrefs(uid, next));
  }, [uid, sync, device.notifyPrefs]);

  /** 기기가 만드는 알림(지원금 마감 임박 등). 선정·검수 결과 알림은 서버가 만든 것을 읽는다 */
  const notify = useCallback<DemoStore["notify"]>((event) => {
    const n = makeNotification(rulesRef.current, device.notifyPrefs, member.id, event, appNow());
    if (!n) return;
    presentLocalNotification(n).catch(() => {});
    setDevice((d) => ({ ...d, localNotifications: [n, ...d.localNotifications].slice(0, 50) }));
  }, [member.id, device.notifyPrefs]);

  const saveSubsidyProfile = useCallback<DemoStore["saveSubsidyProfile"]>((p) => setDevice((d) => ({ ...d, subsidyProfile: p })), []);

  const addInquiry = useCallback<DemoStore["addInquiry"]>(async (category, body) => {
    if (!uid) return needLogin();
    const text = body.trim();
    if (!text) return { ok: false, message: "내용을 적어 주세요." };
    const q: Inquiry = { id: api.newId(), memberId: uid, category, body: text, status: "open", createdAt: appNow() };
    const r = await api.addInquiry(uid, q);
    if (!r.ok) return r;
    setState((s) => ({ ...s, inquiries: [q, ...s.inquiries] }));
    return { ok: true, message: "문의를 남겼어요." };
  }, [uid, needLogin]);

  // 후기 기한 기기 알림 — 상태가 바뀔 때마다 다시 예약한다 (실패해도 조용히)
  useEffect(() => {
    if (!hydrated || !uid) return;
    syncReviewReminders(planReviewReminders(state.applications.filter((a) => a.memberId === uid), campaigns, state.reviews, rules)).catch(() => {});
  }, [hydrated, uid, state.applications, state.reviews, rules, campaigns]);

  // 맞춤 지원금 마감 임박 — 조건이 맞는 글마다 한 번
  useEffect(() => {
    if (!hydrated) return;
    const due = subsidyDueAlerts(content.articles, device.subsidyProfile, rules).filter((d) => !device.subsidyNotified.includes(d.article.id));
    if (due.length) {
      due.forEach((d) => notify({ kind: "subsidy_deadline", articleId: d.article.id, title: d.article.title, daysLeft: d.daysLeft }));
      setDevice((d) => ({ ...d, subsidyNotified: [...d.subsidyNotified, ...due.map((x) => x.article.id)] }));
    }
    if (device.notifyPrefs.subsidy) syncSubsidyReminders(planSubsidyReminders(content.articles, device.subsidyProfile, rules)).catch(() => {});
  }, [hydrated, content.articles, device.subsidyProfile, device.subsidyNotified, device.notifyPrefs.subsidy, rules, notify]);

  /** 운영 규칙은 관리자 화면(app_settings)에서만 바꾼다 */
  const setRuleOverride = useCallback<DemoStore["setRuleOverride"]>(() => {}, []);
  /** 기기에 둔 기록을 지우고 서버에서 다시 읽는다 (로그아웃·계정 삭제 뒤) */
  const reset = useCallback(() => {
    setDevice(DEVICE0);
    refresh().catch(() => {});
  }, [refresh]);

  const notifications = useMemo(
    () => [...device.localNotifications, ...state.notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [device.localNotifications, state.notifications],
  );
  const value: DemoStore = {
    ...state, notifications, notifyPrefs: device.notifyPrefs, subsidyProfile: device.subsidyProfile, subsidyNotified: device.subsidyNotified,
    hydrated, rules, setRuleOverride, member, now: appNow(), apply, cancelApplication, saveShipping, submitReview, decideReview, myInviteCode, redeemInvite, usedInviteCode, toggleSaved,
    savePost, deletePost, togglePostLike, addComment, deleteComment, toggleCommentLike, reportPost, saveJournal, deleteJournal, setJournalGoal, readNotification, readAllNotifications, setNotifyPref,
    notify, saveSubsidyProfile, addInquiry, rateBrand, reset,
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
