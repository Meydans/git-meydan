import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { appUrl } from "../../../../lib/auth/google";
import { createSession } from "../../../../lib/auth/session";
import { APP_SESSION_SECONDS, verifyAppCode } from "../../../../lib/auth/token";
import { safePath } from "../../../../lib/safe-path";

// The last step of signing in to the Android app. Google sign-in runs in the phone's browser,
// which hands the app a short-lived code; the app trades it here for its own session. The code is
// tied to a secret only the app knows (PKCE), so another app that catches it can't use it.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const code = await verifyAppCode(params.get("code") ?? undefined);
  const challenge = createHash("sha256").update(params.get("verifier") ?? "").digest("base64url");
  if (!code || code.challenge !== challenge) return NextResponse.redirect(`${appUrl()}/login?error=failed`);
  await createSession(code.email, APP_SESSION_SECONDS);
  return NextResponse.redirect(`${appUrl()}${safePath(code.next)}`);
}
