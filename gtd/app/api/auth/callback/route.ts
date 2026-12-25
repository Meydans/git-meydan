import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { safePath } from "../../../../lib/safe-path";
import { isAllowed } from "../../../../lib/auth/allowlist";
import { appUrl, emailFromCode } from "../../../../lib/auth/google";
import { createSession } from "../../../../lib/auth/session";
import { OAUTH_COOKIE, signAppCode, verifyOAuthState } from "../../../../lib/auth/token";

const back = (error: string) => NextResponse.redirect(`${appUrl()}/login?error=${error}`);

// Back to the Android app. A page rather than a redirect: browsers may refuse to open an app
// without a tap, and then the button is there.
function backToApp(params: Record<string, string>) {
  const link = `gtd-app://signed-in?${new URLSearchParams(params)}`;
  return new NextResponse(
    `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>GTD</title>
<body style="font-family:sans-serif;text-align:center;padding:30vh 24px 0"><p>אפשר לחזור לאפליקציה.</p>
<p><a href="${link}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#2d7a45;color:#fff;text-decoration:none">פתיחת GTD</a></p>
<script>location.replace(document.querySelector("a").href)</script></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const store = await cookies();
  const saved = await verifyOAuthState(store.get(OAUTH_COOKIE)?.value);
  store.delete({ name: OAUTH_COOKIE, path: "/api/auth" });
  const fail = (error: string) => (saved?.app ? backToApp({ error }) : back(error));

  const code = params.get("code");
  if (params.get("error") || !code || !saved || params.get("state") !== saved.state) {
    return fail("failed");
  }

  let email: string;
  try {
    email = await emailFromCode(code, saved.verifier, saved.nonce);
  } catch (error) {
    console.error(error);
    return fail("failed");
  }
  if (!isAllowed(email)) return fail("denied");
  // The session belongs to the app, not to this browser.
  if (saved.app) return backToApp({ code: await signAppCode({ email, challenge: saved.app, next: safePath(saved.next) }) });

  await createSession(email);
  return NextResponse.redirect(`${appUrl()}${safePath(saved.next)}`);
}
