"use client";
import { AdminHeader, AdminTable, askReason } from "@/components/admin/admin-ui";
import { LoadState, useAct, useLoad } from "@/components/admin/live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { decidePost, loadModeration, type PostLive } from "@/lib/admin-live";
import { relTime } from "@/lib/utils";

const NONE: PostLive[] = [];
const STATUS = { review: { label: "검토 대기", tone: "sky" }, hidden: { label: "숨김", tone: "mute" }, published: { label: "공개", tone: "sage" } } as const;

/** 커뮤니티 검토 — 자동 판단으로 검토 대기가 된 글, 신고가 쌓여 가려진 글, 신고가 열려 있는 글 */
export default function LiveCommunity() {
  const { data, loading, error, reload } = useLoad(loadModeration, NONE);
  const { act, notice, busy } = useAct(reload);
  return (
    <div>
      <AdminHeader title="커뮤니티 검토" count={data.filter((p) => p.status === "review").length} description="공개로 확정하면 그 글의 신고는 기각으로, 숨기면 처리로 닫혀요. 검토 대기 글은 작성자에게만 보여요." />
      <LoadState loading={loading} error={error} />
      <Notice notice={notice} className="mb-3" />
      <AdminTable
        rows={data}
        searchKeys={["title", "body", "nickname"]}
        empty="검토할 글이 없어요"
        columns={[
          { key: "title", label: "글", render: (p) => <div className="max-w-[360px]"><p className="text-[11px] text-ink-3">{p.topic} · {p.nickname}</p><p className="font-semibold line-clamp-1">{p.title}</p><p className="text-[12px] text-ink-2 line-clamp-3 whitespace-pre-wrap">{p.body}</p></div> },
          { key: "status", label: "상태", render: (p) => <div><Badge tone={STATUS[p.status as keyof typeof STATUS]?.tone ?? "mute"}>{STATUS[p.status as keyof typeof STATUS]?.label ?? p.status}</Badge>{p.note ? <p className="mt-1 text-[11px] text-ink-2 max-w-[200px]">{p.note}</p> : null}</div> },
          { key: "reports", label: "신고", render: (p) => p.reports.length ? <ul className="text-[11px] text-ink-2 max-w-[220px] space-y-0.5">{p.reports.slice(0, 4).map((r) => <li key={r.id} className={r.status === "open" ? "" : "text-ink-3 line-through"}>· {r.reason}</li>)}{p.reports.length > 4 ? <li className="text-ink-3">외 {p.reports.length - 4}건</li> : null}</ul> : <span className="text-ink-3">—</span> },
          { key: "createdAt", label: "작성", className: "num text-ink-3", render: (p) => relTime(p.createdAt) },
          { key: "actions", label: "", className: "text-right", render: (p) => (
            <div className="flex gap-1 justify-end">
              <Button size="sm" variant="ink" disabled={busy} onClick={() => act(() => decidePost(p.id, "published"))}>{p.status === "published" ? "신고 기각" : "공개"}</Button>
              {p.status !== "hidden" ? <Button size="sm" variant="danger" disabled={busy} onClick={() => { const r = askReason("숨김 사유 (작성자에게 보여요)"); if (r !== null) void act(() => decidePost(p.id, "hidden", r)); }}>숨김</Button> : null}
            </div>
          ) },
        ]}
      />
    </div>
  );
}
