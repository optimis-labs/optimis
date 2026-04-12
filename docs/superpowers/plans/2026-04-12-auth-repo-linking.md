# Auth + Repo Linking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Supabase Auth (GitHub OAuth + email/password), organization model, and GitHub repo linking to the Optimis dashboard MVP.

**Architecture:** Supabase Auth handles signup/login/JWT. Frontend uses `@supabase/ssr` for cookie-based sessions in Next.js 16 App Router. FastAPI validates Supabase JWTs via `PyJWT` + Supabase JWKS. New tables: `organizations`, `org_members`, `connected_repos`. Existing tables get `org_id` FK. Login page at `/login`, dashboard routes protected by middleware.

**Tech Stack:** Supabase Auth, `@supabase/ssr`, `@supabase/supabase-js`, Next.js 16 middleware, PyJWT, FastAPI dependencies

---

## File Structure

### New files — API
- `api/app/auth.py` — JWT validation dependency, `get_current_user()`, `get_current_org()`
- `api/app/routes/auth_routes.py` — `/v1/me` endpoint (return current user + org)
- `api/app/routes/repos.py` — `/v1/repos` CRUD (list connected, connect, disconnect)
- `api/app/schemas/auth.py` — `UserOut`, `OrgOut` pydantic models
- `api/app/schemas/repo.py` — `ConnectedRepoOut`, `ConnectRepoRequest`
- `api/alembic/versions/002_auth_org_repos.py` — migration for new tables + `org_id` on existing

### New files — Web
- `web/lib/supabase/server.ts` — server-side Supabase client (cookie-based, `@supabase/ssr`)
- `web/lib/supabase/client.ts` — browser-side Supabase client
- `web/lib/supabase/middleware.ts` — refresh session helper for Next.js middleware
- `web/middleware.ts` — protect `/dashboard/*`, redirect unauthenticated to `/login`
- `web/app/login/page.tsx` — login/signup page (GitHub OAuth + email/password)
- `web/app/auth/callback/route.ts` — OAuth callback handler (code exchange)
- `web/app/(dashboard)/repos/page.tsx` — connected repos management page
- `web/components/auth-provider.tsx` — client context provider for auth state
- `web/components/user-menu.tsx` — sidebar user avatar/logout dropdown

### Modified files
- `api/app/main.py` — register `auth_routes` and `repos` routers
- `api/app/config.py` — add `supabase_jwt_secret` setting
- `api/app/database.py` — no changes (already uses supabase-py)
- `api/app/routes/services.py` — add org scoping via `get_current_org` dependency
- `api/app/routes/costs.py` — add org scoping
- `api/app/routes/commits.py` — add org scoping
- `api/app/routes/estimates.py` — add org scoping (keep API key auth for CI, add user auth for dashboard)
- `api/app/routes/ingest.py` — add org scoping (keep API key auth)
- `api/pyproject.toml` — add `pyjwt[crypto]`
- `web/package.json` — add `@supabase/supabase-js`, `@supabase/ssr`
- `web/app/layout.tsx` — wrap children with `AuthProvider`
- `web/app/page.tsx` — redirect to `/login` if unauthenticated, `/dashboard` if authenticated
- `web/app/(dashboard)/layout.tsx` — pass user to sidebar
- `web/components/sidebar.tsx` — add `UserMenu` at bottom, add "Repos" nav item
- `web/app/(dashboard)/settings/page.tsx` — minor: remove hardcoded data note
- `web/lib/api.ts` — attach Supabase access token to all API requests

---

## Task 1: Database Migration — Organizations, Members, Connected Repos

**Files:**
- Create: `api/alembic/versions/002_auth_org_repos.py`

This migration creates the new tables and adds `org_id` to existing tables. Supabase Auth manages `auth.users` automatically — we only create our app tables.

- [ ] **Step 1: Create the migration file**

```python
"""auth: organizations, members, connected repos, org_id FKs

Revision ID: 002
Revises: 001
Create Date: 2026-04-12
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "002"
down_revision: Union[str, None] = "001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "organizations",
        sa.Column("id", sa.Text(), primary_key=True),  # uuid as text
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "org_members",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("user_id", sa.Text(), nullable=False),  # auth.users UUID as text
        sa.Column("role", sa.Text(), nullable=False, server_default="owner"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("org_id", "user_id", name="uq_org_members"),
    )

    op.create_table(
        "connected_repos",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("github_full_name", sa.Text(), nullable=False),  # e.g. "org/repo"
        sa.Column("github_default_branch", sa.Text(), nullable=True, server_default="main"),
        sa.Column("connected_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("org_id", "github_full_name", name="uq_connected_repos"),
    )

    # Add org_id to existing tables (nullable for backward compat with seed data)
    op.add_column("services", sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True))
    op.add_column("commits", sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True))
    op.add_column("pr_estimates", sa.Column("org_id", sa.Text(), sa.ForeignKey("organizations.id"), nullable=True))


def downgrade() -> None:
    op.drop_column("pr_estimates", "org_id")
    op.drop_column("commits", "org_id")
    op.drop_column("services", "org_id")
    op.drop_table("connected_repos")
    op.drop_table("org_members")
    op.drop_table("organizations")
```

- [ ] **Step 2: Run migration locally**

```bash
cd api && uv run alembic upgrade head
```

Expected: tables created in Supabase. Verify via Supabase dashboard or `\dt` in psql.

**IMPORTANT:** This runs against the shared Supabase instance. The `org_id` columns are nullable so existing seed data isn't broken.

- [ ] **Step 3: Commit**

```bash
git add api/alembic/versions/002_auth_org_repos.py
git commit -m "feat: add organizations, org_members, connected_repos tables"
```

---

## Task 2: API Auth Layer — JWT Validation + Dependencies

**Files:**
- Create: `api/app/auth.py`
- Create: `api/app/schemas/auth.py`
- Create: `api/app/routes/auth_routes.py`
- Modify: `api/app/config.py` — add `supabase_jwt_secret`
- Modify: `api/app/main.py` — register auth router
- Modify: `api/pyproject.toml` — add `pyjwt[crypto]`

- [ ] **Step 1: Add PyJWT dependency**

In `api/pyproject.toml`, add `"pyjwt[crypto]>=2.8.0"` to dependencies list.

Then run: `cd api && uv lock && uv sync`

- [ ] **Step 2: Add `supabase_jwt_secret` to config**

In `api/app/config.py`, add to the `Settings` class:

```python
supabase_jwt_secret: str = ""
```

The JWT secret is found in Supabase Dashboard > Settings > API > JWT Secret. Set it in `.env`.

- [ ] **Step 3: Create `api/app/auth.py`**

```python
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from supabase import Client

from app.config import settings
from app.database import get_db

bearer = HTTPBearer(auto_error=False)


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> dict:
    """Decode Supabase JWT and return the payload (contains sub, email, etc.)."""
    if creds is None:
        raise HTTPException(401, "Missing authorization header")
    try:
        payload = jwt.decode(
            creds.credentials,
            settings.supabase_jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
    except jwt.InvalidTokenError as e:
        raise HTTPException(401, f"Invalid token: {e}")
    return payload


def get_current_org(
    user: dict = Depends(get_current_user),
    db: Client = Depends(get_db),
) -> str:
    """Return the org_id for the authenticated user. Creates org on first login."""
    user_id = user["sub"]

    # Check if user has an org
    membership = (
        db.table("org_members")
        .select("org_id")
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )
    if membership.data:
        return membership.data["org_id"]

    # First login — auto-create personal org
    import uuid
    org_id = str(uuid.uuid4())
    org_name = user.get("email", "My Organization").split("@")[0] + "'s org"

    db.table("organizations").insert({"id": org_id, "name": org_name}).execute()
    db.table("org_members").insert({
        "org_id": org_id,
        "user_id": user_id,
        "role": "owner",
    }).execute()

    return org_id
```

- [ ] **Step 4: Create `api/app/schemas/auth.py`**

```python
from pydantic import BaseModel


class UserOut(BaseModel):
    id: str
    email: str | None = None
    org_id: str
    org_name: str
```

- [ ] **Step 5: Create `api/app/routes/auth_routes.py`**

```python
from fastapi import APIRouter, Depends
from supabase import Client

from app.auth import get_current_user, get_current_org
from app.database import get_db
from app.schemas.auth import UserOut

router = APIRouter(tags=["auth"])


@router.get("/me", response_model=UserOut)
def get_me(
    user: dict = Depends(get_current_user),
    org_id: str = Depends(get_current_org),
    db: Client = Depends(get_db),
):
    org = db.table("organizations").select("name").eq("id", org_id).single().execute()
    return UserOut(
        id=user["sub"],
        email=user.get("email"),
        org_id=org_id,
        org_name=org.data["name"],
    )
```

- [ ] **Step 6: Register router in `api/app/main.py`**

Add import:
```python
from app.routes import services, costs, commits, estimates, ingest, auth_routes, repos
```

Add:
```python
app.include_router(auth_routes.router, prefix="/v1")
```

- [ ] **Step 7: Commit**

```bash
git add api/app/auth.py api/app/schemas/auth.py api/app/routes/auth_routes.py api/app/config.py api/app/main.py api/pyproject.toml api/uv.lock
git commit -m "feat: add JWT auth layer with auto org creation"
```

---

## Task 3: API — Org-Scope Existing Routes

**Files:**
- Modify: `api/app/routes/services.py`
- Modify: `api/app/routes/costs.py`
- Modify: `api/app/routes/commits.py`
- Modify: `api/app/routes/estimates.py`
- Modify: `api/app/routes/ingest.py`

Strategy: Add `org_id: str = Depends(get_current_org)` to each route. Filter queries by `org_id`. For `ingest` and `POST /estimate`, keep the API key auth as an alternative (CI bots don't have user tokens).

- [ ] **Step 1: Update `services.py`**

Add import at top:
```python
from app.auth import get_current_org
```

Add `org_id: str = Depends(get_current_org)` parameter to every route function. Add `.eq("org_id", org_id)` to all queries. In `create_service`, add `org_id` to the inserted dict: `{**body.model_dump(), "org_id": org_id}`.

- [ ] **Step 2: Update `costs.py`**

Same pattern. Add `get_current_org` dependency. Filter `services` query with `.eq("org_id", org_id)`.

- [ ] **Step 3: Update `commits.py`**

Add `get_current_org` dependency. Filter `service_changes` join with an org check — since `service_changes` references `services` which now has `org_id`, we filter by joining: query `services` for the org first, then filter `service_changes` by those service IDs.

Simpler approach: add `org_id` filter on the `service_changes` query by joining through services. Since PostgREST supports embedded filtering:

```python
q = db.table("service_changes").select(
    "service_id, files_changed, change_type, estimated_delta_usd, confidence, "
    "commits(sha, author, repo, branch, pr_number, merged_at, message), "
    "services!inner(org_id)"
).eq("services.org_id", org_id)
```

- [ ] **Step 4: Update `estimates.py`**

For `GET /estimates` (dashboard reads): add `get_current_org`, filter by org_id.
For `POST /estimate` (CI bot): keep `_verify_api_key` as-is (no change — bots use API key, not user JWT).

- [ ] **Step 5: Update `ingest.py`**

Keep `_verify_api_key` for `POST /ingest`. No user auth needed — this is CI/pipeline only.

- [ ] **Step 6: Commit**

```bash
git add api/app/routes/
git commit -m "feat: org-scope all dashboard API routes"
```

---

## Task 4: API — Connected Repos Routes

**Files:**
- Create: `api/app/schemas/repo.py`
- Create: `api/app/routes/repos.py`
- Modify: `api/app/main.py` — register repos router

- [ ] **Step 1: Create `api/app/schemas/repo.py`**

```python
from pydantic import BaseModel


class ConnectRepoRequest(BaseModel):
    github_full_name: str  # "owner/repo"
    default_branch: str = "main"


class ConnectedRepoOut(BaseModel):
    id: int
    org_id: str
    github_full_name: str
    github_default_branch: str | None
    connected_at: str
```

- [ ] **Step 2: Create `api/app/routes/repos.py`**

```python
from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.auth import get_current_org
from app.database import get_db
from app.schemas.repo import ConnectRepoRequest, ConnectedRepoOut

router = APIRouter(tags=["repos"])


@router.get("/repos", response_model=list[ConnectedRepoOut])
def list_repos(org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").select("*").eq("org_id", org_id).order("connected_at", desc=True).execute()
    return res.data


@router.post("/repos", response_model=ConnectedRepoOut, status_code=201)
def connect_repo(body: ConnectRepoRequest, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    exists = (
        db.table("connected_repos")
        .select("id")
        .eq("org_id", org_id)
        .eq("github_full_name", body.github_full_name)
        .maybe_single()
        .execute()
    )
    if exists.data:
        raise HTTPException(409, f"Repo '{body.github_full_name}' already connected")
    res = db.table("connected_repos").insert({
        "org_id": org_id,
        "github_full_name": body.github_full_name,
        "github_default_branch": body.default_branch,
    }).execute()
    return res.data[0]


@router.delete("/repos/{repo_id}", status_code=204)
def disconnect_repo(repo_id: int, org_id: str = Depends(get_current_org), db: Client = Depends(get_db)):
    res = db.table("connected_repos").delete().eq("id", repo_id).eq("org_id", org_id).execute()
    if not res.data:
        raise HTTPException(404, "Repo not found")
```

- [ ] **Step 3: Register in `main.py`**

Add `repos` to the import and `app.include_router(repos.router, prefix="/v1")`.

- [ ] **Step 4: Commit**

```bash
git add api/app/schemas/repo.py api/app/routes/repos.py api/app/main.py
git commit -m "feat: add connected repos CRUD endpoints"
```

---

## Task 5: Frontend — Supabase Client Setup

**Files:**
- Create: `web/lib/supabase/client.ts`
- Create: `web/lib/supabase/server.ts`
- Create: `web/lib/supabase/middleware.ts`
- Modify: `web/package.json` — add dependencies

- [ ] **Step 1: Install Supabase packages**

```bash
cd web && npm install @supabase/supabase-js @supabase/ssr
```

- [ ] **Step 2: Create `web/lib/supabase/client.ts`**

```typescript
import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
```

- [ ] **Step 3: Create `web/lib/supabase/server.ts`**

```typescript
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        },
      },
    },
  );
}
```

- [ ] **Step 4: Create `web/lib/supabase/middleware.ts`**

```typescript
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          supabaseResponse = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            supabaseResponse.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();

  const isAuthPage = request.nextUrl.pathname === "/login";
  const isCallback = request.nextUrl.pathname.startsWith("/auth/callback");

  if (!user && !isAuthPage && !isCallback) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && isAuthPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
```

- [ ] **Step 5: Create `web/middleware.ts`**

```typescript
import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
```

- [ ] **Step 6: Commit**

```bash
git add web/lib/supabase/ web/middleware.ts web/package.json web/package-lock.json
git commit -m "feat: add Supabase SSR client + auth middleware"
```

---

## Task 6: Frontend — Login Page

**Files:**
- Create: `web/app/login/page.tsx`
- Create: `web/app/auth/callback/route.ts`
- Modify: `web/app/page.tsx` — smart redirect

- [ ] **Step 1: Create `web/app/auth/callback/route.ts`**

This handles the OAuth redirect from GitHub:

```typescript
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/dashboard";

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_failed`);
}
```

- [ ] **Step 2: Create `web/app/login/page.tsx`**

```tsx
"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Activity, Github } from "lucide-react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const supabase = createClient();

  async function handleGitHub() {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "github",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) setError(error.message);
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const fn = mode === "login"
      ? supabase.auth.signInWithPassword({ email, password })
      : supabase.auth.signUp({ email, password });

    const { error } = await fn;
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    if (mode === "signup") {
      setError("Check your email to confirm your account.");
      setLoading(false);
      return;
    }

    // Login success — middleware will redirect
    window.location.href = "/dashboard";
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background dot-grid">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="relative">
            <div className="h-10 w-10 bg-primary/10 border border-primary/30 rounded-[var(--radius-sm)] flex items-center justify-center">
              <Activity className="h-5 w-5 text-primary" />
            </div>
            <div className="absolute -top-0.5 -right-0.5 h-2 w-2 bg-primary rounded-full animate-pulse" />
          </div>
          <span className="font-mono font-bold text-foreground text-xl tracking-tight">
            optimis<span className="text-primary">.</span>
          </span>
        </div>

        <div className="bg-card rounded-[var(--radius)] border border-border p-6 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary via-accent-secondary/30 to-transparent" />

          <h2 className="text-lg font-semibold text-foreground mb-1">
            {mode === "login" ? "Sign in" : "Create account"}
          </h2>
          <p className="text-sm text-muted-foreground mb-6 font-mono">
            {mode === "login" ? "Welcome back" : "Get started with Optimis"}
          </p>

          {/* GitHub OAuth */}
          <button
            onClick={handleGitHub}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-secondary border border-border rounded-[var(--radius-sm)] text-sm font-medium text-foreground hover:bg-muted transition-colors mb-4"
          >
            <Github className="h-4 w-4" />
            Continue with GitHub
          </button>

          <div className="flex items-center gap-3 mb-4">
            <div className="flex-1 h-px bg-border" />
            <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">or</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          {/* Email/Password */}
          <form onSubmit={handleEmailAuth} className="space-y-3">
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-muted-foreground/50"
            />
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-muted-foreground/50"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] disabled:opacity-50 transition-all"
            >
              {loading ? "..." : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          {error && (
            <p className="text-xs text-red-400 font-mono mt-3">{error}</p>
          )}

          <p className="text-xs text-muted-foreground mt-4 text-center">
            {mode === "login" ? "No account? " : "Already have an account? "}
            <button
              onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(null); }}
              className="text-primary hover:underline"
            >
              {mode === "login" ? "Sign up" : "Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Update `web/app/page.tsx`**

```tsx
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (user) {
    redirect("/dashboard");
  } else {
    redirect("/login");
  }
}
```

- [ ] **Step 4: Commit**

```bash
git add web/app/login/ web/app/auth/ web/app/page.tsx
git commit -m "feat: add login page with GitHub OAuth + email/password"
```

---

## Task 7: Frontend — Auth Provider + API Token Injection

**Files:**
- Create: `web/components/auth-provider.tsx`
- Modify: `web/app/layout.tsx` — wrap with provider
- Modify: `web/lib/api.ts` — attach access token

- [ ] **Step 1: Create `web/components/auth-provider.tsx`**

```tsx
"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { User } from "@supabase/supabase-js";

const AuthContext = createContext<{ user: User | null; accessToken: string | null }>({
  user: null,
  accessToken: null,
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const supabase = createClient();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setAccessToken(session?.access_token ?? null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAccessToken(session?.access_token ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    <AuthContext.Provider value={{ user, accessToken }}>
      {children}
    </AuthContext.Provider>
  );
}
```

- [ ] **Step 2: Update `web/app/layout.tsx`**

Add import and wrap `<body>` children:

```tsx
import { AuthProvider } from "@/components/auth-provider";

// In the return, wrap children:
<body className="...">
  <AuthProvider>{children}</AuthProvider>
</body>
```

- [ ] **Step 3: Update `web/lib/api.ts`**

Replace the `req` function to accept an optional token, and add a `setToken` function for the client-side:

```typescript
let _token: string | null = null;

export function setApiToken(token: string | null) {
  _token = token;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string>),
  };
  if (_token) {
    headers["Authorization"] = `Bearer ${_token}`;
  }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${path} -> ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}
```

Then in `AuthProvider`, call `setApiToken` when the token changes:

```tsx
import { setApiToken } from "@/lib/api";

// Inside the useEffect:
supabase.auth.getSession().then(({ data: { session } }) => {
  setUser(session?.user ?? null);
  setAccessToken(session?.access_token ?? null);
  setApiToken(session?.access_token ?? null);
});

const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
  setUser(session?.user ?? null);
  setAccessToken(session?.access_token ?? null);
  setApiToken(session?.access_token ?? null);
});
```

- [ ] **Step 4: Add repos API methods to `web/lib/api.ts`**

```typescript
export interface ConnectedRepo {
  id: number;
  org_id: string;
  github_full_name: string;
  github_default_branch: string | null;
  connected_at: string;
}

// Add to the api object:
repos: {
  list: () => req<ConnectedRepo[]>("/repos"),
  connect: (github_full_name: string, default_branch = "main") =>
    req<ConnectedRepo>("/repos", {
      method: "POST",
      body: JSON.stringify({ github_full_name, default_branch }),
    }),
  disconnect: (id: number) =>
    req<void>(`/repos/${id}`, { method: "DELETE" }),
},

// Add /me endpoint:
auth: {
  me: () => req<{ id: string; email: string | null; org_id: string; org_name: string }>("/me"),
},
```

- [ ] **Step 5: Commit**

```bash
git add web/components/auth-provider.tsx web/app/layout.tsx web/lib/api.ts
git commit -m "feat: add auth provider + token injection for API calls"
```

---

## Task 8: Frontend — User Menu + Sidebar Update

**Files:**
- Create: `web/components/user-menu.tsx`
- Modify: `web/components/sidebar.tsx` — add user menu + repos nav

- [ ] **Step 1: Create `web/components/user-menu.tsx`**

```tsx
"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { createClient } from "@/lib/supabase/client";
import { LogOut, User } from "lucide-react";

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
          <span className="text-xs font-mono font-semibold text-primary">{initial}</span>
        </div>
        <div className="flex-1 text-left min-w-0">
          <p className="text-xs font-medium text-foreground truncate">{user.email}</p>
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
```

- [ ] **Step 2: Update `web/components/sidebar.tsx`**

Add `GitBranch` to lucide imports. Add repos nav item:

```typescript
const nav = [
  { href: "/dashboard", label: "Cost Overview", icon: BarChart2, exact: true },
  { href: "/commits", label: "Commits", icon: GitCommit },
  { href: "/estimates", label: "PR Impact", icon: FileText },
  { href: "/repos", label: "Repos", icon: GitBranch },
  { href: "/settings", label: "Services", icon: Settings },
];
```

Replace the footer div with the UserMenu:

```tsx
import { UserMenu } from "@/components/user-menu";

// Replace the footer <div> with:
<div className="px-3 py-3 border-t border-border">
  <UserMenu />
</div>
```

- [ ] **Step 3: Commit**

```bash
git add web/components/user-menu.tsx web/components/sidebar.tsx
git commit -m "feat: add user menu to sidebar + repos nav item"
```

---

## Task 9: Frontend — Connected Repos Page

**Files:**
- Create: `web/app/(dashboard)/repos/page.tsx`

- [ ] **Step 1: Create the repos page**

```tsx
"use client";

import { useEffect, useState } from "react";
import { api, type ConnectedRepo } from "@/lib/api";
import { Plus, Trash2, GitBranch, X } from "lucide-react";

export default function ReposPage() {
  const [repos, setRepos] = useState<ConnectedRepo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [repoName, setRepoName] = useState("");
  const [branch, setBranch] = useState("main");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);

  async function load() {
    try {
      setRepos(await api.repos.list());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.repos.connect(repoName.trim(), branch.trim());
      setRepoName("");
      setBranch("main");
      setShowForm(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnect(id: number) {
    if (!confirm("Disconnect this repo?")) return;
    setDeleting(id);
    try {
      await api.repos.disconnect(id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="p-8 max-w-[1400px]">
      <div className="mb-8 flex items-start justify-between animate-fade-in-up stagger-1">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="h-px w-6 bg-gradient-to-r from-primary to-accent-secondary" />
            <span className="text-[10px] text-primary uppercase tracking-[0.2em] font-mono font-medium">Integrations</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">Connected Repos</h1>
          <p className="text-sm text-muted-foreground mt-1 font-mono">GitHub repositories linked to your organization</p>
        </div>
        <button
          onClick={() => setShowForm(v => !v)}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] transition-all"
        >
          <Plus className="h-4 w-4" /> Connect Repo
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleConnect} className="bg-card rounded-[var(--radius)] border border-primary/20 p-6 mb-6 space-y-4 animate-fade-in-up relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-primary via-accent-secondary/30 to-transparent" />
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">Connect a GitHub Repository</h3>
            <button type="button" onClick={() => setShowForm(false)} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">Repository (owner/name)</label>
              <input value={repoName} onChange={e => setRepoName(e.target.value)} required placeholder="acme/backend"
                className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-muted-foreground/50" />
            </div>
            <div>
              <label className="block text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest mb-1.5">Default Branch</label>
              <input value={branch} onChange={e => setBranch(e.target.value)} placeholder="main"
                className="w-full px-3 py-2.5 rounded-[var(--radius-sm)] border border-input bg-muted text-foreground text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-muted-foreground/50" />
            </div>
          </div>
          <button type="submit" disabled={saving}
            className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-[var(--radius-sm)] text-sm font-medium hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] disabled:opacity-50 transition-all">
            {saving ? "Connecting..." : "Connect"}
          </button>
        </form>
      )}

      {error && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-[var(--radius)] p-4 text-sm text-red-400 font-mono mb-6 animate-fade-in">{error}</div>
      )}

      {loading ? (
        <div className="text-muted-foreground text-sm font-mono animate-pulse">Loading repos...</div>
      ) : repos.length === 0 ? (
        <div className="bg-card rounded-[var(--radius)] border border-border p-12 text-center animate-fade-in-up stagger-2">
          <GitBranch className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground font-mono">No repos connected yet</p>
          <p className="text-xs text-muted-foreground/60 font-mono mt-1">Connect a GitHub repo to start tracking costs</p>
        </div>
      ) : (
        <div className="bg-card rounded-[var(--radius)] border border-border overflow-hidden animate-fade-in-up stagger-2 relative">
          <div className="h-px bg-gradient-to-r from-primary/50 via-accent-secondary/15 to-transparent" />
          <div className="px-6 py-3 border-b border-border bg-muted/50 flex items-center gap-2">
            <GitBranch className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Repositories</span>
            <span className="ml-auto text-[10px] text-muted-foreground font-mono">{repos.length} connected</span>
          </div>
          <table className="w-full">
            <thead>
              <tr className="border-b border-border">
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Repository</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Branch</th>
                <th className="px-6 py-3 text-left text-[10px] font-mono font-medium text-muted-foreground uppercase tracking-widest">Connected</th>
                <th className="px-6 py-3 w-12"></th>
              </tr>
            </thead>
            <tbody>
              {repos.map((r, i) => (
                <tr key={r.id} className={`row-hover border-b border-border animate-fade-in-up stagger-${Math.min(i + 1, 8)}`}>
                  <td className="px-6 py-4">
                    <p className="text-sm font-medium text-foreground font-mono">{r.github_full_name}</p>
                  </td>
                  <td className="px-6 py-4">
                    <span className="px-2 py-0.5 bg-secondary text-muted-foreground rounded-[var(--radius-sm)] text-[11px] font-mono border border-border">
                      {r.github_default_branch ?? "main"}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-muted-foreground font-mono">
                    {new Date(r.connected_at).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button onClick={() => handleDisconnect(r.id)} disabled={deleting === r.id}
                      className="text-muted-foreground hover:text-red-400 transition-colors disabled:opacity-50 p-1">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add web/app/\(dashboard\)/repos/
git commit -m "feat: add connected repos page"
```

---

## Task 10: Environment Setup + Enable GitHub OAuth in Supabase

**Manual steps — not code:**

- [ ] **Step 1: Set environment variables**

Add to `web/.env.local`:
```
NEXT_PUBLIC_SUPABASE_URL=https://fvhgggxkmcgdvnsereij.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key from Supabase dashboard>
```

Add to `api/.env`:
```
SUPABASE_JWT_SECRET=<jwt secret from Supabase dashboard>
```

- [ ] **Step 2: Enable GitHub OAuth in Supabase**

1. Go to Supabase Dashboard > Authentication > Providers > GitHub
2. Enable it
3. Create a GitHub OAuth App at https://github.com/settings/developers:
   - Homepage URL: `http://localhost:3000` (or your production URL)
   - Callback URL: `https://fvhgggxkmcgdvnsereij.supabase.co/auth/v1/callback`
4. Copy the Client ID and Client Secret into Supabase GitHub provider settings

- [ ] **Step 3: Set Vercel env vars for production**

```bash
vercel env add NEXT_PUBLIC_SUPABASE_URL
vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY
```

---

## Task 11: Smoke Test + Final Commit

- [ ] **Step 1: Start API and web servers**

```bash
cd api && uv run uvicorn app.main:app --reload &
cd web && npm run dev &
```

- [ ] **Step 2: Test login flow**

1. Navigate to `http://localhost:3000` — should redirect to `/login`
2. Click "Continue with GitHub" — should redirect to GitHub, then back to `/dashboard`
3. Dashboard should load (may show empty if no org-scoped data)
4. Check sidebar shows email and logout works

- [ ] **Step 3: Test repos page**

1. Navigate to `/repos`
2. Click "Connect Repo", enter `carlfakhir/optimis-labs`, click Connect
3. Repo should appear in the list
4. Disconnect should work

- [ ] **Step 4: Verify `/v1/me` returns user info**

```bash
curl -H "Authorization: Bearer <token>" http://localhost:8000/v1/me
```

- [ ] **Step 5: Final commit if any fixes needed**
