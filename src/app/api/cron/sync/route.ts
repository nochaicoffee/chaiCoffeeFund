import { NextResponse } from "next/server";
import { POST as syncAccountStatements } from "@/app/api/account-statements/sync/route";
import { POST as refreshPrices } from "@/app/api/prices/refresh/route";
import { POST as sendReminders } from "@/app/api/reminders/send/route";
import { POST as syncCardStatements } from "@/app/api/statements/sync/route";
import { hasValidCronSecret } from "@/lib/auth/gate";
import { GMAIL_SETTINGS } from "@/lib/setup/envChecks";
import { runInRounds, type RoundsReport } from "@/lib/statementIngestion/rounds";

/** The price refresh, then both syncs, several rounds each: Vercel Hobby allows a function up to 300 seconds. */
export const maxDuration = 300;
/**
 * A round takes up to about 65 seconds (45 of reading, then writing), so no round of either sync
 * starts after 200 seconds and the last one ends inside 300. The account sync gets what the card
 * sync leaves, but the card sync stops starting rounds at 100 seconds so it can't use it all.
 * Both are counted from the start of the run, so time the price refresh took comes out of the
 * syncs' windows, never out of the 300 seconds.
 */
const ALL_SYNCS_START_NO_LATER_THAN_MS = 200_000;
const CARD_SYNC_START_NO_LATER_THAN_MS = 100_000;
const MAX_ROUNDS = 10;

/** What the price refresh did, as counts: no tickers, so the cron log doesn't list what he holds. */
export interface PricesReport {
  ok: boolean;
  /**
   * "done", "already-running" (a refresh from the button was running in this instance; not a failure) or "error".
   * The refresh's lock is per instance, so one running in another instance isn't seen: both may save the same day,
   * and the price series keeps one close per day (`compactSeries`).
   */
  status: string;
  added: number;
  /** Tickers whose source was down or answered badly; each was left as it was. */
  failed: number;
  /** Tickers whose saved days now read differently at the source (a split, usually). A warning, not a failure. */
  drifted: number;
}

/** What the reminders step did (ADR 0019): how many there were and what became of each channel. Counts only, never what is due. */
export interface RemindersReport {
  ok: boolean;
  reminders: number;
  /** sent, already-sent, nothing-to-send, off (no Resend key or address: not a failure) or error. */
  email: string;
  /** The same for the phone push, plus no-devices. */
  push: string;
}

/** Calls one of the sync routes in-process, as the scheduled script called it over HTTP, and reads its answer. */
function round(path: string, handler: (request: Request) => Promise<Response>) {
  return async () => {
    const response = await handler(new Request(`http://cron.internal${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trigger: "Scheduled" }) }));
    const body = (await response.json().catch(() => null)) as { status?: unknown; remaining?: unknown } | null;
    return { ok: response.ok, status: typeof body?.status === "string" ? body.status : "error", remaining: typeof body?.remaining === "number" ? body.remaining : 0 };
  };
}

/**
 * The price refresh behind the Refresh prices button (ADR 0013), called in-process. A ticker that
 * failed makes the run a failure, so Vercel's cron log shows it, as `npm run refresh-prices` exits
 * 1 for it; the tickers that worked are saved either way.
 */
async function pricesRefresh(): Promise<PricesReport> {
  const response = await refreshPrices(new Request("http://cron.internal/api/prices/refresh", { method: "POST" }));
  if (response.status === 409) return { ok: true, status: "already-running", added: 0, failed: 0, drifted: 0 };
  const body = (await response.json().catch(() => null)) as { added?: unknown; failed?: unknown; drifted?: unknown } | null;
  const count = (value: unknown) => (typeof value === "number" ? value : 0);
  const failedTickers = count(body?.failed);
  if (!response.ok || body === null) return { ok: false, status: "error", added: 0, failed: 0, drifted: 0 };
  return { ok: failedTickers === 0, status: "done", added: count(body.added), failed: failedTickers, drifted: count(body.drifted) };
}

/**
 * The morning reminders behind `POST /api/reminders/send`, called in-process. Only a send that failed is a failure; a quiet day, a channel
 * being off and no phone having turned it on are not.
 */
async function remindersSend(): Promise<RemindersReport> {
  const response = await sendReminders(new Request("http://cron.internal/api/reminders/send", { method: "POST" }));
  const body = (await response.json().catch(() => null)) as { reminders?: unknown; email?: unknown; push?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email : "error";
  const push = typeof body?.push === "string" ? body.push : "error";
  return { ok: response.ok && email !== "error" && push !== "error", reminders: typeof body?.reminders === "number" ? body.reminders : 0, email, push };
}

/**
 * What Vercel Cron calls (vercel.json): the price refresh, the morning reminders, then the card statement sync, then the
 * bank account statement sync, each sync as many rounds as fit. Prices go first: a day's close not
 * saved is history lost, while an email the syncs had no time for is read the next day. A refresh
 * takes seconds (5.5 for 24 tickers on 2026-12-01); its fetches time out at 20 seconds each, so
 * about two minutes if every source hangs, plus its Sheets read and write. The syncs' windows count
 * from the start of the run, so a slow refresh only shortens them. Vercel Cron makes a GET and sends `Authorization: Bearer
 * $CRON_SECRET`; the proxy checks it, and it's checked again here so the route is safe even if the
 * proxy's matcher ever changes. Each step is the route behind its button, so the syncs keep their
 * own record in the SyncRuns tab, their duplicate checks and their cache invalidation, and the
 * refresh never writes a saved day twice. The answer has counts only (no subjects, amounts, names
 * or tickers), and is a 500 if any step failed, so Vercel's cron log shows it; a step that failed
 * doesn't stop the others. A sync that found no time left reports "not-started" with 0 rounds,
 * which isn't a failure: the next day's run picks it up. With no Gmail setting at all the syncs
 * report "not-configured" and only the prices are refreshed. The reminders (ADR 0019) go second, before the syncs, so a slow sync can
 * never cost a morning's reminder: what they read (bills to pay, EMIs, premiums) comes from what he marks paid, not from the syncs.
 */
export async function GET(request: Request) {
  if (!(await hasValidCronSecret(request.headers.get("authorization"), process.env))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  }
  const startedAt = Date.now();
  const prices = await pricesRefresh().catch((): PricesReport => ({ ok: false, status: "error", added: 0, failed: 0, drifted: 0 }));
  const reminders = await remindersSend().catch((): RemindersReport => ({ ok: false, reminders: 0, email: "error", push: "error" }));
  if (gmailUnused(process.env)) {
    return NextResponse.json({ prices, reminders, cards: NOT_CONFIGURED, accounts: NOT_CONFIGURED }, { status: prices.ok && reminders.ok ? 200 : 500 });
  }
  const cards: RoundsReport = await runInRounds(round("/api/statements/sync", syncCardStatements), {
    startNoLaterThan: startedAt + CARD_SYNC_START_NO_LATER_THAN_MS,
    maxRounds: MAX_ROUNDS,
  }).catch(failed);
  const accounts: RoundsReport = await runInRounds(round("/api/account-statements/sync", syncAccountStatements), {
    startNoLaterThan: startedAt + ALL_SYNCS_START_NO_LATER_THAN_MS,
    maxRounds: MAX_ROUNDS,
  }).catch(failed);
  return NextResponse.json({ prices, reminders, cards, accounts }, { status: prices.ok && reminders.ok && cards.ok && accounts.ok ? 200 : 500 });
}

/** No Gmail setting filled in: the import isn't used, so there's nothing to sync (only some filled in is a mistake, and fails). */
function gmailUnused(env: NodeJS.ProcessEnv): boolean {
  return GMAIL_SETTINGS.every((name) => !env[name]?.trim());
}

/** The syncs' report when the Gmail import isn't used: nothing to do, not a failure. */
const NOT_CONFIGURED: RoundsReport = { ok: true, status: "not-configured", remaining: 0, rounds: 0 };

/** A sync that threw is reported as a failure of its own and doesn't stop the other one running. */
function failed(): RoundsReport {
  return { ok: false, status: "error", remaining: 0, rounds: 0 };
}
