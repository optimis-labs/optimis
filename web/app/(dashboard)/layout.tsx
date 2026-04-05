import { Sidebar } from "@/components/sidebar";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-background dot-grid">
      <Sidebar />
      <main className="flex-1 overflow-auto relative">{children}</main>
    </div>
  );
}
