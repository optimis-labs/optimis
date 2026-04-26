/**
 * Vercel cron forwarder for the daily CUR ingest (M4).
 *
 * Vercel cron fires `Authorization: Bearer ${CRON_SECRET}` once per day
 * (configured in vercel.json). This route validates that secret, then forwards
 * the request to the FastAPI `/v1/ingest/cur/run` endpoint with the Optimis
 * API key in the header.
 *
 * Why two-hop instead of letting Vercel cron call FastAPI directly: cron only
 * sends Vercel's CRON_SECRET; we don't want to teach FastAPI to recognize that.
 * This handler bridges the auth schemes and keeps API_KEY out of the cron
 * configuration.
 */
import { NextResponse } from "next/server";

// Fail loud in prod if the API URL isn't configured — silently falling back to
// localhost would 500 the cron with no signal in logs.
const API_BASE = (() => {
  const fromEnv = process.env.NEXT_PUBLIC_API_URL;
  if (fromEnv) return fromEnv;
  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXT_PUBLIC_API_URL is required in production");
  }
  return "http://localhost:8000/v1";
})();

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Daily ingest can take several minutes when the CUR window is wide.
export const maxDuration = 300;

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const apiKey = process.env.API_KEY;

  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 500 },
    );
  }
  if (!apiKey) {
    return NextResponse.json(
      { error: "API_KEY not configured" },
      { status: 500 },
    );
  }

  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const upstream = await fetch(`${API_BASE}/ingest/cur/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      cache: "no-store",
    });

    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("cron/ingest-cur upstream fetch failed", {
      api_base: API_BASE,
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json(
      { error: "Upstream fetch failed", detail: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
