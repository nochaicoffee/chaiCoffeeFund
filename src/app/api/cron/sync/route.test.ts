import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CRON, stubHostedEnv } from "@/lib/auth/google.testutil";
import { GMAIL_SETTINGS } from "@/lib/setup/envChecks";

vi.mock("server-only", () => ({}));
const cards = vi.fn();
const accounts = vi.fn();
const prices = vi.fn();
const reminders = vi.fn();
vi.mock("@/app/api/statements/sync/route", () => ({ POST: (request: Request) => cards(request) }));
vi.mock("@/app/api/account-statements/sync/route", () => ({ POST: (request: Request) => accounts(request) }));
vi.mock("@/app/api/prices/refresh/route", () => ({ POST: (request: Request) => prices(request) }));
vi.mock("@/app/api/reminders/send/route", () => ({ POST: (request: Request) => reminders(request) }));

const { GET } = await import("./route");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const call = (headers: Record<string, string> = { authorization: `Bearer ${CRON}` }) => GET(new Request("https://app.example/api/cron/sync", { headers }));

beforeEach(() => {
  stubHostedEnv((name, value) => vi.stubEnv(name, value));
  for (const name of GMAIL_SETTINGS) vi.stubEnv(name, "set");
  // A fresh Response on every call: a body can be read only once, and several tests call the route more than once.
  cards.mockReset().mockImplementation(async () => json({ status: "done", outcomes: [], remaining: 0 }));
  accounts.mockReset().mockImplementation(async () => json({ status: "done", outcomes: [], remaining: 0, dryRun: false }));
  prices.mockReset().mockImplementation(async () => json({ dryRun: false, added: 24, failed: 0, drifted: 0, tickers: [{ ticker: "TARSONS.NS", added: 1 }] }));
  reminders.mockReset().mockImplementation(async () => json({ today: "2026-12-01", reminders: 2, email: "sent", push: "no-devices" }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/sync", () => {
  it("refuses a call without the cron secret, and runs nothing", async () => {
    const bad: Record<string, string>[] = [{}, { authorization: "Bearer wrong" }, { authorization: `Basic ${CRON}` }];
    for (const headers of bad) {
      expect((await call(headers)).status).toBe(401);
    }
    expect(cards).not.toHaveBeenCalled();
    expect(accounts).not.toHaveBeenCalled();
    expect(prices).not.toHaveBeenCalled();
    expect(reminders).not.toHaveBeenCalled();
  });

  it("runs the card sync and then the account sync as a scheduled run, and reports counts", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      prices: { ok: true, status: "done", added: 24, failed: 0, drifted: 0 },
      reminders: { ok: true, reminders: 2, email: "sent", push: "no-devices" },
      cards: { ok: true, status: "done", remaining: 0, rounds: 1 },
      accounts: { ok: true, status: "done", remaining: 0, rounds: 1 },
    });
    for (const [mock, path] of [[cards, "/api/statements/sync"], [accounts, "/api/account-statements/sync"]] as const) {
      const request = mock.mock.calls[0][0] as Request;
      expect(request.method).toBe("POST");
      expect(new URL(request.url).pathname).toBe(path);
      expect(await request.json()).toEqual({ trigger: "Scheduled" });
    }
  });

  it("goes on with another round while emails are left", async () => {
    cards.mockResolvedValueOnce(json({ status: "done", outcomes: [], remaining: 4 })).mockResolvedValueOnce(json({ status: "done", outcomes: [], remaining: 0 }));
    const body = await (await call()).json();
    expect(body.cards).toMatchObject({ remaining: 0, rounds: 2 });
    expect(cards).toHaveBeenCalledTimes(2);
  });

  it("is a 500 when a sync fails, but still runs the other one", async () => {
    cards.mockResolvedValue(json({ error: "Sheets quota" }, 429));
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ cards: { ok: false, rounds: 1 }, accounts: { ok: true } });
    expect(accounts).toHaveBeenCalledTimes(1);
  });

  it("is a 500 when a sync throws, and says nothing of why", async () => {
    cards.mockRejectedValue(new Error("secret detail"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret detail");
    expect(accounts).toHaveBeenCalledTimes(1);
  });

  /** The clock the route reads, moved forward by each card round. */
  function cardRoundsTake(ms: number) {
    let time = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => time);
    cards.mockImplementation(async () => {
      time += ms;
      return json({ status: "done", outcomes: [], remaining: 7 });
    });
  }

  it("stops starting card rounds after 100 s, but the account sync still runs inside the shared 200 s", async () => {
    cardRoundsTake(60_000); // rounds start at 0 and 60 s; at 120 s the card window is over
    const body = await (await call()).json();
    expect(body.cards).toMatchObject({ rounds: 2, remaining: 7 });
    expect(body.accounts).toMatchObject({ ok: true, status: "done", rounds: 1 });
  });

  it("shares one deadline: a card sync that used up the time leaves the account sync not started, and that isn't a failure", async () => {
    cardRoundsTake(250_000);
    const res = await call();
    const body = await res.json();
    expect(body.cards).toMatchObject({ rounds: 1 });
    expect(body.accounts).toEqual({ ok: true, status: "not-started", remaining: 0, rounds: 0 });
    expect(accounts).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it("refreshes prices first, as a real save (not a dry run), before either sync", async () => {
    const order: string[] = [];
    prices.mockImplementation(async (request: Request) => {
      order.push("prices");
      expect(request.method).toBe("POST");
      expect(new URL(request.url).pathname).toBe("/api/prices/refresh");
      expect(new URL(request.url).searchParams.get("dryRun")).toBeNull();
      return json({ dryRun: false, added: 3, failed: 0, drifted: 0, tickers: [] });
    });
    reminders.mockImplementation(async () => (order.push("reminders"), json({ reminders: 0, email: "nothing-to-send", push: "nothing-to-send" })));
    cards.mockImplementation(async () => (order.push("cards"), json({ status: "done", outcomes: [], remaining: 0 })));
    accounts.mockImplementation(async () => (order.push("accounts"), json({ status: "done", outcomes: [], remaining: 0 })));
    await call();
    expect(order).toEqual(["prices", "reminders", "cards", "accounts"]);
  });

  it("reports price counts only, never the tickers", async () => {
    const body = JSON.stringify(await (await call()).json());
    expect(body).not.toContain("TARSONS");
    expect(body).not.toContain("tickers");
  });

  it("is a 500 when a ticker failed, with what was saved still counted, and the syncs still run", async () => {
    prices.mockResolvedValue(json({ dryRun: false, added: 20, failed: 2, drifted: 0, tickers: [] }));
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).prices).toEqual({ ok: false, status: "done", added: 20, failed: 2, drifted: 0 });
    expect(cards).toHaveBeenCalledTimes(1);
    expect(accounts).toHaveBeenCalledTimes(1);
  });

  it("counts a drifted ticker as a warning, not a failure", async () => {
    prices.mockResolvedValue(json({ dryRun: false, added: 5, failed: 0, drifted: 1, tickers: [] }));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).prices).toMatchObject({ ok: true, drifted: 1 });
  });

  it("treats a refresh already running (from the button) as nothing to do, not a failure", async () => {
    prices.mockResolvedValue(json({ error: "A price refresh is already running" }, 409));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).prices).toEqual({ ok: true, status: "already-running", added: 0, failed: 0, drifted: 0 });
  });

  it("is a 500 when the refresh errors or throws, says nothing of why, and the syncs still run", async () => {
    for (const fail of [() => prices.mockResolvedValue(json({ error: "Sheets quota" }, 500)), () => prices.mockRejectedValue(new Error("secret detail"))]) {
      fail();
      cards.mockClear();
      accounts.mockClear();
      const res = await call();
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.prices).toEqual({ ok: false, status: "error", added: 0, failed: 0, drifted: 0 });
      expect(JSON.stringify(body)).not.toContain("secret detail");
      expect(cards).toHaveBeenCalledTimes(1);
      expect(accounts).toHaveBeenCalledTimes(1);
    }
  });

  it("takes a slow price refresh out of the syncs' windows, so the run still ends inside 300 s", async () => {
    let time = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => time);
    prices.mockImplementation(async () => {
      time += 130_000; // every source timing out: about two minutes
      return json({ dryRun: false, added: 0, failed: 24, drifted: 0, tickers: [] });
    });
    const body = await (await call()).json();
    expect(body.cards).toEqual({ ok: true, status: "not-started", remaining: 0, rounds: 0 });
    expect(body.accounts).toMatchObject({ ok: true, status: "done", rounds: 1 });
  });

  it("with no Gmail setting at all, refreshes prices and skips the syncs, and that isn't a failure", async () => {
    for (const name of GMAIL_SETTINGS) vi.stubEnv(name, name === "GMAIL_STATEMENT_LABEL" ? "  " : "");
    const res = await call();
    expect(res.status).toBe(200);
    const notConfigured = { ok: true, status: "not-configured", remaining: 0, rounds: 0 };
    expect(await res.json()).toEqual({ prices: { ok: true, status: "done", added: 24, failed: 0, drifted: 0 }, reminders: { ok: true, reminders: 2, email: "sent", push: "no-devices" }, cards: notConfigured, accounts: notConfigured });
    expect(prices).toHaveBeenCalledTimes(1);
    expect(cards).not.toHaveBeenCalled();
    expect(accounts).not.toHaveBeenCalled();
  });

  it("with no Gmail setting, is still a 500 when the price refresh fails", async () => {
    for (const name of GMAIL_SETTINGS) vi.stubEnv(name, "");
    prices.mockResolvedValue(json({ error: "Sheets quota" }, 500));
    expect((await call()).status).toBe(500);
  });

  it("with only some Gmail settings, still runs the syncs, so the gap shows as a failure", async () => {
    vi.stubEnv("GMAIL_OAUTH_REFRESH_TOKEN", "");
    await call();
    expect(cards).toHaveBeenCalledTimes(1);
    expect(accounts).toHaveBeenCalledTimes(1);
  });

  it("sends the reminders as a scheduled call, and a quiet day, email off or already sent is not a failure", async () => {
    for (const email of ["nothing-to-send", "off", "already-sent"]) {
      reminders.mockImplementation(async () => json({ reminders: 0, email, push: "off" }));
      const res = await call();
      expect(res.status).toBe(200);
      expect((await res.json()).reminders).toEqual({ ok: true, reminders: 0, email, push: "off" });
    }
    const request = reminders.mock.calls[0][0] as Request;
    expect(request.method).toBe("POST");
    expect(new URL(request.url).pathname).toBe("/api/reminders/send");
    expect(new URL(request.url).search).toBe("");
  });

  it("is a 500 when the reminder email failed or the step threw, says nothing of what was due, and the syncs still run", async () => {
    for (const fail of [() => reminders.mockResolvedValue(json({ reminders: 3, email: "error", reason: "Resend answered 429 rate_limit_exceeded" }, 502)), () => reminders.mockRejectedValue(new Error("Millennia ₹34,799"))]) {
      fail();
      cards.mockClear();
      const res = await call();
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.reminders.ok).toBe(false);
      expect(JSON.stringify(body)).not.toMatch(/Millennia|34,799|Resend answered/);
      expect(cards).toHaveBeenCalledTimes(1);
    }
  });

  it("is a 500 when only the phone push failed", async () => {
    reminders.mockResolvedValue(json({ reminders: 1, email: "sent", push: "error" }, 502));
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).reminders).toEqual({ ok: false, reminders: 1, email: "sent", push: "error" });
  });

  it("treats another sync already running as nothing to do, not a failure", async () => {
    cards.mockResolvedValue(json({ status: "already-running", runningSince: "2026-11-17T01:30:00Z" }));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).cards).toMatchObject({ status: "already-running", rounds: 1 });
  });
});
