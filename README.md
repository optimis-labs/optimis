# Optimis

Cloud cost attribution platform — ties AWS infrastructure costs to the code changes that caused them. Estimates cost impact before code ships.

**Stack:** Next.js 16 (App Router) · FastAPI · PostgreSQL · Vercel · Railway

---

## What it does

- Attributes every cost change to a specific commit and service
- Shows 30/7/90-day cost trends per service with sparklines
- Estimates cost delta for pull requests before merge
- CI/CD gate that blocks PRs that spike costs above a threshold

---

## Local development

### Prerequisites

- Node.js 20+
- Python 3.12+
- [uv](https://docs.astral.sh/uv/getting-started/installation/) — `curl -LsSf https://astral.sh/uv/install.sh | sh`
- A PostgreSQL database (see [Deploy](#deploy) to spin one up on Railway for free)

### 1. Clone

```bash
git clone https://github.com/carlfakhir/optimis-labs.git
cd optimis-labs
```

### 2. API

```bash
cd api

# Create .env from example
cp .env.example .env
# Fill in DATABASE_URL (see Deploy → Railway below for a free cloud Postgres)

# Install dependencies
uv sync

# Run migrations
uv run alembic upgrade head

# Seed demo data (Acme Corp — 4 services, 90 days of cost history)
uv run python -m seed.seed

# Start API
uv run uvicorn app.main:app --reload --port 8000
```

API is now at **http://localhost:8000** · Docs at **http://localhost:8000/docs**

### 3. Frontend

```bash
cd web

# Create .env.local from example
cp .env.example .env.local

# Install dependencies
npm install

# Start dev server
npm run dev
```

Frontend is now at **http://localhost:3000**

---

## Deploy

### Database — Railway (free tier)

1. Create a free account at [railway.app](https://railway.app)
2. New project → Add service → Database → PostgreSQL
3. Copy the `DATABASE_URL` from the Variables tab

### Backend — Railway

The `api/` directory includes a `railway.toml` and `Dockerfile` — Railway auto-detects and deploys it.

1. In your Railway project, add a new service → GitHub repo → select `optimis` → set root to `api/`
2. Add env var: `DATABASE_URL` (from your Railway Postgres service)
3. Railway runs migrations automatically on deploy (see `Dockerfile`)

### Frontend — Vercel

```bash
# Install Vercel CLI
npm i -g vercel

# From repo root
vercel

# Add your deployed API URL as an env var
vercel env add NEXT_PUBLIC_API_URL production
# Enter: https://your-railway-api-url.railway.app
```

Or connect via the Vercel dashboard → Import Git Repository → `carlfakhir/optimis-labs`.

---

## Project structure

```
optimis/
├── api/                  # FastAPI backend
│   ├── app/
│   │   ├── main.py       # App entry point, CORS, router registration
│   │   ├── config.py     # Settings (DATABASE_URL, API_KEY)
│   │   ├── database.py   # SQLAlchemy engine + session
│   │   ├── models/       # ORM models (Service, CostRecord, Commit, etc.)
│   │   ├── routes/       # API endpoints (services, costs, commits, estimates)
│   │   ├── schemas/      # Pydantic request/response schemas
│   │   └── services/     # Business logic
│   ├── alembic/          # DB migrations
│   ├── seed/             # Demo data (Acme Corp scenario)
│   ├── Dockerfile
│   └── railway.toml
│
├── web/                  # Next.js 16 frontend
│   ├── app/
│   │   ├── dashboard/
│   │   │   ├── page.tsx          # Cost overview (30d spend, trends)
│   │   │   ├── commits/          # Commit attribution table
│   │   │   ├── estimates/        # PR impact log
│   │   │   ├── services/[id]/    # Per-service detail + charts
│   │   │   └── settings/         # Service registry CRUD
│   │   └── layout.tsx
│   ├── components/
│   │   ├── sidebar.tsx
│   │   └── sparkline.tsx
│   └── lib/
│       ├── api.ts        # Typed API client
│       └── utils.ts      # fmt$, fmtDate, etc.
│
├── vercel.json           # Vercel project config
└── CLAUDE.md             # AI context for this repo
```

---

## Environment variables

### API (`api/.env`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | yes | — | PostgreSQL connection string |
| `API_KEY` | no | `dev-secret-key` | Bearer token for ingest endpoints |
| `ENVIRONMENT` | no | `development` | `development` or `production` |

### Frontend (`web/.env.local`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | yes | `http://localhost:8000` | URL of the FastAPI backend |
| `OPTIMIS_API_KEY` | no | `dev-secret-key` | Passed to ingest webhook calls |
