import { LiveGate } from "@/components/admin/live";

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return <LiveGate>{children}</LiveGate>;
}
