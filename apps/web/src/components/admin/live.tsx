"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Notice, type NoticeState } from "@/components/ui/notice";
import { Tabs } from "@/components/ui/tabs";
import { adminLiveEnabled, getAdminSession, signInAdmin, signOutAdmin, type AdminSession, type Result } from "@/lib/admin-live";

const LIVE_TABS = [
  { key: "/admin7/live", label: "요약" },
  { key: "/admin7/live/applications", label: "응모 선정" },
  { key: "/admin7/live/reviews", label: "후기 검수" },
  { key: "/admin7/live/campaigns", label: "캠페인" },
  { key: "/admin7/live/community", label: "커뮤니티 검토" },
  { key: "/admin7/live/inquiries", label: "문의" },
  { key: "/admin7/live/members", label: "회원" },
];

const Ctx = createContext<AdminSession>({ status: "signed-out", uid: null, name: "" });
export const useAdminSession = () => useContext(Ctx);

/**
 * 실서비스 운영 화면의 문 — 관리자 계정(카카오 로그인 + `profiles.role = admin`)일 때만 안쪽을 그린다.
 * 화면을 숨기는 것은 편의일 뿐이고, 실제로 막는 것은 DB 의 RLS 다(관리자가 아니면 목록이 비고 저장이 거절된다).
 */
export function LiveGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  useEffect(() => {
    if (!adminLiveEnabled) return;
    let alive = true;
    getAdminSession().then((s) => { if (alive) setSession(s); }).catch(() => { if (alive) setSession({ status: "signed-out", uid: null, name: "" }); });
    return () => { alive = false; };
  }, []);

  if (!adminLiveEnabled) return <Panel title="실서비스 운영이 꺼져 있어요" text="이 배포에는 실제 DB 연결(NEXT_PUBLIC_ADMIN_LIVE, Supabase 주소·공개 키)이 설정되지 않았어요. 다른 관리자 메뉴는 브라우저 안 데모 데이터입니다." />;
  if (!session) return <Panel title="확인하는 중…" text="관리자 계정을 확인하고 있어요." />;
  if (session.status === "signed-out")
    return (
      <Panel title="관리자 계정으로 로그인" text="실제 회원 데이터는 관리자 권한이 있는 카카오 계정으로 로그인해야 볼 수 있어요.">
        <Button variant="ink" onClick={async () => { const r = await signInAdmin(); if (!r.ok) setNotice({ ok: false, text: r.message }); }}>카카오로 로그인</Button>
        <Notice notice={notice} className="mt-3" />
      </Panel>
    );
  if (session.status === "not-admin")
    return (
      <Panel title="관리자 권한이 없는 계정이에요" text={`${session.name || "이 계정"}은(는) 일반 회원이에요. 운영 책임자에게 관리자 권한을 요청해 주세요.`}>
        <Button variant="secondary" onClick={async () => { await signOutAdmin(); location.reload(); }}>다른 계정으로 로그인</Button>
      </Panel>
    );
  return (
    <Ctx.Provider value={session}>
      <div className="pt-4 flex items-center justify-between gap-3">
        <p className="text-[12px] text-ink-3">실서비스 운영 · <span className="font-semibold text-ink">{session.name || "관리자"}</span> · 여기서 바꾸면 실제 회원에게 반영돼요</p>
        <Button size="sm" variant="ghost" onClick={async () => { await signOutAdmin(); location.reload(); }}>계정 로그아웃</Button>
      </div>
      <Tabs className="mt-2" active={pathname} items={LIVE_TABS.map((t) => ({ ...t, href: t.key }))} />
      {children}
    </Ctx.Provider>
  );
}

function Panel({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-md mx-auto mt-16 bg-paper rounded-2xl shadow-card p-7 text-center">
      <h1 className="display text-[20px]">{title}</h1>
      <p className="mt-2 text-[13px] text-ink-2">{text}</p>
      {children ? <div className="mt-5">{children}</div> : null}
    </div>
  );
}

/** 목록 불러오기 + 다시 읽기. `loader` 는 모듈 함수(참조가 바뀌지 않는 것)를 넘긴다 */
export function useLoad<T>(loader: () => Promise<T>, initial: T) {
  const [data, setData] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await loader()); setError(""); } catch { setError("불러오지 못했어요. 새로고침해 주세요."); } finally { setLoading(false); }
  }, [loader]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, loading, error, reload };
}

/** 저장 → 결과 알림 → 다시 읽기 */
export function useAct(reload: () => Promise<void>) {
  const [notice, setNotice] = useState<NoticeState>(null);
  const [busy, setBusy] = useState(false);
  const act = useCallback(async (p: () => Promise<Result>) => {
    setBusy(true);
    let r: Result;
    try { r = await p(); } catch { r = { ok: false, message: "연결이 불안정해요. 잠시 뒤 다시 해 주세요." }; }
    setNotice({ ok: r.ok, text: r.message });
    await reload();
    setBusy(false);
    return r;
  }, [reload]);
  return { act, notice, busy };
}

export function LoadState({ loading, error }: { loading: boolean; error: string }) {
  if (error) return <p className="my-3 text-[13px] text-red">{error}</p>;
  if (loading) return <p className="my-3 text-[13px] text-ink-3">불러오는 중…</p>;
  return null;
}
