"use client";
import { useState } from "react";
import { REVIEW_CHECK_LABEL, REVIEW_STATUS, reviewCheckSummary, reviewDueLabel, type ReviewStatus } from "@jubutech/shared";
import { AdminHeader, AdminTable } from "@/components/admin/admin-ui";
import { LoadState, useAct, useLoad } from "@/components/admin/live";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Field, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Tabs } from "@/components/ui/tabs";
import { decideReview, loadReviews, type ReviewLive } from "@/lib/admin-live";
import { relTime } from "@/lib/utils";

const KEYS = ["pending", "revision", "approved", "rejected"] as const;
const NONE: ReviewLive[] = [];

/** 후기 검수 — 승인하면 리워드·받은 제품 가치·생활력·알림이 한 번에 처리된다(DB 함수 `decide_review`). 승인·반려는 되돌릴 수 없다 */
export default function LiveReviews() {
  const { data, loading, error, reload } = useLoad(loadReviews, NONE);
  const { act, notice, busy } = useAct(reload);
  const [tab, setTab] = useState<"all" | ReviewStatus>("pending");
  const [openId, setOpenId] = useState<string | null>(null);
  const [status, setStatus] = useState<ReviewStatus>("approved");
  const [feedback, setFeedback] = useState("");
  const [rating, setRating] = useState("5");
  const r = data.find((x) => x.id === openId) ?? null;
  const open = (x: ReviewLive) => { setOpenId(x.id); setStatus(x.status === "pending" ? "approved" : x.status); setFeedback(x.feedback ?? ""); setRating(String(x.rating ?? 5)); };
  const final = r?.status === "approved" || r?.status === "rejected";
  const count = (k: ReviewStatus) => data.filter((x) => x.status === k).length;
  const save = async () => {
    if (!r) return;
    if (status === "approved" && !confirm("승인하면 리워드가 바로 지급되고 되돌릴 수 없어요. 승인할까요?")) return;
    if (status === "rejected" && !confirm("반려하면 되돌릴 수 없어요. 반려할까요?")) return;
    const res = await act(() => decideReview(r.id, status, feedback, Number(rating)));
    if (res.ok) setOpenId(null);
  };

  return (
    <div>
      <AdminHeader title="후기 검수" count={count("pending")} description="자동 검사는 참고용이고 확정은 운영자가 해요. 승인하면 리워드가 회원 지갑에 바로 들어가요." />
      <LoadState loading={loading} error={error} />
      <Notice notice={notice} className="mb-3" />
      <Tabs className="mb-3" active={tab} onChange={(k) => setTab(k as typeof tab)} items={[{ key: "all", label: "전체", count: data.length }, ...KEYS.map((k) => ({ key: k, label: REVIEW_STATUS[k].label, count: count(k) }))]} />
      <AdminTable
        rows={data.filter((x) => tab === "all" || x.status === tab)}
        searchKeys={["campaignTitle", "brand", "nickname", "content", "url"]}
        empty="이 상태의 후기가 없어요"
        columns={[
          { key: "campaignTitle", label: "체험단", render: (x) => <div className="max-w-[260px]"><p className="text-[12px] font-bold text-red">{x.brand}</p><button type="button" onClick={() => open(x)} className="font-semibold hover:text-red line-clamp-1 text-left">{x.campaignTitle}</button></div> },
          { key: "nickname", label: "회원", render: (x) => <p className="font-semibold">{x.nickname}</p> },
          { key: "check", label: "자동 검사", render: (x) => <Badge tone={!x.check ? "mute" : x.check.passed ? "sage" : "butter"}>{reviewCheckSummary(x.check).text}</Badge> },
          { key: "status", label: "상태", render: (x) => <Badge tone={REVIEW_STATUS[x.status].tone}>{REVIEW_STATUS[x.status].label}</Badge> },
          { key: "url", label: "제출물", render: (x) => <div className="text-[12px]">{x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="text-red underline">링크</a> : <span className="text-ink-3">앱 작성</span>}{x.content ? <span className="text-ink-3"> · {x.content.length}자</span> : null}<span className="text-ink-3"> · 사진 {x.photoCount}장</span></div> },
          { key: "submittedAt", label: "제출", className: "num text-ink-3", render: (x) => <span title={x.dueAt ? `기한 ${reviewDueLabel(x.dueAt, x.submittedAt)}` : undefined}>{relTime(x.submittedAt)}</span> },
          { key: "actions", label: "", className: "text-right", render: (x) => <Button size="sm" variant={x.status === "pending" ? "ink" : "secondary"} onClick={() => open(x)}>검수</Button> },
        ]}
      />
      <Drawer open={!!r} onClose={() => setOpenId(null)} title="후기 검수" width={560}>
        {r ? (
          <>
            <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
              <div><p className="text-[12px] font-bold text-red">{r.brand}</p><h2 className="text-[16px] font-bold">{r.campaignTitle}</h2></div>
              <Badge tone={REVIEW_STATUS[r.status].tone}>{REVIEW_STATUS[r.status].label}</Badge>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-[13px]">
              <div className="bg-inset rounded-lg p-3">
                <p className="label text-ink-3 mb-1.5">제출 후기 · {r.nickname} · {new Date(r.submittedAt).toLocaleString("ko-KR")}</p>
                {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="inline-block mb-2 text-red underline break-all">{r.url}</a> : null}
                <p className="whitespace-pre-wrap leading-relaxed">{r.content || <span className="text-ink-3">본문 없음 (링크 제출)</span>}</p>
                <p className="mt-2 text-ink-3">사진 {r.photoCount}장</p>
              </div>
              <div className="rounded-lg border border-hairline p-3">
                <p className="label text-ink-3 mb-1.5">미션 기준{r.dueAt ? ` · 기한 ${new Date(r.dueAt).toLocaleDateString("ko-KR")} (${reviewDueLabel(r.dueAt, r.submittedAt)} 제출)` : ""}</p>
                <ul className="list-disc pl-4 space-y-1">
                  {r.photoNeed > 0 ? <li>사진 {r.photoNeed}장 이상</li> : null}
                  {r.minChars > 0 ? <li>{r.minChars}자 이상</li> : null}
                  {r.keywords.length > 0 ? <li>키워드: {r.keywords.join(", ")}</li> : null}
                </ul>
                {r.check ? <ul className="mt-2 space-y-1">{r.check.items.map((i) => <li key={i.key} className="flex items-center gap-2"><Badge tone={i.skipped ? "mute" : i.ok ? "sage" : "butter"}>{i.skipped ? "직접 확인" : i.ok ? "통과" : "부족"}</Badge><span>{REVIEW_CHECK_LABEL[i.key]}</span></li>)}</ul> : null}
              </div>
              {final ? (
                <p className="text-ink-2">이미 결과가 확정된 후기예요{r.feedback ? ` · ${r.feedback}` : ""}{r.rating ? ` · 별점 ${r.rating}` : ""}.</p>
              ) : (
                <div className="space-y-3">
                  <Field label="검수 결과" required>
                    <Select value={status} onChange={(e) => setStatus(e.target.value as ReviewStatus)}>
                      <option value="approved">승인 (리워드 지급)</option>
                      <option value="revision">보완 요청</option>
                      <option value="rejected">반려</option>
                    </Select>
                  </Field>
                  {status === "approved" ? (
                    <Field label="후기 별점" hint="회원 생활력에 반영돼요"><Select value={rating} onChange={(e) => setRating(e.target.value)}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}점</option>)}</Select></Field>
                  ) : (
                    <Field label={status === "revision" ? "보완할 내용" : "반려 사유"} required hint="회원에게 그대로 전달돼요"><Textarea rows={4} value={feedback} onChange={(e) => setFeedback(e.target.value)} /></Field>
                  )}
                  <Notice notice={notice} />
                </div>
              )}
            </div>
            {final ? null : <div className="p-4 border-t border-hairline"><Button full variant="ink" disabled={busy} onClick={save}>{busy ? "저장 중…" : "결과 저장"}</Button></div>}
          </>
        ) : null}
      </Drawer>
    </div>
  );
}
