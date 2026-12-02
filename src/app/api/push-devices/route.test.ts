import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const repo = { list: vi.fn(), create: vi.fn(), update: vi.fn(), removeWhere: vi.fn() };
vi.mock("@/lib/sheets/pushDevices", async () => {
  const { z } = await import("zod");
  const { isPushEndpoint } = await import("@/lib/reminders/pushEndpoint");
  return {
    pushDevicesRepository: repo,
    createPushDeviceSchema: z.object({ endpoint: z.string().refine(isPushEndpoint), p256dh: z.string().min(16), auth: z.string().min(16), device: z.string().min(1).max(40), addedOn: z.string() }),
  };
});
vi.mock("@/lib/format/date", async (actual) => ({ ...(await actual<typeof import("@/lib/format/date")>()), todayIso: () => "2026-12-02" }));

const { POST, DELETE } = await import("./route");

const endpoint = "https://web.push.apple.com/abc";
const subscription = { endpoint, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } };
const call = (handler: typeof POST, body: unknown) => handler(new Request("http://app.example/api/push-devices", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

beforeEach(() => {
  repo.list.mockReset().mockResolvedValue([]);
  repo.create.mockReset().mockResolvedValue({});
  repo.update.mockReset().mockResolvedValue({});
  repo.removeWhere.mockReset().mockResolvedValue(1);
});

describe("POST /api/push-devices", () => {
  it("saves a new browser and answers without its address or keys", async () => {
    const res = await call(POST, { subscription, device: "iPhone" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    expect(repo.create).toHaveBeenCalledWith({ endpoint, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, device: "iPhone", addedOn: "2026-12-02" });
  });

  it("updates the row of a browser it already has instead of adding a second", async () => {
    repo.list.mockResolvedValue([{ id: "d1", endpoint }]);
    const res = await call(POST, { subscription, device: "iPhone" });
    expect(res.status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith("d1", { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, device: "iPhone" });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("refuses an address that isn't a push service, and junk, writing nothing", async () => {
    for (const body of [{ subscription: { ...subscription, endpoint: "https://evil.example/x" }, device: "iPhone" }, { subscription: { endpoint }, device: "iPhone" }, {}, "not json"]) {
      expect((await call(POST, body)).status).toBe(400);
    }
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/push-devices", () => {
  it("forgets only the browser named", async () => {
    expect((await call(DELETE, { endpoint })).status).toBe(200);
    const match = repo.removeWhere.mock.calls[0][0] as (row: { endpoint: string }) => boolean;
    expect(match({ endpoint })).toBe(true);
    expect(match({ endpoint: "https://web.push.apple.com/other" })).toBe(false);
  });

  it("removes nothing without an address, so an empty call can't match every row", async () => {
    for (const body of [{}, { endpoint: "" }, "x"]) expect((await call(DELETE, body)).status).toBe(400);
    expect(repo.removeWhere).not.toHaveBeenCalled();
  });
});
