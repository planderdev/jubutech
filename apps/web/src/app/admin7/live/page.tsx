"use client";
import { AdminHeader, StatCard } from "@/components/admin/admin-ui";
import { LoadState, useLoad } from "@/components/admin/live";
import { loadOverview, type Overview } from "@/lib/admin-live";

const EMPTY: Overview = { members: 0, pendingApplications: 0, pendingReviews: 0, moderation: 0, openReports: 0, openInquiries: 0, openCampaigns: 0 };

export default function LiveOverview() {
  const { data, loading, error } = useLoad(loadOverview, EMPTY);
  return (
    <div>
      <AdminHeader title="실서비스 운영" description="앱에서 실제 회원이 남긴 응모·후기·글·문의예요. 처리할 일이 있는 칸이 빨갛게 보여요." />
      <LoadState loading={loading} error={error} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="선정 대기 응모" value={data.pendingApplications} tone={data.pendingApplications ? "red" : undefined} href="/admin7/live/applications" />
        <StatCard label="검토 대기 후기" value={data.pendingReviews} tone={data.pendingReviews ? "red" : undefined} href="/admin7/live/reviews" />
        <StatCard label="검토 대기 글" value={data.moderation} tone={data.moderation ? "red" : undefined} sub={`열린 신고 ${data.openReports}건`} href="/admin7/live/community" />
        <StatCard label="답변 대기 문의" value={data.openInquiries} tone={data.openInquiries ? "red" : undefined} href="/admin7/live/inquiries" />
        <StatCard label="모집 중 캠페인" value={data.openCampaigns} href="/admin7/live/campaigns" />
        <StatCard label="회원" value={data.members} href="/admin7/live/members" />
      </div>
    </div>
  );
}
