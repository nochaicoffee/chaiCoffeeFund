import { describe, expect, it, vi } from "vitest";
import type { PushDevice } from "../sheets/types";
import { pushSettings, sendPush, type PushEnv, type PushStore, type PushTransport } from "./push";

const env: PushEnv = { VAPID_PUBLIC_KEY: "test-public", VAPID_PRIVATE_KEY: "test-private", VERCEL_PROJECT_PRODUCTION_URL: "chai.example.app" };
const message = { title: "1 due today", body: "Car loan EMI: due today" };
const today = "2026-12-02";
const device = (id: string, over: Partial<PushDevice> = {}): PushDevice => ({ id, endpoint: `https://web.push.apple.com/${id}`, p256dh: "p".repeat(87), auth: "a".repeat(22), device: "iPhone", addedOn: "2026-12-01", ...over });

function store(devices: PushDevice[]) {
  return { list: vi.fn(async () => devices), update: vi.fn(async () => ({})), remove: vi.fn(async () => {}) } satisfies PushStore;
}
const refusing = (statusCode: number) => Object.assign(new Error("refused https://web.push.apple.com/secret"), { statusCode });

describe("pushSettings", () => {
  it("is off without both keys", () => {
    expect(pushSettings({})).toBeNull();
    expect(pushSettings({ VAPID_PUBLIC_KEY: "x" })).toBeNull();
    expect(pushSettings({ VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "  " })).toBeNull();
  });

  it("names the sender by the app's address, never an email", () => {
    expect(pushSettings(env)?.subject).toBe("https://chai.example.app");
    expect(pushSettings({ ...env, VERCEL_PROJECT_PRODUCTION_URL: undefined })?.subject).toMatch(/^https:\/\//);
    expect(JSON.stringify(pushSettings(env))).not.toContain("@");
  });
});

describe("sendPush", () => {
  it("sends the title and body to each phone and marks each as having had today's", async () => {
    const s = store([device("a"), device("b")]);
    const transport = vi.fn<PushTransport>(async () => ({}));
    expect(await sendPush(message, today, env, s, { transport })).toEqual({ status: "sent", sent: 2, removed: 0, failed: 0 });
    expect(JSON.parse(transport.mock.calls[0][1])).toEqual(message);
    expect(s.update.mock.calls).toEqual([["a", { lastSentOn: today }], ["b", { lastSentOn: today }]]);
  });

  it("leaves alone a phone that already had today's, so a second run doesn't push again", async () => {
    const transport = vi.fn<PushTransport>(async () => ({}));
    expect((await sendPush(message, today, env, store([device("a", { lastSentOn: today })]), { transport })).status).toBe("already-sent");
    expect(transport).not.toHaveBeenCalled();
    const mixed = store([device("a", { lastSentOn: today }), device("b", { lastSentOn: "2026-12-01" })]);
    expect(await sendPush(message, today, env, mixed, { transport })).toMatchObject({ status: "sent", sent: 1 });
  });

  it("a test goes even after today's, and doesn't count as today's", async () => {
    const s = store([device("a", { lastSentOn: today })]);
    expect((await sendPush(message, today, env, s, { transport: async () => ({}), test: true })).sent).toBe(1);
    expect(s.update).not.toHaveBeenCalled();
  });

  it("removes a browser the push service says is gone, and still sends to the others", async () => {
    for (const code of [404, 410]) {
      const s = store([device("gone"), device("here")]);
      const transport: PushTransport = async (d) => {
        if (d.endpoint.endsWith("gone")) throw refusing(code);
      };
      expect(await sendPush(message, today, env, s, { transport })).toEqual({ status: "sent", sent: 1, removed: 1, failed: 0 });
      expect(s.remove).toHaveBeenCalledWith("gone");
    }
  });

  it("with only gone browsers, ends as no-devices, not a failure", async () => {
    const s = store([device("gone")]);
    expect(await sendPush(message, today, env, s, { transport: async () => { throw refusing(410); } })).toEqual({ status: "no-devices", sent: 0, removed: 1, failed: 0 });
  });

  it("reports another refusal without removing the phone or marking it, and never says the address", async () => {
    const s = store([device("a"), device("b")]);
    const transport: PushTransport = async (d) => {
      if (d.endpoint.endsWith("a")) throw refusing(500);
    };
    const result = await sendPush(message, today, env, s, { transport });
    expect(result).toEqual({ status: "error", sent: 1, removed: 0, failed: 1, reason: "the push service answered 500" });
    expect(s.remove).not.toHaveBeenCalled();
    expect(s.update.mock.calls).toEqual([["b", { lastSentOn: today }]]);
    const network = await sendPush(message, today, env, store([device("a")]), { transport: async () => { throw new Error("ECONNRESET https://web.push.apple.com/secret"); } });
    expect(network.reason).toBe("the message couldn't be sent: the push service wasn't reached, or the VAPID keys are malformed");
  });

  it("points at the keys on 401 or 403, and keeps the row", async () => {
    for (const code of [401, 403]) {
      const s = store([device("a")]);
      const result = await sendPush(message, today, env, s, { transport: async () => { throw refusing(code); } });
      expect(result.reason).toContain("check the VAPID keys");
      expect(s.remove).not.toHaveBeenCalled();
    }
  });

  it("still counts a delivered push when its row can't be marked", async () => {
    const s = store([device("a")]);
    s.update.mockRejectedValue(new Error("quota"));
    expect(await sendPush(message, today, env, s, { transport: async () => ({}) })).toMatchObject({ status: "sent", sent: 1, failed: 0 });
  });

  it("reads nothing when push is off, and says so when the tab can't be read", async () => {
    const s = store([device("a")]);
    expect((await sendPush(message, today, {}, s)).status).toBe("off");
    expect(s.list).not.toHaveBeenCalled();
    s.list.mockRejectedValue(new Error("no tab"));
    expect(await sendPush(message, today, env, s)).toMatchObject({ status: "error", reason: "the PushDevices tab couldn't be read" });
    expect((await sendPush(message, today, env, store([]))).status).toBe("no-devices");
  });
});
