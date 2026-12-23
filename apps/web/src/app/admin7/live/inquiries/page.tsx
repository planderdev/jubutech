"use client";
import { useState } from "react";
import { INQUIRY_CATEGORIES } from "@jubutech/shared";
import { AdminHeader, AdminTable } from "@/components/admin/admin-ui";
import { LoadState, useAct, useLoad } from "@/components/admin/live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Field, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Tabs } from "@/components/ui/tabs";
import { answerInquiry, loadInquiries, type InquiryLive } from "@/lib/admin-live";
import { relTime } from "@/lib/utils";

const NONE: InquiryLive[] = [];
const cat = (k: string) => INQUIRY_CATEGORIES.find((c) => c.key === k)?.label ?? k;

/** 문의 — 회원이 앱 「문의하기」로 남긴 글에 답한다. 답변은 회원의 문의 화면에 보인다 */
export default function LiveInquiries() {
  const { data, loading, error, reload } = useLoad(loadInquiries, NONE);
  const { act, notice, busy } = useAct(reload);
  const [tab, setTab] = useState<"open" | "answered" | "all">("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const q = data.find((x) => x.id === openId) ?? null;
  return (
    <div>
      <AdminHeader title="문의" count={data.filter((x) => x.status === "open").length} description="답변을 저장하면 회원 앱의 문의 화면에 표시돼요." />
      <LoadState loading={loading} error={error} />
      <Notice notice={notice} className="mb-3" />
      <Tabs className="mb-3" active={tab} onChange={(k) => setTab(k as typeof tab)} items={[{ key: "open", label: "답변 대기", count: data.filter((x) => x.status === "open").length }, { key: "answered", label: "답변 완료", count: data.filter((x) => x.status === "answered").length }, { key: "all", label: "전체", count: data.length }]} />
      <AdminTable
        rows={data.filter((x) => tab === "all" || x.status === tab)}
        searchKeys={["body", "nickname", "answer"]}
        empty="문의가 없어요"
        columns={[
          { key: "category", label: "분류", render: (x) => <Badge tone="outline">{cat(x.category)}</Badge> },
          { key: "body", label: "문의", render: (x) => <div className="max-w-[420px]"><p className="text-[11px] text-ink-3">{x.nickname}</p><p className="line-clamp-3 whitespace-pre-wrap">{x.body}</p>{x.answer ? <p className="mt-1 text-[12px] text-ink-2 line-clamp-2">↳ {x.answer}</p> : null}</div> },
          { key: "status", label: "상태", render: (x) => <Badge tone={x.status === "open" ? "sky" : "sage"}>{x.status === "open" ? "답변 대기" : "답변 완료"}</Badge> },
          { key: "createdAt", label: "접수", className: "num text-ink-3", render: (x) => relTime(x.createdAt) },
          { key: "actions", label: "", className: "text-right", render: (x) => <Button size="sm" variant={x.status === "open" ? "ink" : "secondary"} onClick={() => { setOpenId(x.id); setAnswer(x.answer); }}>{x.status === "open" ? "답변" : "수정"}</Button> },
        ]}
      />
      <Drawer open={!!q} onClose={() => setOpenId(null)} title="문의 답변" width={480}>
        {q ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-[13px]">
              <div className="bg-inset rounded-lg p-3"><p className="label text-ink-3 mb-1.5">{cat(q.category)} · {q.nickname} · {new Date(q.createdAt).toLocaleString("ko-KR")}</p><p className="whitespace-pre-wrap leading-relaxed">{q.body}</p></div>
              <Field label="답변" required><Textarea rows={8} value={answer} onChange={(e) => setAnswer(e.target.value)} /></Field>
              <Notice notice={notice} />
            </div>
            <div className="p-4 border-t border-hairline"><Button full variant="ink" disabled={busy} onClick={async () => { const r = await act(() => answerInquiry(q.id, answer)); if (r.ok) setOpenId(null); }}>{busy ? "저장 중…" : "답변 저장"}</Button></div>
          </>
        ) : null}
      </Drawer>
    </div>
  );
}
