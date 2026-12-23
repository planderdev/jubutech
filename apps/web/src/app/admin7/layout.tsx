"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { adminLiveEnabled } from "@/lib/admin-live";
import { useStore } from "@/lib/store";

/** 접근 제어는 middleware(접속 키 쿠키)가 담당. 여기서는 스토어 역할을 운영자로 맞춘다(데모 데이터 화면용). */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const role = useStore((s) => s.role);
  const hydrated = useStore((s) => s.hydrated);
  const login = useStore((s) => s.login);
  useEffect(() => { if (hydrated && role !== "admin" && pathname !== "/admin7/login") login("admin"); }, [hydrated, role, pathname, login]);
  const router = useRouter();
  const live = pathname.startsWith("/admin7/live");
  // 실서비스 운영이 켜진 배포에는 데모 계정·데모 데이터 화면을 두지 않는다 — 예전 주소로 들어오면 실제 운영 화면으로 보낸다
  const demoBlocked = adminLiveEnabled && !live && pathname !== "/admin7/login";
  useEffect(() => { if (demoBlocked) router.replace("/admin7/live"); }, [demoBlocked, router]);
  if (pathname === "/admin7/login") return <>{children}</>;
  if (demoBlocked) return null;
  return (
    <div className="px-1 md:px-0 pb-16">
      {children}
    </div>
  );
}
