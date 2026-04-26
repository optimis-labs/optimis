import { TopNav } from "@/components/top-nav";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background dot-grid">
      <TopNav />
      <main className="relative">{children}</main>
    </div>
  );
}
