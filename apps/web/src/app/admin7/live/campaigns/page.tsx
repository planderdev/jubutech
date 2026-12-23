"use client";
import { AdminHeader, AdminTable } from "@/components/admin/admin-ui";
import { LoadState, useAct, useLoad } from "@/components/admin/live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { loadCampaigns, setCampaign, type CampaignLive } from "@/lib/admin-live";

const NONE: CampaignLive[] = [];
const PUB = { draft: { label: "작성 중", tone: "mute" }, published: { label: "공개", tone: "sage" }, hidden: { label: "숨김", tone: "mute" } } as const;
const day = (s: string) => (s ? s.slice(5, 10).replace("-", ".") : "—");

/** 캠페인 — 공개·숨김과 모집 열기·닫기. 새 캠페인 등록 화면은 아직 없다(다음 작업) */
export default function LiveCampaigns() {
  const { data, loading, error, reload } = useLoad(loadCampaigns, NONE);
  const { act, notice, busy } = useAct(reload);
  return (
    <div>
      <AdminHeader title="캠페인" count={data.length} description="공개한 캠페인만 앱에 보이고, 모집이 열려 있고 모집 기간 안일 때만 응모를 받아요." />
      <LoadState loading={loading} error={error} />
      <Notice notice={notice} className="mb-3" />
      <AdminTable
        rows={data}
        searchKeys={["title", "brand"]}
        empty="등록된 캠페인이 없어요"
        columns={[
          { key: "title", label: "캠페인", render: (c) => <div className="max-w-[300px]"><p className="text-[12px] font-bold text-red">{c.brand}</p><p className="font-semibold line-clamp-1">{c.title}</p><p className="text-[11px] text-ink-3">{c.benefit}</p></div> },
          { key: "publicationStatus", label: "노출", render: (c) => <Badge tone={PUB[c.publicationStatus]?.tone ?? "mute"}>{PUB[c.publicationStatus]?.label ?? c.publicationStatus}</Badge> },
          { key: "dbStatus", label: "모집", render: (c) => <Badge tone={c.dbStatus === "open" ? "red" : "mute"}>{c.dbStatus === "open" ? "모집 중" : c.dbStatus === "closed" ? "마감" : c.dbStatus === "done" ? "종료" : c.dbStatus}</Badge> },
          { key: "period", label: "모집 기간", className: "num text-ink-3", render: (c) => `${day(c.recruitmentStartAt)} ~ ${day(c.recruitmentEndAt)}` },
          { key: "applied", label: "신청 / 선정 / 모집", className: "num", render: (c) => `${c.applied} / ${c.selected} / ${c.capacity}` },
          { key: "actions", label: "", className: "text-right", render: (c) => (
            <div className="flex gap-1 justify-end">
              {c.publicationStatus === "published"
                ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => { if (confirm("앱에서 숨길까요? 이미 응모한 회원의 기록은 남아요.")) void act(() => setCampaign(c.uuid, { publication_status: "hidden" })); }}>숨기기</Button>
                : <Button size="sm" variant="ink" disabled={busy} onClick={() => { if (confirm("앱에 공개할까요?")) void act(() => setCampaign(c.uuid, { publication_status: "published" })); }}>공개</Button>}
              {c.dbStatus === "open"
                ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => { if (confirm("모집을 마감할까요? 새 응모를 받지 않아요.")) void act(() => setCampaign(c.uuid, { status: "closed" })); }}>모집 마감</Button>
                : <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => setCampaign(c.uuid, { status: "open" }))}>모집 열기</Button>}
            </div>
          ) },
        ]}
      />
      <p className="mt-3 text-[12px] text-ink-3">새 캠페인 등록·수정 화면은 준비 중이에요.</p>
    </div>
  );
}
