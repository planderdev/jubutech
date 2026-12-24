"use client";
import { useState } from "react";
import { AdminHeader, AdminTable } from "@/components/admin/admin-ui";
import { LoadState, useAct, useLoad } from "@/components/admin/live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Tabs } from "@/components/ui/tabs";
import { loadApplications, setApplicationStatus, type ApplicationLive } from "@/lib/admin-live";
import { relTime } from "@/lib/utils";

const LABEL = { applied: { label: "신청 완료", tone: "sky" }, selected: { label: "선정", tone: "sage" }, not_selected: { label: "미선정", tone: "mute" }, cancelled: { label: "취소", tone: "mute" } } as const;
const KEYS = ["applied", "selected", "not_selected", "cancelled"] as const;
const NONE: ApplicationLive[] = [];

/** 응모 선정 — 선정·미선정으로 바꾸면 회원에게 알림이 간다. 선정 인원은 캠페인의 모집 인원과 나란히 보여 준다 */
export default function LiveApplications() {
  const { data, loading, error, reload } = useLoad(loadApplications, NONE);
  const { act, notice, busy } = useAct(reload);
  const [tab, setTab] = useState<"all" | (typeof KEYS)[number]>("applied");
  const rows = data.filter((a) => tab === "all" || a.selectionStatus === tab);
  const selectedOf = (campaignId: string) => data.filter((a) => a.campaignId === campaignId && a.selectionStatus === "selected").length;
  const bulk = (ids: string[], status: "selected" | "rejected") => act(async () => {
    let last = { ok: true, message: "" } as Awaited<ReturnType<typeof setApplicationStatus>>;
    for (const id of ids) { last = await setApplicationStatus(id, status); if (!last.ok) return last; }
    return { ok: true, message: `${ids.length}건을 ${status === "selected" ? "선정" : "미선정"} 처리했어요.` };
  });

  return (
    <div>
      <AdminHeader title="응모 선정" count={data.filter((a) => a.selectionStatus === "applied").length} description="신청자를 고르면 회원 앱에 선정 알림이 가고, 선정된 회원만 후기를 낼 수 있어요." />
      <LoadState loading={loading} error={error} />
      <Notice notice={notice} className="mb-3" />
      <Tabs className="mb-3" active={tab} onChange={(k) => setTab(k as typeof tab)} items={[{ key: "all", label: "전체", count: data.length }, ...KEYS.map((k) => ({ key: k, label: LABEL[k].label, count: data.filter((a) => a.selectionStatus === k).length }))]} />
      <AdminTable
        rows={rows}
        searchKeys={["campaignTitle", "brand", "nickname", "reason"]}
        empty="이 상태의 응모가 없어요"
        bulkActions={[
          { label: "선정", variant: "ink", onClick: (ids) => { if (confirm(`${ids.length}건을 선정할까요? 회원에게 알림이 가요.`)) void bulk(ids, "selected"); } },
          { label: "미선정", onClick: (ids) => { if (confirm(`${ids.length}건을 미선정으로 처리할까요? 회원에게 알림이 가요.`)) void bulk(ids, "rejected"); } },
        ]}
        columns={[
          { key: "campaignTitle", label: "캠페인", render: (a) => <div className="max-w-[240px]"><p className="text-[12px] font-bold text-red">{a.brand}</p><p className="font-semibold line-clamp-1">{a.campaignTitle}</p><p className="text-[11px] text-ink-3 num">선정 {selectedOf(a.campaignId)} / 모집 {a.capacity}</p></div> },
          { key: "nickname", label: "신청자", render: (a) => <div><p className="font-semibold">{a.nickname}{a.accountStatus === "suspended" ? <Badge tone="red" className="ml-1">정지</Badge> : null}</p><p className="text-[11px] text-ink-3">{a.contact}</p>{a.channelUrl ? <a href={a.channelUrl} target="_blank" rel="noreferrer" className="text-[11px] text-red underline break-all">{a.channelUrl.replace(/^https?:\/\//, "")}</a> : null}</div> },
          { key: "reason", label: "신청 이유", render: (a) => <div className="max-w-[280px] text-[12px]"><p className="line-clamp-3 whitespace-pre-wrap">{a.reason || "—"}</p>{a.answers?.extra?.filter(Boolean).map((x, i) => <p key={i} className="text-ink-3 line-clamp-2">· {x}</p>)}</div> },
          { key: "shipping", label: "배송지", render: (a) => a.shipping ? <div className="text-[12px] max-w-[180px]"><p>{a.shipping.recipient}</p><p className="text-ink-3">{a.shipping.address}</p></div> : <span className="text-ink-3">—</span> },
          { key: "selectionStatus", label: "상태", render: (a) => <Badge tone={LABEL[a.selectionStatus].tone}>{LABEL[a.selectionStatus].label}</Badge> },
          { key: "appliedAt", label: "응모", className: "num text-ink-3", render: (a) => relTime(a.appliedAt) },
          { key: "actions", label: "", className: "text-right", render: (a) => a.selectionStatus === "cancelled" ? null : (
            <div className="flex gap-1 justify-end">
              {a.selectionStatus !== "selected" ? <Button size="sm" variant="ink" disabled={busy} onClick={() => act(() => setApplicationStatus(a.id, "selected"))}>선정</Button> : null}
              {a.selectionStatus === "applied" ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(() => setApplicationStatus(a.id, "rejected"))}>미선정</Button> : null}
              {a.selectionStatus !== "applied" ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (confirm("신청 완료 상태로 되돌릴까요?")) void act(() => setApplicationStatus(a.id, "pending")); }}>되돌리기</Button> : null}
            </div>
          ) },
        ]}
      />
    </div>
  );
}
