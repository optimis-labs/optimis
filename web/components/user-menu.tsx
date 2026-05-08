"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { createClient } from "@/lib/supabase/client";
import { LogOut } from "lucide-react";

export function UserMenu() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  if (!user) return null;

  const initial = (user.email?.[0] ?? "U").toUpperCase();

  async function handleSignOut() {
    if (process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
      document.cookie = "optimis-demo-session=; path=/; max-age=0; samesite=lax";
      window.location.href = "/login";
      return;
    }
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 px-1.5 py-1 rounded-[var(--radius-sm)] hover:bg-muted/50 transition-colors"
        aria-label="Account menu"
      >
        <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-full flex items-center justify-center">
          <span className="text-xs font-mono font-semibold text-primary">
            {initial}
          </span>
        </div>
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute top-full right-0 mt-2 w-56 bg-card border border-border rounded-[var(--radius-sm)] shadow-lg overflow-hidden z-40 animate-fade-in">
            <div className="px-3 py-2.5 border-b border-border">
              <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Signed in as</p>
              <p className="text-xs font-medium text-foreground truncate mt-0.5">{user.email}</p>
            </div>
            <button
              onClick={handleSignOut}
              className="flex items-center gap-2 w-full px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
