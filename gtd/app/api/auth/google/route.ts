import { safePath } from "../../../../lib/safe-path";
import { NextResponse } from "next/server";
import { authorizeUrl, newChallenge } from "../../../../lib/auth/google";
import { OAUTH_COOKIE, OAUTH_SECONDS, signOAuthState } from "../../../../lib/auth/token";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const next = safePath(params.get("next"));
  // Set by the Android app: the challenge its sign-in code will be tied to.
  const app = params.get("app") ?? undefined;
  if (app !== undefined && !/^[\w-]{43}$/.test(app)) return new NextResponse("Bad request", { status: 400 });
  const c = newChallenge();
  const res = NextResponse.redirect(authorizeUrl(c));
  res.cookies.set(OAUTH_COOKIE, await signOAuthState({ ...c, next, ...(app && { app }) }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth",
    maxAge: OAUTH_SECONDS,
  });
  return res;
}
