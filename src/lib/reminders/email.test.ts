import { describe, expect, it, vi } from "vitest";
import { DEFAULT_FROM, RESEND_URL, dailyEmailKey, emailBody, emailSettings, sendEmail, type EmailEnv } from "./email";

const KEY = "re_test_not_a_real_key";
const env: EmailEnv = { RESEND_API_KEY: KEY, ALLOWED_EMAIL: "owner@example.com" };
const message = { subject: "Reminders for Tue, Dec 1: 1 due today", text: "1 due today.\n\n- Car loan EMI: ₹15,000, due today" };
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const noWait = vi.fn(async () => {});
/** sendEmail with a fake fetch and no real waiting. */
const send = (fetchImpl: unknown, e: EmailEnv = env, key = "k") => sendEmail(message, key, e, fetchImpl as typeof fetch, noWait);

describe("emailSettings", () => {
  it("is off without a Resend key, or without anyone to send to, and says why", () => {
    expect(emailSettings({ ALLOWED_EMAIL: "owner@example.com" })).toEqual({ off: "RESEND_API_KEY isn't set" });
    expect(emailSettings({ RESEND_API_KEY: "  " })).toEqual({ off: "RESEND_API_KEY isn't set" });
    expect(emailSettings({ RESEND_API_KEY: KEY })).toMatchObject({ off: expect.stringContaining("REMINDER_EMAIL_TO") });
  });

  it("sends to the signed-in address unless REMINDER_EMAIL_TO says otherwise, from Resend's shared sender unless told", () => {
    expect(emailSettings(env)).toEqual({ key: KEY, to: "owner@example.com", from: DEFAULT_FROM, appUrl: null });
    expect(emailSettings({ ...env, REMINDER_EMAIL_TO: "other@example.com", REMINDER_EMAIL_FROM: "Chai <me@verified.example>" })).toMatchObject({ to: "other@example.com", from: "Chai <me@verified.example>" });
  });

  it("links to the app from Vercel's own address for it", () => {
    expect(emailSettings({ ...env, VERCEL_PROJECT_PRODUCTION_URL: "chai.example.app" })).toMatchObject({ appUrl: "https://chai.example.app" });
    expect(emailBody(message, "https://chai.example.app")).toBe(`${message.text}\n\nOpen chaiCoffeeFund: https://chai.example.app`);
    expect(emailBody(message, null)).toBe(message.text);
  });
});

describe("sendEmail", () => {
  it("posts one email to Resend with the key, the day's idempotency key, and the text", async () => {
    const fetchImpl = answer(200, { id: "email-1" });
    expect(await send(fetchImpl, env, dailyEmailKey("2026-12-01"))).toEqual({ status: "sent", id: "email-1" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(RESEND_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${KEY}`, "Idempotency-Key": "chai-reminders-email-2026-12-01", "Content-Type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({ from: DEFAULT_FROM, to: ["owner@example.com"], subject: message.subject, text: message.text });
  });

  it("sends nothing when email is off", async () => {
    const fetchImpl = answer(200, {});
    expect(await send(fetchImpl, {})).toEqual({ status: "off", reason: "RESEND_API_KEY isn't set" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reads Resend's 409 for a reused key with a changed email as already sent today", async () => {
    const fetchImpl = answer(409, { statusCode: 409, name: "invalid_idempotent_request", message: "changed body" });
    expect(await send(fetchImpl)).toEqual({ status: "already-sent" });
  });

  it("reports a refusal by its status and name, never the key or the address", async () => {
    for (const [status, name] of [[401, "validation_error"], [403, "validation_error"], [429, "rate_limit_exceeded"], [409, "concurrent_idempotent_requests"]] as const) {
      const outcome = await send(answer(status, { name, message: `bad ${KEY} owner@example.com` }));
      expect(outcome).toEqual({ status: "error", reason: `Resend answered ${status} ${name}` });
      expect(JSON.stringify(outcome)).not.toMatch(/re_test|owner@/);
    }
  });

  it("reports a network failure or a timeout in words, without throwing", async () => {
    const down = vi.fn(async () => { throw new TypeError("fetch failed"); });
    expect(await send(down)).toEqual({ status: "error", reason: "Resend couldn't be reached" });
    const slow = vi.fn(async () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); });
    expect(await send(slow)).toEqual({ status: "error", reason: "Resend took too long" });
  });

  it("copes with an answer that isn't JSON", async () => {
    const html = vi.fn(async () => new Response("<html>bad gateway</html>", { status: 502 }));
    expect(await send(html)).toEqual({ status: "error", reason: "Resend answered 502" });
  });

  it("tries once more, under the same key, when Resend is down, slow or rate-limited, and takes the second answer", async () => {
    const flaky = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ name: "application_error" }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "email-2" }), { status: 200 }));
    noWait.mockClear();
    expect(await send(flaky, env, "day-key")).toEqual({ status: "sent", id: "email-2" });
    expect(flaky).toHaveBeenCalledTimes(2);
    expect(noWait).toHaveBeenCalledTimes(1);
    const keys = flaky.mock.calls.map(([, init]) => (init as RequestInit).headers as Record<string, string>).map((h) => h["Idempotency-Key"]);
    expect(keys).toEqual(["day-key", "day-key"]);
  });

  it("gives up after the second try", async () => {
    const down = vi.fn(async () => { throw new TypeError("fetch failed"); });
    expect(await send(down)).toEqual({ status: "error", reason: "Resend couldn't be reached" });
    expect(down).toHaveBeenCalledTimes(2);
  });

  it("doesn't retry what another try can't fix: a bad key, a bad address, a used-up quota", async () => {
    for (const [status, name] of [[401, "validation_error"], [403, "validation_error"], [422, "invalid_parameter"], [429, "daily_quota_exceeded"]] as const) {
      const refused = answer(status, { name });
      await send(refused);
      expect(refused).toHaveBeenCalledTimes(1);
    }
  });
});
