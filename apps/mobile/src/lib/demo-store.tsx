import "@/lib/clock";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { appNow, DEFAULT_NOTIFY_PREFS, EMPTY_SUBSIDY_PROFILE, DEMO_APPLICATIONS, DEMO_BRAND_RATINGS, DEMO_COMMENTS, DEMO_INVITE_CODES, DEMO_JOURNALS, DEMO_JOURNAL_GOALS, DEMO_MEMBERS, DEMO_MODERATION_WORDS, DEMO_NOTIFICATIONS, DEMO_POINTS, DEMO_POSTS, DEMO_REPORTS, DEMO_REVIEWS, DEMO_SAVED, DEMO_TRUST_EVENTS, REDEEM_MESSAGE, applyBlockedUntil, campaignGradeGate, canRateBrand, demoApplication, demoCampaignState, ensureInviteCode, hasTrustEvent, makeNotification, makeTrustEvent, moderateText, moderationMessage, moderationNote, redeemInviteCode, resolveRules, shouldAutoHide, subsidyDueAlerts, trustScore, TRUST_GRADE_LABEL, type CommunityTopic, type DemoApplication, type DemoJournal, type JournalInput, type DemoCampaign, type DemoComment, type DemoMember, type DemoNotification, type DemoPoint, type DemoPost, type DemoReport, type Inquiry, type InquiryCategory, type AppRules, type BrandRating, type InviteCode, type NotifyEvent, type NotifyPrefs, type Review, type SubsidyProfile, type RuleKey, type ReviewCheck, type ReviewStatus, type TrustEvent } from "@jubutech/shared";
import { useContent } from "@/lib/content";
import { LiveProvider } from "@/lib/live-store";
import { StoreContext } from "@/lib/store-context";
import { authEnabled } from "@/lib/supabase";
import { presentLocalNotification } from "@/lib/push";
import { planReviewReminders, planSubsidyReminders, syncReviewReminders, syncSubsidyReminders } from "@/lib/reminders";

/**
 * 모바일 데모 상태 — PHP `DemoRepository`(세션 저장)의 역할. 로그인을 켜지 않은 검토용 빌드에서만 쓴다.
 * 로그인이 켜진 빌드는 같은 인터페이스(`DemoStore`)를 `live-store.tsx` 가 Supabase 로 채운다 — 화면은 둘을 구분하지 않고 `useDemo()` 만 쓴다.
 * 회원은 서연맘(m1) 고정. 응모·저장 변경분만 AsyncStorage 에 두고, 나머지는 `DEMO_*` 픽스처를 그대로 읽는다.
 */
/** v2 (2026-12-22): 시계를 실제 시각으로 바꾸면서 올림 — v1 저장본은 10월 날짜라 오늘 기준 화면과 섞이지 않게 버린다 */
const STORAGE_KEY = "jubutech.demo.v2";

export interface Persisted {
  applications: DemoApplication[];
  reviews: Review[];
  /** 1-3 지갑 내역 (원 = P). 후기 승인 시 `reward.reviewAmount` 가 여기 쌓인다 */
  points: DemoPoint[];
  saved: string[];
  /** 2-3 초대 코드 (내 코드 + 데모 회원 코드). 사용 기록은 `uses` 에 */
  inviteCodes: InviteCode[];
  /** 1-2 생활력 변동 이력 — 사용자에게는 `rules.trust.visibleToUsers` 일 때만 보인다 */
  trustEvents: TrustEvent[];
  /** 커뮤니티 (2단계 W1) */
  posts: DemoPost[];
  comments: DemoComment[];
  reports: DemoReport[];
  /** 매매일지 (2단계 W3) — 나만 본다 */
  journals: DemoJournal[];
  /** 월(YYYY-MM)별 기록 목표 일수 */
  journalGoals: Record<string, number>;
  /** 운영 규칙 덮어쓰기 — 1단계 W8(Supabase) 뒤에는 `app_settings` 를 읽는 자리. 지금은 기기 안 검토용 */
  ruleOverrides: Partial<Record<RuleKey, unknown>>;
  /** 1-2 상호 평가 — 내가 쓴 평가 + 다른 회원 시드 */
  brandRatings: BrandRating[];
  /** 알림함 (2단계 W10) — 서버 푸시 전까지 앱 안 이벤트가 여기 쌓인다 */
  notifications: DemoNotification[];
  notifyPrefs: NotifyPrefs;
  /** 2-5 맞춤 지원금 세 질문 — 이 기기에만 저장 */
  subsidyProfile: SubsidyProfile;
  /** 이미 알린 지원금 글 — 같은 글을 두 번 알리지 않는다 */
  subsidyNotified: string[];
  /** 문의 — 1단계 W8(Supabase) 뒤 `inquiries` 로 운영자에게 */
  inquiries: Inquiry[];
}

export interface ReviewInput {
  url: string;
  content: string;
  photoCount: number;
  check: ReviewCheck;
}

export interface ApplyInput {
  campaignId: string;
  nickname: string;
  contact: string;
  channelUrl: string;
  reason: string;
  extra: string[];
  optionalConsent: boolean;
}

/** 실제 회원 모드에서는 서버 응답을 기다려야 하는 동작 — 화면은 `await` 로 받는다(데모 모드는 바로 돌려준다) */
export type MaybeAsync<T> = T | Promise<T>;

export interface DemoStore extends Persisted {
  hydrated: boolean;
  rules: AppRules;
  setRuleOverride: (key: RuleKey, value: unknown) => void;
  member: DemoMember;
  now: string;
  /** PHP actions.php `apply` — 검증은 화면에서 끝내고 여기서는 중복·모집 상태만 다시 본다 */
  apply: (c: DemoCampaign, input: ApplyInput) => MaybeAsync<{ ok: true; id: string } | { ok: false; message: string }>;
  cancelApplication: (id: string) => MaybeAsync<{ ok: boolean; message: string }>;
  saveShipping: (id: string, shipping: { recipient: string; address: string }) => void;
  /** PHP actions.php `submit_review` — 선정 건만, 승인·반려 뒤에는 불가. 보완 요청이면 같은 레코드를 pending 으로 되돌린다 */
  submitReview: (applicationId: string, input: ReviewInput) => MaybeAsync<{ ok: true; id: string; message: string } | { ok: false; message: string }>;
  /** PHP `admin_review` 의 자리 — 관리자(admin7)가 할 일을 데모 확인용으로 기기에서 흉내 낸다 */
  decideReview: (reviewId: string, status: ReviewStatus, feedback?: string) => void;
  /** 내 초대 코드 (없으면 만들어 저장) */
  myInviteCode: () => InviteCode;
  /** 초대 코드 입력 — 양쪽 보너스는 `rules.invite.bonus` 에 따라 W5(생활력)/선정(우선권)에서 반영 */
  redeemInvite: (input: string) => MaybeAsync<{ ok: boolean; message: string }>;
  /** 내가 쓴 초대 코드 */
  usedInviteCode: () => InviteCode | undefined;
  toggleSaved: (articleId: string) => void;
  /** PHP actions.php `save_post` — id 가 있으면 수정 */
  savePost: (input: { id?: string; topic: CommunityTopic; title: string; body: string; sourceJournalId?: string | null }) => MaybeAsync<{ ok: true; id: string; message: string } | { ok: false; message: string }>;
  deletePost: (id: string) => void;
  togglePostLike: (id: string) => void;
  addComment: (postId: string, body: string) => MaybeAsync<{ ok: boolean; message: string }>;
  deleteComment: (id: string) => void;
  /** "도움됐어요" — 처음 받을 때 작성자에게 생활력 `comment_liked` */
  toggleCommentLike: (id: string) => void;
  reportPost: (postId: string, reason: string) => MaybeAsync<{ ok: boolean; message: string }>;
  /** PHP actions.php `save_journal` — 검증은 화면에서 `validateJournal` 로 끝낸다 */
  saveJournal: (input: { id?: string; input: JournalInput; draft: boolean }) => { id: string };
  deleteJournal: (id: string) => void;
  setJournalGoal: (month: string, days: number) => void;
  readNotification: (id: string) => void;
  readAllNotifications: () => void;
  setNotifyPref: (category: keyof NotifyPrefs, on: boolean) => void;
  /** 이벤트 → 알림함 + 기기 알림 */
  notify: (event: NotifyEvent) => void;
  saveSubsidyProfile: (profile: SubsidyProfile) => void;
  addInquiry: (category: InquiryCategory, body: string) => MaybeAsync<{ ok: boolean; message: string }>;
  rateBrand: (input: { applicationId: string; stars: number; shippedOnTime: BrandRating["shippedOnTime"]; matchedGuide: BrandRating["matchedGuide"]; comment: string }) => MaybeAsync<{ ok: boolean; message: string }>;
  reset: () => void;
}

const seed = (): Persisted => ({ applications: DEMO_APPLICATIONS, reviews: DEMO_REVIEWS, points: DEMO_POINTS, saved: DEMO_SAVED[DEMO_MEMBERS[0].id] ?? [], inviteCodes: DEMO_INVITE_CODES, trustEvents: DEMO_TRUST_EVENTS, posts: DEMO_POSTS, comments: DEMO_COMMENTS, reports: DEMO_REPORTS, journals: DEMO_JOURNALS, journalGoals: DEMO_JOURNAL_GOALS[DEMO_MEMBERS[0].id] ?? {}, ruleOverrides: {}, brandRatings: DEMO_BRAND_RATINGS, notifications: DEMO_NOTIFICATIONS, notifyPrefs: DEFAULT_NOTIFY_PREFS, subsidyProfile: EMPTY_SUBSIDY_PROFILE, subsidyNotified: [], inquiries: [] });

const Ctx = StoreContext;

/** 로그인이 켜진 빌드(`EXPO_PUBLIC_AUTH_ENABLED=1`)는 실제 회원 저장소(`live-store.tsx`), 아니면 기기 안 데모 저장소 */
export function DemoProvider({ children }: { children: ReactNode }) {
  return authEnabled ? <LiveProvider>{children}</LiveProvider> : <LocalDemoProvider>{children}</LocalDemoProvider>;
}

function LocalDemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(seed);
  const [hydrated, setHydrated] = useState(false);
  const skipPersist = useRef(true);
  const member = DEMO_MEMBERS[0];
  const content = useContent();
  /** 운영 규칙: 기본값 ← app_settings(DB, admin7 에서 바꾼 값) ← 이 기기의 검토용 덮어쓰기 */
  const rules = useMemo(
    () => resolveRules([...(content.ruleRows ?? []), ...Object.entries(state.ruleOverrides).map(([key, value]) => ({ key, value }))]),
    [content.ruleRows, state.ruleOverrides],
  );
  const campaigns = content.campaigns;
  const rulesRef = useRef(rules);
  rulesRef.current = rules;

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!alive) return;
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<Persisted>;
          setState({ ...seed(), ...parsed }); // 저장본에 없는 새 키는 시드값
        }
      })
      .catch(() => {})
      .finally(() => alive && setHydrated(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (skipPersist.current) {
      skipPersist.current = false;
      return;
    }
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
  }, [state, hydrated]);

  const apply = useCallback<DemoStore["apply"]>(
    (c, input) => {
      if (demoCampaignState(c, appNow()) !== "open") return { ok: false, message: "현재 응모할 수 없는 캠페인이에요." };
      // 1-2: 후기 기한 초과 뒤 `penalty.lateBlockDays` 동안 응모 제한
      const blocked = applyBlockedUntil(state.trustEvents, rulesRef.current, member.id, appNow());
      if (blocked) return { ok: false, message: `후기 기한을 넘긴 적이 있어 ${new Date(blocked).getMonth() + 1}월 ${new Date(blocked).getDate()}일까지 응모할 수 없어요.` };
      // 1-2: 고가 체험 등급 제한 — 노출을 켠 뒤에만
      const gate = campaignGradeGate(c, trustScore(state.trustEvents, member.id), rulesRef.current);
      if (gate) return { ok: false, message: `이 체험은 ${rulesRef.current.trust.name} '${TRUST_GRADE_LABEL[gate]}' 등급부터 응모할 수 있어요.` };
      const already = demoApplication(member.id, c.id, state.applications);
      if (already) return { ok: false, message: "이미 응모한 캠페인이에요." };
      const id = `a${Date.now().toString(36)}`;
      const next: DemoApplication = {
        id,
        campaignId: c.id,
        memberId: member.id,
        answers: { nickname: input.nickname.trim(), contact: input.contact.trim(), channelUrl: input.channelUrl.trim(), reason: input.reason.trim(), extra: input.extra.map((v) => v.trim()) },
        consentRecords: { required: true, optional: input.optionalConsent, version: "review-draft-1" },
        selectionStatus: "applied",
        appliedAt: appNow(),
        shipping: null,
      };
      setState((s) => ({ ...s, applications: [next, ...s.applications] }));
      return { ok: true, id };
    },
    [member.id, state.applications, state.trustEvents],
  );

  const cancelApplication = useCallback<DemoStore["cancelApplication"]>(
    (id) => {
      const a = state.applications.find((x) => x.id === id);
      if (!a || a.selectionStatus !== "applied") return { ok: false, message: "모집 중인 신청 완료 건만 취소할 수 있어요." };
      setState((s) => ({ ...s, applications: s.applications.map((x) => (x.id === id ? { ...x, selectionStatus: "cancelled" } : x)) }));
      return { ok: true, message: "응모를 취소했어요." };
    },
    [state.applications],
  );

  const saveShipping = useCallback<DemoStore["saveShipping"]>((id, shipping) => {
    setState((s) => ({ ...s, applications: s.applications.map((x) => (x.id === id ? { ...x, shipping: { recipient: shipping.recipient.trim(), address: shipping.address.trim() } } : x)) }));
  }, []);

  const submitReview = useCallback<DemoStore["submitReview"]>(
    (applicationId, input) => {
      const a = state.applications.find((x) => x.id === applicationId && x.memberId === member.id);
      const r = state.reviews.find((x) => x.applicationId === applicationId);
      if (!a || a.selectionStatus !== "selected" || (r && (r.status === "approved" || r.status === "rejected"))) return { ok: false, message: "후기 제출 대상이 아니에요." };
      const url = input.url.trim();
      const content = input.content.trim();
      if (r && r.status === "pending" && (r.url ?? "") === url && (r.content ?? "") === content) return { ok: false, message: "이미 제출한 후기예요. 검토 결과를 기다려 주세요." };
      const submittedAt = new Date().toISOString();
      const next: Review = { id: r?.id ?? `r${Date.now().toString(36)}`, applicationId, url: url || undefined, content: content || undefined, photoCount: input.photoCount, check: input.check, status: "pending", feedback: undefined, submittedAt };
      setState((s) => ({ ...s, reviews: r ? s.reviews.map((x) => (x.id === r.id ? next : x)) : [next, ...s.reviews] }));
      return { ok: true, id: next.id, message: "후기를 제출했어요. 검토 결과를 기다려 주세요." };
    },
    [member.id, state.applications, state.reviews],
  );

  const notify = useCallback<DemoStore["notify"]>((event) => {
    const n = makeNotification(rulesRef.current, state.notifyPrefs, member.id, event, appNow());
    if (!n) return;
    presentLocalNotification(n).catch(() => {});
    setState((s) => ({ ...s, notifications: [n, ...s.notifications] }));
  }, [member.id, state.notifyPrefs]);

  const decideReview = useCallback<DemoStore["decideReview"]>((reviewId, status, feedback) => {
    // 검수 결과 알림 — 운영에서는 서버(관리자·광고주 저장 시점)가 보낸다
    const target = state.reviews.find((x) => x.id === reviewId);
    const targetApp = target ? state.applications.find((x) => x.id === target.applicationId) : undefined;
    const brand = targetApp ? campaigns.find((x) => x.id === targetApp.campaignId)?.brand ?? "체험단" : "체험단";
    if (targetApp && status === "approved") notify({ kind: "review_approved", applicationId: targetApp.id, brand, amount: rulesRef.current.reward.reviewAmount });
    if (targetApp && status === "revision") notify({ kind: "review_revision", applicationId: targetApp.id, brand, feedback });
    if (targetApp && status === "rejected") notify({ kind: "review_rejected", applicationId: targetApp.id, brand, feedback });
    setState((s) => {
      const reviews = s.reviews.map((x) => (x.id === reviewId ? { ...x, status, feedback: feedback?.trim() || undefined, reviewedAt: new Date().toISOString(), reviewedBy: "demo" } : x));
      const r = reviews.find((x) => x.id === reviewId);
      let points = s.points;
      let trustEvents = s.trustEvents;
      // 1-2: 승인 = 생활력 `reviewApproved` (후기당 한 번)
      if (r && status === "approved" && !hasTrustEvent(s.trustEvents, "review_approved", "review", r.id)) {
        const a0 = s.applications.find((x) => x.id === r.applicationId);
        trustEvents = [makeTrustEvent(rulesRef.current, "review_approved", a0?.memberId ?? member.id, appNow(), { refType: "review", refId: r.id, note: "후기 승인" }), ...trustEvents];
      }
      // 1-3: 후기 승인 1건 = `reward.reviewAmount` 적립 (같은 후기에 두 번 쌓지 않는다) + 받은 제품 가치를 따로 기록
      if (r && status === "approved" && !s.points.some((p) => p.refType === "review" && p.refId === r.id)) {
        const a = s.applications.find((x) => x.id === r.applicationId);
        const c = a ? campaigns.find((x) => x.id === a.campaignId) : undefined;
        const createdAt = appNow(); // 앱 시계 기준 — 지갑의 "오늘 번 돈" 과 맞춘다 (apply 의 appliedAt 과 같은 규칙)
        points = [{ id: `pt${Date.now().toString(36)}`, memberId: a?.memberId ?? member.id, amount: rulesRef.current.reward.reviewAmount, kind: "review", reason: `후기 리워드 · ${c?.brand ?? "체험단"}`, refType: "review", refId: r.id, createdAt }, ...points];
        if (c && c.benefitValue && c.benefitValue > 0 && !s.points.some((p) => p.refType === "campaign" && p.refId === c.id && p.memberId === (a?.memberId ?? member.id)))
          points = [{ id: `pv${Date.now().toString(36)}`, memberId: a?.memberId ?? member.id, amount: c.benefitValue, kind: "product_value", reason: `받은 제품 · ${c.benefit}`, refType: "campaign", refId: c.id, createdAt }, ...points];
      }
      return { ...s, reviews, points, trustEvents };
    });
  }, [member.id, notify, state.applications, state.reviews, campaigns]);

  const myInviteCode = useCallback<DemoStore["myInviteCode"]>(() => {
    const r = ensureInviteCode(state.inviteCodes, member.id, appNow());
    if (r.created) setState((s) => ({ ...s, inviteCodes: ensureInviteCode(s.inviteCodes, member.id, appNow()).codes }));
    return r.code;
  }, [state.inviteCodes, member.id]);

  const redeemInvite = useCallback<DemoStore["redeemInvite"]>(
    (input) => {
      const r = redeemInviteCode(state.inviteCodes, input, member.id, appNow());
      if (!r.ok) return { ok: false, message: REDEEM_MESSAGE[r.reason] };
      setState((s) => {
        let trustEvents = s.trustEvents;
        if (rulesRef.current.invite.bonus === "trust")
          trustEvents = [
            makeTrustEvent(rulesRef.current, "invite_bonus", member.id, appNow(), { refType: "invite", refId: r.code.code, note: "초대받아 가입" }),
            makeTrustEvent(rulesRef.current, "invite_bonus", r.code.ownerId, appNow(), { refType: "invite", refId: r.code.code, note: `${member.nickname} 초대` }),
            ...trustEvents,
          ];
        return { ...s, inviteCodes: r.codes, trustEvents };
      });
      return { ok: true, message: `${r.code.code} 적용! 가입 보너스는 첫 체험단 응모 때 반영돼요.` };
    },
    [state.inviteCodes, member.id],
  );

  const usedInviteCode = useCallback<DemoStore["usedInviteCode"]>(() => state.inviteCodes.find((c) => c.uses.some((u) => u.userId === member.id)), [state.inviteCodes, member.id]);

  // 후기 기한 로컬 알림 — 상태가 바뀔 때마다 우리 알림을 다시 예약한다 (실패해도 조용히)
  useEffect(() => {
    if (!hydrated) return;
    const mine = state.applications.filter((a) => a.memberId === member.id);
    syncReviewReminders(planReviewReminders(mine, campaigns, state.reviews, rules)).catch(() => {});
  }, [hydrated, state.applications, state.reviews, member.id, rules, campaigns]);

  const toggleSaved = useCallback<DemoStore["toggleSaved"]>((articleId) => {
    setState((s) => ({ ...s, saved: s.saved.includes(articleId) ? s.saved.filter((x) => x !== articleId) : [...s.saved, articleId] }));
  }, []);

  const savePost = useCallback<DemoStore["savePost"]>(
    (input) => {
      const title = input.title.trim();
      const body = input.body.trim();
      if (!title) return { ok: false, message: "제목을 적어 주세요." };
      if (!body) return { ok: false, message: "내용을 적어 주세요." };
      const old = input.id ? state.posts.find((p) => p.id === input.id && p.memberId === member.id) : undefined;
      if (input.id && !old) return { ok: false, message: "수정할 수 없는 글이에요." };
      const id = old?.id ?? `p${Date.now().toString(36)}`;
      // 2-4: 금칙어·홍보 링크·주식 권유 — 1단계 W8(Supabase) 뒤에는 사전을 서버에서 읽고 판단도 서버에서 한 번 더 한다
      const verdict = moderateText({ title, body, topic: input.topic }, DEMO_MODERATION_WORDS, rulesRef.current);
      const status = verdict.action === "publish" ? "published" : verdict.action === "review" ? "review" : "hidden";
      const moderation = moderationNote(verdict);
      const next: DemoPost = old ? { ...old, topic: input.topic, title, body, status, moderationNote: moderation } : { id, memberId: member.id, topic: input.topic, title, body, status, moderationNote: moderation, createdAt: appNow(), likes: [], sourceJournalId: input.sourceJournalId ?? null };
      setState((s) => ({ ...s, posts: old ? s.posts.map((p) => (p.id === id ? next : p)) : [next, ...s.posts] }));
      return { ok: true, id, message: moderationMessage(verdict) };
    },
    [state.posts, member.id],
  );

  const deletePost = useCallback<DemoStore["deletePost"]>((id) => {
    setState((s) => ({ ...s, posts: s.posts.map((p) => (p.id === id && p.memberId === member.id ? { ...p, status: "deleted" } : p)) }));
  }, [member.id]);

  const togglePostLike = useCallback<DemoStore["togglePostLike"]>((id) => {
    setState((s) => ({ ...s, posts: s.posts.map((p) => (p.id === id ? { ...p, likes: p.likes.includes(member.id) ? p.likes.filter((x) => x !== member.id) : [...p.likes, member.id] } : p)) }));
  }, [member.id]);

  const addComment = useCallback<DemoStore["addComment"]>((postId, body) => {
    const text = body.trim();
    if (!text) return { ok: false, message: "댓글 내용을 적어 주세요." };
    if (moderateText({ body: text }, DEMO_MODERATION_WORDS, rulesRef.current).action !== "publish") return { ok: false, message: "운영 정책에 맞지 않는 표현이 있어 남길 수 없어요." };
    setState((s) => ({ ...s, comments: [...s.comments, { id: `cm${Date.now().toString(36)}`, postId, memberId: member.id, body: text, status: "published", createdAt: appNow(), likes: [] }] }));
    return { ok: true, message: "댓글을 남겼어요." };
  }, [member.id]);

  const deleteComment = useCallback<DemoStore["deleteComment"]>((id) => {
    setState((s) => ({ ...s, comments: s.comments.map((c) => (c.id === id && c.memberId === member.id ? { ...c, status: "deleted" } : c)) }));
  }, [member.id]);

  const toggleCommentLike = useCallback<DemoStore["toggleCommentLike"]>((id) => {
    setState((s) => {
      const c = s.comments.find((x) => x.id === id);
      if (!c || c.memberId === member.id) return s;
      const on = !c.likes.includes(member.id);
      const comments = s.comments.map((x) => (x.id === id ? { ...x, likes: on ? [...x.likes, member.id] : x.likes.filter((m) => m !== member.id) } : x));
      // 1-2: 답글 좋아요 = 생활력 조금 (좋아요를 누른 사람·댓글마다 한 번)
      const refId = `${id}:${member.id}`;
      const trustEvents = on && !hasTrustEvent(s.trustEvents, "comment_liked", "comment", refId) ? [makeTrustEvent(rulesRef.current, "comment_liked", c.memberId, appNow(), { refType: "comment", refId, note: "도움된 답글" }), ...s.trustEvents] : s.trustEvents;
      return { ...s, comments, trustEvents };
    });
  }, [member.id]);

  const reportPost = useCallback<DemoStore["reportPost"]>((postId, reason) => {
    const text = reason.trim();
    if (!text) return { ok: false, message: "신고 사유를 적어 주세요." };
    if (state.reports.some((r) => r.target === "post" && r.targetId === postId && r.reporterId === member.id)) return { ok: false, message: "이미 신고한 글이에요. 운영팀이 확인하고 있어요." };
    const report: DemoReport = { id: `rp${Date.now().toString(36)}`, target: "post", targetId: postId, reporterId: member.id, reason: text, status: "open", createdAt: appNow() };
    const reports = [report, ...state.reports];
    // 2-4: 서로 다른 신고자 `report.autoHideCount` 명 → 우선 숨기고 검토 목록으로, 작성자 생활력 `post_hidden`
    const autoHide = shouldAutoHide(reports, "post", postId, rulesRef.current);
    setState((s) => {
      const post = s.posts.find((p) => p.id === postId);
      if (!autoHide || !post || post.status !== "published") return { ...s, reports: [report, ...s.reports] };
      return {
        ...s,
        reports: [{ ...report, triggeredAutoHide: true }, ...s.reports],
        posts: s.posts.map((p) => (p.id === postId ? { ...p, status: "hidden", moderationNote: `신고 ${rulesRef.current.report.autoHideCount}명 누적` } : p)),
        trustEvents: hasTrustEvent(s.trustEvents, "post_hidden", "post", postId) ? s.trustEvents : [makeTrustEvent(rulesRef.current, "post_hidden", post.memberId, appNow(), { refType: "post", refId: postId, note: "신고 누적 숨김" }), ...s.trustEvents],
      };
    });
    return { ok: true, message: autoHide ? "신고가 쌓여 글을 우선 가렸어요. 운영팀이 확인할게요." : "신고를 접수했어요. 운영팀이 확인할게요." };
  }, [state.reports, member.id]);

  const saveJournal = useCallback<DemoStore["saveJournal"]>(({ id, input, draft }) => {
    const num = (v: string) => Number(v || 0);
    const newId = id ?? `j${Date.now().toString(36)}`;
    const next: DemoJournal = { ...input, id: newId, memberId: member.id, market: "KR", tradeDate: input.tradeDate || appNow().slice(0, 10), stockName: input.stockName.trim(), symbol: input.symbol.trim(), unitPrice: num(input.unitPrice), quantity: num(input.quantity), fee: num(input.fee), tax: num(input.tax), targetPrice: num(input.targetPrice), stopLossPrice: num(input.stopLossPrice), checklistTemplateVersion: 1, draftStatus: draft ? "draft" : "complete" };
    setState((s) => ({ ...s, journals: s.journals.some((j) => j.id === newId) ? s.journals.map((j) => (j.id === newId ? next : j)) : [next, ...s.journals] }));
    return { id: newId };
  }, [member.id]);

  const deleteJournal = useCallback<DemoStore["deleteJournal"]>((id) => {
    setState((s) => ({ ...s, journals: s.journals.filter((j) => !(j.id === id && j.memberId === member.id)) }));
  }, [member.id]);

  const setJournalGoal = useCallback<DemoStore["setJournalGoal"]>((month, days) => {
    setState((s) => ({ ...s, journalGoals: { ...s.journalGoals, [month]: days } }));
  }, []);

  const readNotification = useCallback<DemoStore["readNotification"]>((id) => {
    setState((s) => ({ ...s, notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
  }, []);
  const readAllNotifications = useCallback(() => {
    setState((s) => ({ ...s, notifications: s.notifications.map((n) => (n.memberId === member.id ? { ...n, read: true } : n)) }));
  }, [member.id]);
  const setNotifyPref = useCallback<DemoStore["setNotifyPref"]>((category, on) => {
    setState((s) => ({ ...s, notifyPrefs: { ...s.notifyPrefs, [category]: on } }));
  }, []);

  const saveSubsidyProfile = useCallback<DemoStore["saveSubsidyProfile"]>((profile) => {
    setState((s) => ({ ...s, subsidyProfile: profile }));
  }, []);

  // 2-5 마감 임박 알림 — 조건이 맞는 글마다 한 번. 예약 알림(마감 N일 전 09:00)은 `reminders.ts`
  useEffect(() => {
    if (!hydrated) return;
    const articles = content.articles;
    const due = subsidyDueAlerts(articles, state.subsidyProfile, rules).filter((d) => !state.subsidyNotified.includes(d.article.id));
    if (due.length) {
      due.forEach((d) => notify({ kind: "subsidy_deadline", articleId: d.article.id, title: d.article.title, daysLeft: d.daysLeft }));
      setState((s) => ({ ...s, subsidyNotified: [...s.subsidyNotified, ...due.map((d) => d.article.id)] }));
    }
    if (state.notifyPrefs.subsidy) syncSubsidyReminders(planSubsidyReminders(articles, state.subsidyProfile, rules)).catch(() => {});
  }, [hydrated, content.articles, state.subsidyProfile, state.subsidyNotified, state.notifyPrefs.subsidy, rules, notify]);

  const addInquiry = useCallback<DemoStore["addInquiry"]>((category, body) => {
    const text = body.trim();
    if (!text) return { ok: false, message: "내용을 적어 주세요." };
    setState((s) => ({ ...s, inquiries: [{ id: `q${Date.now().toString(36)}`, memberId: member.id, category, body: text, status: "open", createdAt: appNow() }, ...s.inquiries] }));
    return { ok: true, message: "문의를 남겼어요." };
  }, [member.id]);

  const rateBrand = useCallback<DemoStore["rateBrand"]>((input) => {
    const a = state.applications.find((x) => x.id === input.applicationId && x.memberId === member.id);
    const r = state.reviews.find((x) => x.applicationId === input.applicationId);
    const c = a ? campaigns.find((x) => x.id === a.campaignId) : undefined;
    if (!a || !c || !canRateBrand(a, r, state.brandRatings)) return { ok: false, message: "평가할 수 있는 체험이 아니에요." };
    if (input.stars < 1 || input.stars > 5) return { ok: false, message: "별점을 골라 주세요." };
    const row: BrandRating = { id: `br${Date.now().toString(36)}`, applicationId: a.id, campaignId: c.id, brand: c.brand, memberId: member.id, stars: input.stars, shippedOnTime: input.shippedOnTime, matchedGuide: input.matchedGuide, comment: input.comment.trim() || undefined, status: "visible", createdAt: appNow() };
    setState((s) => ({ ...s, brandRatings: [row, ...s.brandRatings] }));
    return { ok: true, message: "평가를 남겼어요. 고마워요!" };
  }, [state.applications, state.reviews, state.brandRatings, member.id, campaigns]);

  const setRuleOverride = useCallback<DemoStore["setRuleOverride"]>((key, value) => {
    setState((s) => ({ ...s, ruleOverrides: { ...s.ruleOverrides, [key]: value } }));
  }, []);

  const reset = useCallback(() => {
    setState(seed());
    AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  }, []);

  const value = useMemo<DemoStore>(
    () => ({ ...state, hydrated, rules, setRuleOverride, member, now: appNow(), apply, cancelApplication, saveShipping, submitReview, decideReview, myInviteCode, redeemInvite, usedInviteCode, toggleSaved, savePost, deletePost, togglePostLike, addComment, deleteComment, toggleCommentLike, reportPost, saveJournal, deleteJournal, setJournalGoal, readNotification, readAllNotifications, setNotifyPref, notify, saveSubsidyProfile, addInquiry, rateBrand, reset }),
    [state, hydrated, rules, setRuleOverride, member, apply, cancelApplication, saveShipping, submitReview, decideReview, myInviteCode, redeemInvite, usedInviteCode, toggleSaved, savePost, deletePost, togglePostLike, addComment, deleteComment, toggleCommentLike, reportPost, saveJournal, deleteJournal, setJournalGoal, readNotification, readAllNotifications, setNotifyPref, notify, saveSubsidyProfile, addInquiry, rateBrand, reset],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDemo(): DemoStore {
  const v = useContext(Ctx);
  if (!v) throw new Error("DemoProvider 안에서만 useDemo 를 쓸 수 있어요");
  return v;
}

/** 현재 운영 규칙 (코드 기본값 + 덮어쓰기) */
export function useRules(): AppRules {
  return useDemo().rules;
}

/** 내 응모 (취소 포함, 최신순) */
export function useMyApplications(): DemoApplication[] {
  const { applications, member } = useDemo();
  return useMemo(() => applications.filter((a) => a.memberId === member.id).sort((a, b) => b.appliedAt.localeCompare(a.appliedAt)), [applications, member.id]);
}
