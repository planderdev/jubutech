"use client";
import { AdminHeader, AdminTable } from "@/components/admin/admin-ui";
import { LoadState, useAct, useAdminSession, useLoad } from "@/components/admin/live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { loadMembers, setMemberStatus, type MemberLive } from "@/lib/admin-live";
import { fmtNum } from "@/lib/utils";

const NONE: MemberLive[] = [];
const ROLE: Record<string, string> = { member: "회원", advertiser: "광고주", admin: "관리자" };

/** 회원 — 가입한 계정 목록과 이용 정지. 정지된 회원은 응모·글쓰기·댓글을 할 수 없다(DB 가 막는다). 관리자 권한 변경은 여기서 하지 않는다 */
export default function LiveMembers() {
  const me = useAdminSession();
  const { data, loading, error, reload } = useLoad(loadMembers, NONE);
  const { act, notice, busy } = useAct(reload);
  return (
    <div>
      <AdminHeader title="회원" count={data.length} description="정지하면 그 회원은 응모·글쓰기·댓글을 할 수 없어요. 포인트는 후기 승인 등 서버 처리로만 바뀌어요." />
      <LoadState loading={loading} error={error} />
      <Notice notice={notice} className="mb-3" />
      <AdminTable
        rows={data}
        searchKeys={["nickname", "region"]}
        empty="가입한 회원이 없어요"
        columns={[
          { key: "nickname", label: "닉네임", render: (m) => <p className="font-semibold">{m.nickname}{m.id === me.uid ? <span className="text-[11px] text-ink-3"> (나)</span> : null}</p> },
          { key: "role", label: "구분", render: (m) => <Badge tone={m.role === "admin" ? "ink" : "outline"}>{ROLE[m.role] ?? m.role}</Badge> },
          { key: "region", label: "지역", render: (m) => m.region || <span className="text-ink-3">—</span> },
          { key: "points", label: "포인트", className: "num", render: (m) => `${fmtNum(m.points)}P` },
          { key: "applications", label: "응모", className: "num", render: (m) => m.applications },
          { key: "joinedAt", label: "가입", className: "num text-ink-3", render: (m) => m.joinedAt.slice(0, 10) },
          { key: "accountStatus", label: "상태", render: (m) => <Badge tone={m.accountStatus === "suspended" ? "red" : "sage"}>{m.accountStatus === "suspended" ? "정지" : "정상"}</Badge> },
          { key: "actions", label: "", className: "text-right", render: (m) => m.role === "admin" ? null : m.accountStatus === "suspended"
            ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(() => setMemberStatus(m.id, "active"))}>정지 해제</Button>
            : <Button size="sm" variant="danger" disabled={busy} onClick={() => { if (confirm(`${m.nickname} 회원의 이용을 정지할까요?`)) void act(() => setMemberStatus(m.id, "suspended")); }}>이용 정지</Button> },
        ]}
      />
    </div>
  );
}
