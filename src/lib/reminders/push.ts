import webpush from "web-push";
import type { PushDevice } from "../sheets/types";
import type { PushMessage } from "./messages";

/**
 * Sends the morning reminder to the phones that asked for it (docs/adr/0019-reminders.md, step 3): standard Web Push, signed with the
 * app's own VAPID keys, no other service. The keys are host settings, never in the repo; without both, push is off.
 */

export interface PushEnv {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** Set by Vercel: the app's own address, which the push service is given as who is sending. */
  VERCEL_PROJECT_PRODUCTION_URL?: string;
}

export interface PushSettings {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Who sends, as the push services require: the app's address. Never his email, which would go to Apple or Google with every message. */
const FALLBACK_SUBJECT = "https://github.com/nochaicoffee/chaiCoffeeFund";
/** A reminder is stale by the next one: the push service gives up on an unreached phone after this long. */
const TTL_SECONDS = 12 * 60 * 60;
const TIMEOUT_MS = 10_000;

export function pushSettings(env: PushEnv): PushSettings | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const host = env.VERCEL_PROJECT_PRODUCTION_URL?.trim().replace(/^https?:\/\//, "");
  return { publicKey, privateKey, subject: host ? `https://${host}` : FALLBACK_SUBJECT };
}

/** One message to one browser. Rejects with a `statusCode` when the push service refuses. */
export type PushTransport = (device: Pick<PushDevice, "endpoint" | "p256dh" | "auth">, payload: string, settings: PushSettings) => Promise<unknown>;

const webPushTransport: PushTransport = (device, payload, settings) =>
  webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, {
    vapidDetails: { subject: settings.subject, publicKey: settings.publicKey, privateKey: settings.privateKey },
    TTL: TTL_SECONDS,
    timeout: TIMEOUT_MS,
  });

export interface PushStore {
  list: () => Promise<PushDevice[]>;
  update: (id: string, patch: { lastSentOn: string }) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}

/** sent: at least one phone got it now. already-sent: every phone had today's. no-devices: none has turned it on. */
export type PushStatus = "sent" | "already-sent" | "no-devices" | "off" | "error";

export interface PushOutcome {
  status: PushStatus;
  sent: number;
  /** Phones the push service said are gone; their rows were removed. */
  removed: number;
  failed: number;
  /** Why, in words with no address or key in them. */
  reason?: string;
}

/** Why a send failed, with what to do when it looks like the keys: no address or key in it. */
function failureReason(code: unknown): string {
  if (code === 401 || code === 403) return `the push service answered ${code}: check the VAPID keys, and if they were changed turn reminders off and on again on each phone`;
  if (typeof code === "number") return `the push service answered ${code}`;
  return "the message couldn't be sent: the push service wasn't reached, or the VAPID keys are malformed";
}

const outcome = (status: PushStatus, over: Partial<PushOutcome> = {}): PushOutcome => ({ status, sent: 0, removed: 0, failed: 0, ...over });

/**
 * Sends `message` to every phone, one at a time (they share one tab, and writes to a tab race). A phone that already had today's is left
 * alone unless `test`; a test doesn't count as today's, so the real one still goes. A browser the push service no longer knows (404 or
 * 410) has its row removed. One phone failing doesn't stop the others.
 */
export async function sendPush(
  message: PushMessage, today: string, env: PushEnv, store: PushStore, options: { test?: boolean; transport?: PushTransport } = {},
): Promise<PushOutcome> {
  const settings = pushSettings(env);
  if (!settings) return outcome("off", { reason: "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY aren't both set" });
  const transport = options.transport ?? webPushTransport;
  let devices: PushDevice[];
  try {
    devices = await store.list();
  } catch {
    return outcome("error", { reason: "the PushDevices tab couldn't be read" });
  }
  if (devices.length === 0) return outcome("no-devices");
  const due = options.test ? devices : devices.filter((d) => d.lastSentOn !== today);
  if (due.length === 0) return outcome("already-sent");

  const payload = JSON.stringify({ title: message.title, body: message.body });
  const gone: PushDevice[] = [];
  let sent = 0;
  let failed = 0;
  let reason: string | undefined;
  for (const device of due) {
    try {
      await transport(device, payload, settings);
      sent += 1;
    } catch (error) {
      const code = (error as { statusCode?: unknown } | null)?.statusCode;
      if (code === 404 || code === 410) gone.push(device);
      else {
        failed += 1;
        reason = failureReason(code);
      }
      continue;
    }
    // Sent already: a row that can't be marked must not turn a delivered reminder into a failure.
    if (!options.test) await store.update(device.id, { lastSentOn: today }).catch(() => {});
  }
  let removed = 0;
  for (const device of gone) await store.remove(device.id).then(() => (removed += 1)).catch(() => {});

  const status: PushStatus = failed > 0 ? "error" : sent > 0 ? "sent" : "no-devices";
  return outcome(status, { sent, removed, failed, ...(reason ? { reason } : {}) });
}
