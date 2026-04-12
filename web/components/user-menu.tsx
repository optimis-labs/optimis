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
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 w-full px-2 py-2 rounded-[var(--radius-sm)] hover:bg-muted/50 transition-colors"
      >
        <div className="h-7 w-7 bg-primary/10 border border-primary/20 rounded-full flex items-center justify-center">
          <span className="text-xs font-mono font-semibold text-primary">
            {initial}
          </span>
        </div>
        <div className="flex-1 text-left min-w-0">
          <p className="text-xs font-medium text-foreground truncate">
            {user.email}
          </p>
        </div>
      </button>

      {open && (
        <div className="absolute bottom-full left-0 right-0 mb-1 bg-card border border-border rounded-[var(--radius-sm)] shadow-lg overflow-hidden">
          <button
            onClick={handleSignOut}
            className="flex items-center gap-2 w-full px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
