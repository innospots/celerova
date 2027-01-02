import { withKvRoute } from "../../../../backend/kv-route";
import { NextResponse } from "next/server";

import { SESSION_COOKIE } from "@/backend/session";
import { corsHeaders, corsPreflight } from "@/backend/cors";

/** 演示登出：清会话 cookie */
async function POST__Inner(request: Request) {
  const response = NextResponse.json(
    { ok: true },
    { headers: corsHeaders(request) },
  );
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

/** 预检（跨源 POST JSON） */
export const OPTIONS = corsPreflight;

export const POST = withKvRoute(POST__Inner);
