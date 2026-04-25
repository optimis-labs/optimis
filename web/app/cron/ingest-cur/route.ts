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

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/v1";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Daily ingest can take several minutes when the CUR window is wide.
export const maxDuration = 300;

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}

async function handle(req: Request) {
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
}
