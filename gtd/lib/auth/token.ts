import { SignJWT, jwtVerify } from "jose";
import { isAllowed } from "./allowlist";

// No "server-only" here: the proxy and route handlers both import this file.
export const SESSION_COOKIE = "gtd_session";
export const OAUTH_COOKIE = "gtd_oauth";
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
// The Android app: its widget and reminder need a session while it stays closed for weeks.
export const APP_SESSION_SECONDS = 90 * 24 * 60 * 60;
export const OAUTH_SECONDS = 10 * 60;
const APP_CODE_SECONDS = 2 * 60;

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

type Kind = "session" | "oauth" | "app";

async function sign(kind: Kind, claims: Record<string, string>, seconds: number) {
  return new SignJWT({ ...claims, kind })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${seconds}s`)
    .sign(key());
}

async function verify(kind: Kind, token: string | undefined) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    return payload.kind === kind ? payload : null;
  } catch {
    return null;
  }
}

export const signSession = (email: string, seconds = SESSION_SECONDS) => sign("session", { email }, seconds);

// Returns the email only while it is still on the allowlist, so removing an address revokes its sessions.
export async function verifySessionToken(token: string | undefined): Promise<string | null> {
  const payload = await verify("session", token);
  const email = payload?.email;
  return typeof email === "string" && isAllowed(email) ? email : null;
}

export const signOAuthState = (claims: { state: string; verifier: string; nonce: string; next?: string; app?: string }) =>
  sign("oauth", claims, OAUTH_SECONDS);

export async function verifyOAuthState(token: string | undefined) {
  const payload = await verify("oauth", token);
  if (!payload) return null;
  const { state, verifier, nonce, next, app } = payload;
  return typeof state === "string" && typeof verifier === "string" && typeof nonce === "string"
    ? { state, verifier, nonce, next: typeof next === "string" ? next : "/", app: typeof app === "string" ? app : undefined }
    : null;
}

// What the browser hands to the Android app after sign-in (see app/api/auth/app/route.ts).
export const signAppCode = (claims: { email: string; challenge: string; next: string }) => sign("app", claims, APP_CODE_SECONDS);

export async function verifyAppCode(token: string | undefined) {
  const payload = await verify("app", token);
  if (!payload) return null;
  const { email, challenge, next } = payload;
  return typeof email === "string" && isAllowed(email) && typeof challenge === "string" ? { email, challenge, next } : null;
}
