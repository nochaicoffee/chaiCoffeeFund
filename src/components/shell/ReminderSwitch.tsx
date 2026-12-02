"use client";

import { useEffect, useState } from "react";
import { deviceName, keyBytes, needsHomeScreen } from "@/lib/reminders/browser";
import { icons } from "./icons";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

type State = "checking" | "unsupported" | "home-screen" | "off" | "on";

const WORKER = "/sw.js";

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration(WORKER);
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function send(method: "POST" | "DELETE", body: unknown): Promise<void> {
  const response = await fetch("/api/push-devices", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  // A sign-in that ran out is answered with the sign-in page, not an error status.
  if (!response.ok || response.redirected) throw new Error("not saved");
}

/** Asks for permission first (an iPhone only allows asking straight from the tap), subscribes, and saves the browser. */
async function turnOn(publicKey: string): Promise<string | null> {
  if ((await Notification.requestPermission()) !== "granted") return "Notifications are blocked for this app. Allow them in your phone's settings, then try again.";
  await navigator.serviceWorker.register(WORKER);
  const registration = await navigator.serviceWorker.ready;
  // One made with an older key would refuse a new subscribe.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  try {
    await send("POST", { subscription: subscription.toJSON(), device: deviceName(navigator.userAgent) });
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
  return null;
}

async function turnOff(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await send("DELETE", { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

/**
 * "Reminders on this phone", in the phone's More sheet (ADR 0019): turns the morning notification on or off for this browser. Drawn only
 * when push is set up on the server (`publicKey`) and the browser can take it. Whether it is on is the browser's own answer, so it can
 * say On after the server lost the row; Off then On puts that right.
 */
export function ReminderSwitch({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!publicKey) return;
    let live = true;
    async function check(): Promise<State> {
      if (needsHomeScreen(navigator.userAgent, window.matchMedia("(display-mode: standalone)").matches)) return "home-screen";
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
      return (await currentSubscription()) && Notification.permission === "granted" ? "on" : "off";
    }
    check()
      .catch((): State => "unsupported")
      .then((next) => live && setState(next));
    return () => {
      live = false;
    };
  }, [publicKey]);

  if (!publicKey || state === "checking" || state === "unsupported") return null;

  async function toggle() {
    if (busy) return;
    if (state === "home-screen") {
      setNote("On iPhone, first add this app to your Home Screen (Share, then Add to Home Screen) and open it from there.");
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      if (state === "on") {
        await turnOff();
        setState("off");
      } else {
        const refused = await turnOn(publicKey!);
        if (refused) setNote(refused);
        else setState("on");
      }
    } catch {
      setNote(state === "on" ? "Couldn't turn reminders off. Try again." : "Couldn't turn reminders on. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 flex flex-col gap-1.5">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={state === "on"}
        disabled={busy}
        className={`flex min-h-11 w-full items-center gap-3 rounded-full px-3 text-left text-[13.5px] font-bold text-muted hover:bg-fill hover:text-fg disabled:opacity-60 ${FOCUS_RING}`}
      >
        {icons.bell}
        <span className="min-w-0 flex-1">Reminders on this phone</span>
        <span className={`shrink-0 rounded-full btn-edge px-2.5 py-1 text-[11.5px] font-extrabold ${state === "on" ? "bg-ink text-on-ink" : "bg-fill text-muted"}`}>
          {busy ? "…" : state === "on" ? "On" : "Off"}
        </span>
      </button>
      {note && (
        <p role="status" className="px-3 text-[11.5px] leading-snug font-semibold text-muted">
          {note}
        </p>
      )}
    </div>
  );
}
