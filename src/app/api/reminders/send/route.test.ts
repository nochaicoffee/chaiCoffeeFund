import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Card, Statement } from "@/lib/sheets/types";

vi.mock("server-only", () => ({}));
const sendEmail = vi.fn();
const sendPush = vi.fn();
vi.mock("@/lib/reminders/push", () => ({ sendPush: (...args: unknown[]) => sendPush(...args) }));
vi.mock("@/lib/sheets/pushDevices", () => ({ pushDevicesRepository: {} }));
const data = vi.fn();
vi.mock("@/app/overview/loadOverviewData", () => ({ loadOverviewData: () => data() }));
vi.mock("@/lib/reminders/email", async (actual) => ({ ...(await actual<typeof import("@/lib/reminders/email")>()), sendEmail: (...args: unknown[]) => sendEmail(...args) }));
vi.mock("@/lib/format/date", async (actual) => ({ ...(await actual<typeof import("@/lib/format/date")>()), todayIso: () => "2026-12-01" }));

const { POST } = await import("./route");

const card: Card = { id: "c1", name: "HDFC Millennia", alias: "Millennia", issuer: "Other", cardType: "Cashback", creditLimit: 100000, statementDay: 14, dueDayBuffer: 20, status: "Active" };
const bill: Statement = { id: "s1", cardId: "c1", statementDate: "2026-11-14", dueDate: "2026-12-01", totalAmountDue: 34799, minimumAmountDue: 100, status: "Pending" };
const records = (statements: Statement[]) => ({
  cards: [card], statements, loans: [], loanInstallments: [], subscriptions: [], subscriptionPayments: [], fixedDeposits: [], incomeSources: [], incomeEntries: [],
  insurance: { policies: [], payments: [], failed: false },
});
const call = (query = "") => POST(new Request(`http://app.example/api/reminders/send${query}`, { method: "POST" }));

beforeEach(() => {
  sendEmail.mockReset().mockResolvedValue({ status: "sent", id: "e1" });
  sendPush.mockReset().mockResolvedValue({ status: "sent", sent: 1, removed: 0, failed: 0 });
  data.mockReset().mockResolvedValue(records([bill]));
});

describe("POST /api/reminders/send", () => {
  it("emails today's reminders under the day's key, and answers with counts only", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ today: "2026-12-01", reminders: 1, email: "sent", push: "sent" });
    const [message, key] = sendEmail.mock.calls[0];
    expect(key).toBe("chai-reminders-email-2026-12-01");
    expect(message.subject).toBe("Reminders for Tue, Dec 1: 1 due today");
    expect(message.text).toContain("Millennia bill: ₹34,799, due today");
    expect(sendPush.mock.calls[0][0]).toEqual({ title: "1 due today", body: "Millennia bill: due today" });
    expect(sendPush.mock.calls[0][4]).toEqual({ test: false });
  });

  it("sends nothing on a quiet day", async () => {
    data.mockResolvedValue(records([]));
    expect(await (await call()).json()).toEqual({ today: "2026-12-01", reminders: 0, email: "nothing-to-send", push: "nothing-to-send" });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("with ?dryRun=1 sends nothing and shows both forms of the message", async () => {
    const body = await (await call("?dryRun=1")).json();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(body.email.subject).toBe("Reminders for Tue, Dec 1: 1 due today");
    expect(body.push).toEqual({ title: "1 due today", body: "Millennia bill: due today" });
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("with ?test=1 sends a marked test, even on a quiet day, under a key of its own each time", async () => {
    data.mockResolvedValue(records([]));
    await call("?test=1");
    const [message, key] = sendEmail.mock.calls[0];
    expect(message.subject).toBe("[Test] Reminders for Tue, Dec 1: nothing due");
    expect(key).toMatch(/^chai-reminders-test-\d+$/);
    expect(sendPush.mock.calls[0][0]).toEqual({ title: "[Test] Nothing due", body: "Reminders reach this device. On a quiet day none is sent." });
    expect(sendPush.mock.calls[0][4]).toEqual({ test: true });
    data.mockResolvedValue(records([bill]));
    await call("?test=1");
    expect(sendEmail.mock.calls[1][0].subject).toBe("[Test] Reminders for Tue, Dec 1: 1 due today");
  });

  it("says email is off without failing, and a failed send is a 502 with the reason but nothing due", async () => {
    sendEmail.mockResolvedValue({ status: "off", reason: "RESEND_API_KEY isn't set" });
    const off = await call();
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ today: "2026-12-01", reminders: 1, email: "off", push: "sent", reason: "RESEND_API_KEY isn't set" });
    sendEmail.mockResolvedValue({ status: "error", reason: "Resend answered 429 rate_limit_exceeded" });
    const failed = await call();
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await failed.json())).not.toMatch(/Millennia|34,799/);
  });

  it("is a 502 when only the push failed, with the email still sent, and fine when no phone has turned it on", async () => {
    sendPush.mockResolvedValue({ status: "error", sent: 0, removed: 0, failed: 1, reason: "the push service answered 500" });
    const failed = await call();
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ today: "2026-12-01", reminders: 1, email: "sent", push: "error", pushReason: "the push service answered 500" });
    sendPush.mockResolvedValue({ status: "no-devices", sent: 0, removed: 0, failed: 0 });
    expect((await call()).status).toBe(200);
  });

  it("treats a second send the same day as already sent, not a failure", async () => {
    sendEmail.mockResolvedValue({ status: "already-sent" });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).email).toBe("already-sent");
  });
});
