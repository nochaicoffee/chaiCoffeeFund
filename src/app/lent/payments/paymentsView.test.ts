import { describe, expect, it } from "vitest";
import { lentModel, type LentData } from "../views";
import { paymentsView } from "./paymentsView";
import type { IncomeEntry, IncomeSource, LentLoan, LentRepayment } from "@/lib/sheets/types";

const TODAY = "2026-11-06";
const a: LentLoan = { id: "a", borrowerName: "Asha", principalAmount: 650000, startDate: "2024-10-01", interestMode: "Accruing", interestRate: 12, status: "Active" };
const b: LentLoan = { id: "b", borrowerName: "Bharat", principalAmount: 300000, startDate: "2026-06-01", interestMode: "Paid-out", payoutFrequency: "Monthly", payoutAmount: 6000, status: "Active", incomeSourceId: "sb" };
const sb: IncomeSource = { id: "sb", name: "B", alias: "B", category: "Investment", frequency: "Monthly", expectedAmount: 6000, status: "Active", scheduleDate: "2026-07-01" };
let n = 0;
const got = (expected: string, received: string): IncomeEntry => ({ id: `e${++n}`, incomeSourceId: "sb", expectedDate: expected, receivedDate: received, amount: 6000, status: "Received", tag: "Regular" });
// July on time, August nine days late, September never came, October on time. November's (due the 1st) is 5 days over.
const entries = [got("2026-07-01", "2026-07-01"), got("2026-08-01", "2026-08-10"), got("2026-10-01", "2026-10-01")];
const data: LentData = { loans: [a, b], repayments: [], sources: [sb], entries };
const pay = (id: string, lentLoanId: string, date: string, amount: number, kind: LentRepayment["kind"]): LentRepayment => ({ id, lentLoanId, date, amount, kind });
const view = (over: Partial<LentData> = {}, loanId?: string, today = TODAY) => paymentsView(lentModel({ ...data, ...over }, today), loanId);
const section = (v: ReturnType<typeof view>, id: string) => v.sections.find((s) => s.id === id)!;
const text = (v: ReturnType<typeof view>) => v.sentence.map((p) => p.text).join("");

describe("paymentsView", () => {
  it("lists every promised payout newest first, with when it was due, when it came and how it went", () => {
    expect(section(view(), "b").rows.map((r) => [r.due, r.received, r.status, r.note])).toEqual([
      ["Nov 1, 2026", "Not here", "Overdue", "5 days over"],
      ["Oct 1, 2026", "Oct 1, 2026", "On time", undefined],
      ["Sep 1, 2026", "Not here", "Missing", "never came"],
      ["Aug 1, 2026", "Aug 10, 2026", "Late", "9 days late"],
      ["Jul 1, 2026", "Jul 1, 2026", "On time", undefined],
    ]);
  });

  it("lists a year of payouts to come, soonest first, and none for a loan whose interest builds up", () => {
    const coming = section(view(), "b").coming;
    expect(coming[0]).toMatchObject({ due: "Dec 1, 2026", status: "Due", note: "in 25 days", amount: "₹6,000" });
    expect(coming).toHaveLength(12);
    expect(coming.at(-1)!.due).toBe("Nov 1, 2027");
    expect(section(view(), "a").coming).toEqual([]);
  });

  it("totals what came back and what isn't here, and the sections add up to it", () => {
    const v = view({ repayments: [pay("r1", "a", "2026-09-15", 50000, "Principal"), pay("r2", "a", "2026-10-15", 5000, "Interest")] });
    expect(text(v)).toBe("₹73,000 has come back: ₹18,000 in 3 payouts through Income and ₹55,000 in 2 repayments you recorded. ₹12,000 in 2 payouts isn't here.");
    expect(section(v, "a").summary).toBe("₹5,000 interest paid · ₹50,000 principal back");
    expect(section(v, "b").summary).toBe("3 of 5 payouts arrived · ₹18,000 interest in");
  });

  it("puts repayments among the payouts by date, with an id to delete them by", () => {
    const s = section(view({ repayments: [pay("r1", "b", "2026-09-15", 50000, "Principal")] }), "b");
    expect(s.rows.map((r) => r.status)).toEqual(["Overdue", "On time", "Principal", "Missing", "Late", "On time"]);
    expect(s.rows[2]).toMatchObject({ repaymentId: "r1", received: "Sep 15, 2026", amount: "₹50,000" });
    expect(s.rows[2].due).toBeUndefined();
  });

  it("keeps a payout that came before its day, which is neither a past day nor one to come", () => {
    const s = section(view({ entries: [...entries, got("2026-12-01", "2026-11-05")] }), "b");
    expect(s.rows[0]).toMatchObject({ due: "Dec 1, 2026", received: "Nov 5, 2026", status: "On time", note: "ahead of its day" });
    expect(s.coming[0].due).toBe("Jan 1, 2027");
  });

  it("shows today's payout, not here yet, once: as one to come", () => {
    const s = section(view({}, undefined, "2026-11-01"), "b");
    expect(s.coming[0]).toMatchObject({ due: "Nov 1, 2026", note: "today" });
    expect(s.rows.some((r) => r.due === "Nov 1, 2026")).toBe(false);
  });

  it("opens the loans with a payout not here, or the one picked, or else the first", () => {
    expect(view().sections.map((s) => [s.id, s.open])).toEqual([["a", false], ["b", true]]);
    expect(view({}, "a").sections.map((s) => [s.id, s.open])).toEqual([["a", true]]);
    expect(view({ loans: [a], sources: [], entries: [] }).sections[0].open).toBe(true);
  });

  it("says why a loan shows nothing", () => {
    expect(section(view(), "a").note).toMatch(/^Nothing has come back yet\. ₹1,63,693 of interest is owed, piling up ₹214 a day\.$/);
    const unlinked = section(view({ loans: [{ ...b, incomeSourceId: undefined }], sources: [] }), "b");
    expect(unlinked).toMatchObject({ summary: "payouts not tracked", rows: [], coming: [] });
    expect(unlinked.note).toContain("no income source");
    expect(section(view({ sources: [{ ...sb, scheduleDate: undefined }] }), "b").note).toContain("no schedule date");
    expect(section(view({ sources: [] }), "b").note).toBe("Its income source is no longer in Income, so payouts aren't tracked.");
  });

  it("promises nothing after a repaid loan's closing day, and offers no repayment on it", () => {
    const s = section(view({ loans: [{ ...b, status: "Repaid", closedDate: "2026-08-31" }] }), "b");
    expect(s.rows.map((r) => r.due)).toEqual(["Aug 1, 2026", "Jul 1, 2026"]);
    expect(s).toMatchObject({ coming: [], repayable: false });
    expect(s.sub).toContain("repaid Aug 31, 2026");
  });

  it("has nothing to list when nothing was lent", () => {
    const v = view({ loans: [], sources: [], entries: [] });
    expect(v.sections).toEqual([]);
    expect(text(v)).toBe("Nothing lent yet.");
  });
});
