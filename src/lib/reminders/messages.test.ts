import { describe, expect, it } from "vitest";
import type { Reminder } from "../aggregate/reminders";
import { countsText, emailMessage, PUSH_MAX_LINES, pushMessage, whenText } from "./messages";

const r = (over: Partial<Reminder>): Reminder => ({ id: "x", kind: "card", when: "soon", date: "2026-12-04", days: 3, label: "Millennia bill", amount: 34799, ...over });

describe("whenText", () => {
  it("says when, in words, with the weekday", () => {
    expect(whenText(r({}))).toBe("due in 3 days (Fri, Dec 4)");
    expect(whenText(r({ when: "today", date: "2026-12-01", days: 0 }))).toBe("due today");
    expect(whenText(r({ when: "overdue", date: "2026-11-30", days: -1 }))).toBe("overdue by 1 day (was due Mon, Nov 30)");
    expect(whenText(r({ when: "overdue", date: "2026-11-29", days: -2 }))).toBe("overdue by 2 days (was due Sun, Nov 29)");
    expect(whenText(r({ kind: "income", when: "late", date: "2026-11-25", days: -6 }))).toBe("expected Wed, Nov 25, not in yet (6 days late)");
  });

  it("doesn't call a deposit maturing 'due'", () => {
    expect(whenText(r({ kind: "deposit" }))).toBe("in 3 days (Fri, Dec 4)");
    expect(whenText(r({ kind: "deposit", when: "today", days: 0 }))).toBe("today");
  });
});

describe("pushMessage", () => {
  it("never shows an amount: it can be read on a lock screen", () => {
    const push = pushMessage([r({ amount: 34799 }), r({ id: "y", label: "Car loan EMI", when: "today", days: 0, amount: 15000 })])!;
    expect(push.title).toBe("1 due today, 1 in 3 days");
    expect(push.body).toBe("Millennia bill: due in 3 days (Fri, Dec 4)\nCar loan EMI: due today");
    expect(`${push.title}${push.body}`).not.toMatch(/₹|34,799|15,000|\d{4,}/);
  });

  it(`shows at most ${PUSH_MAX_LINES} lines, then how many more`, () => {
    const many = Array.from({ length: 6 }, (_, i) => r({ id: `r${i}`, label: `Bill ${i}` }));
    const lines = pushMessage(many)!.body.split("\n");
    expect(lines).toHaveLength(PUSH_MAX_LINES + 1);
    expect(lines.at(-1)).toBe("and 2 more");
  });

  it("is null on a day with nothing to say, so nothing is sent", () => {
    expect(pushMessage([])).toBeNull();
  });
});

describe("emailMessage", () => {
  it("has every reminder with its amount, and the counts in the subject", () => {
    const email = emailMessage([r({ when: "overdue", date: "2026-11-29", days: -2, amount: 9331.66 }), r({ id: "y", label: "Car loan EMI", when: "today", days: 0, amount: 15000 })], "2026-12-01")!;
    expect(email.subject).toBe("Reminders for Tue, Dec 1: 1 overdue, 1 due today");
    expect(email.text).toBe(["1 overdue, 1 due today.", "", "- Millennia bill: ₹9,332, overdue by 2 days (was due Sun, Nov 29)", "- Car loan EMI: ₹15,000, due today"].join("\n"));
  });

  it("lists everything, with no cut-off", () => {
    const many = Array.from({ length: 9 }, (_, i) => r({ id: `r${i}`, label: `Bill ${i}` }));
    expect(emailMessage(many, "2026-12-01")!.text.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(9);
  });

  it("is null on a day with nothing to say", () => {
    expect(emailMessage([], "2026-12-01")).toBeNull();
  });
});

describe("countsText", () => {
  it("counts in order of how pressing, whatever order it is given", () => {
    expect(countsText([r({}), r({ when: "late", kind: "income" }), r({ when: "overdue" }), r({ when: "overdue" })])).toBe("2 overdue, 1 income late, 1 in 3 days");
  });
});
