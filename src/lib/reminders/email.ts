import type { EmailMessage } from "./messages";

/**
 * Sends the morning reminder email through Resend (docs/adr/0019-reminders.md, step 2). One request, no SDK: `POST /emails` with the key
 * as a bearer token. The key is a host setting (`RESEND_API_KEY`), never in the repo; without it email is simply off.
 *
 * Once a day per address, however often the cron or the button runs: the request carries an `Idempotency-Key` for the day, which Resend
 * keeps for 24 hours. The same key with the same email gives back the first send; with a different email (something was marked paid in
 * between) Resend answers 409 `invalid_idempotent_request`, which means it was already sent today.
 */

export const RESEND_URL = "https://api.resend.com/emails";
/** Resend's shared sender: needs no domain of his, and can only send to the address the Resend account was made with. */
export const DEFAULT_FROM = "chaiCoffeeFund <onboarding@resend.dev>";
const TIMEOUT_MS = 15_000;

export interface EmailEnv {
  RESEND_API_KEY?: string;
  /** Where the reminders go. Without it, the one address allowed to sign in (`ALLOWED_EMAIL`). */
  REMINDER_EMAIL_TO?: string;
  /** A sender on a domain verified in Resend; without it, Resend's shared sender. */
  REMINDER_EMAIL_FROM?: string;
  ALLOWED_EMAIL?: string;
  /** Set by Vercel: the app's own address, for the link at the foot of the email. */
  VERCEL_PROJECT_PRODUCTION_URL?: string;
}

export type EmailOutcome =
  | { status: "sent"; id: string | null }
  | { status: "already-sent" }
  | { status: "off"; reason: string }
  | { status: "error"; reason: string };

export interface EmailSettings {
  key: string;
  to: string;
  from: string;
  appUrl: string | null;
}

/** What sending needs, or why email is off. Off is not a failure: a copy without Resend just doesn't email. */
export function emailSettings(env: EmailEnv): EmailSettings | { off: string } {
  const key = env.RESEND_API_KEY?.trim();
  if (!key) return { off: "RESEND_API_KEY isn't set" };
  const to = (env.REMINDER_EMAIL_TO?.trim() || env.ALLOWED_EMAIL?.trim()) ?? "";
  if (!to) return { off: "no address to send to: set REMINDER_EMAIL_TO or ALLOWED_EMAIL" };
  const host = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return { key, to, from: env.REMINDER_EMAIL_FROM?.trim() || DEFAULT_FROM, appUrl: host ? `https://${host.replace(/^https?:\/\//, "")}` : null };
}

/** The email's text with a link to the app at the foot, when its address is known. */
export function emailBody(message: EmailMessage, appUrl: string | null): string {
  return appUrl ? `${message.text}\n\nOpen chaiCoffeeFund: ${appUrl}` : message.text;
}

/** A refusal worth one more try: Resend's server trouble or rate limit, or no answer at all. Never a bad key or address. */
const TRANSIENT = new Set([429, 500, 502, 503, 504]);
export const RETRY_AFTER_MS = 5_000;

/**
 * Sends `message` once for `idempotencyKey`, trying once more after `RETRY_AFTER_MS` when Resend is down, slow or rate-limited (the cron
 * runs once a day, so a lost try is a lost morning). The retry carries the same key, so even if the first try did send, it can't send twice. The answer never carries the key or the address: only what happened, and Resend's error name
 * when it refused (`validation_error` for a bad key or an address the shared sender can't reach, `rate_limit_exceeded`, and so on).
 */
export async function sendEmail(
  message: EmailMessage, idempotencyKey: string, env: EmailEnv, fetchImpl: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<EmailOutcome> {
  const settings = emailSettings(env);
  if ("off" in settings) return { status: "off", reason: settings.off };
  const first = await sendOnce(message, idempotencyKey, settings, fetchImpl);
  if (!first.transient) return first.outcome;
  await wait(RETRY_AFTER_MS);
  return (await sendOnce(message, idempotencyKey, settings, fetchImpl)).outcome;
}

async function sendOnce(message: EmailMessage, idempotencyKey: string, settings: EmailSettings, fetchImpl: typeof fetch): Promise<{ outcome: EmailOutcome; transient: boolean }> {
  let response: Response;
  try {
    response = await fetchImpl(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.key}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from: settings.from, to: [settings.to], subject: message.subject, text: emailBody(message, settings.appUrl) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    return { outcome: { status: "error", reason: error instanceof Error && error.name === "TimeoutError" ? "Resend took too long" : "Resend couldn't be reached" }, transient: true };
  }
  const body = (await response.json().catch(() => null)) as { id?: unknown; name?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name : null;
  if (response.ok) return { outcome: { status: "sent", id: typeof body?.id === "string" ? body.id : null }, transient: false };
  if (response.status === 409 && name === "invalid_idempotent_request") return { outcome: { status: "already-sent" }, transient: false };
  // The same key still being sent (another try in flight) is worth waiting for too.
  const transient = TRANSIENT.has(response.status) && name !== "daily_quota_exceeded" && name !== "monthly_quota_exceeded" || name === "concurrent_idempotent_requests";
  return { outcome: { status: "error", reason: `Resend answered ${response.status}${name ? ` ${name}` : ""}` }, transient };
}

/** The day's key: one reminder email a day. A test send gets its own key each time, so it can be repeated. */
export const dailyEmailKey = (today: string): string => `chai-reminders-email-${today}`;
