"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { adminLiveEnabled } from "@/lib/admin-live";
import { useStore } from "@/lib/store";

/** 접근 제어는 middleware(접속 키 쿠키)가 담당. 여기서는 스토어 역할을 운영자로 맞춘다. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const role = useStore((s) => s.role);
  const hydrated = useStore((s) => s.hydrated);
  const login = useStore((s) => s.login);
  useEffect(() => { if (hydrated && role !== "admin" && pathname !== "/admin7/login") login("admin"); }, [hydrated, role, pathname, login]);
  if (pathname === "/admin7/login") return <>{children}</>;
  const live = pathname.startsWith("/admin7/live");
  return (
    <div className="px-1 md:px-0 pb-16">
      {adminLiveEnabled && !live ? <p className="mt-4 rounded-lg bg-butter-soft text-warning text-[12px] font-semibold px-3 py-2">이 화면은 검토용 데모 데이터예요. 여기서 바꿔도 실제 회원에게 반영되지 않아요 — 실제 운영은 <a href="/admin7/live" className="underline">실서비스 운영</a>에서 해요.</p> : null}
      {children}
    </div>
  );
}
