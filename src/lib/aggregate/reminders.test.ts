import { describe, expect, it } from "vitest";
import { PREMIUM_OVERDUE_DAYS, remindersFor, type Reminder, type ReminderInputs } from "./reminders";
import type { Card, FixedDeposit, IncomeEntry, IncomeSource, Loan, LoanInstallment, Policy, PolicyPayment, Statement, Subscription, SubscriptionPayment } from "../sheets/types";

const today = "2026-12-01"; // a Tuesday

const card: Card = { id: "c1", name: "HDFC Millennia", alias: "Millennia", issuer: "Other", cardType: "Cashback", creditLimit: 100000, statementDay: 14, dueDayBuffer: 20, status: "Active" };
const statement = (id: string, dueDate: string, totalAmountDue: number, over: Partial<Statement> = {}): Statement => ({ id, cardId: "c1", statementDate: "2026-11-14", dueDate, totalAmountDue, minimumAmountDue: 100, status: "Pending", ...over });
const loan = (id: string, name: string, status: Loan["status"] = "Active"): Loan => ({ id, name, lenderName: "Bank", category: "Auto", repaymentStructure: "Standard-Emi", principalAmount: 500000, annualInterestRate: 9, tenureMonths: 36, paymentFrequency: "Monthly", processingFee: 0, disbursementDate: "2025-01-01", accountId: "a1", status, firstEmiDate: "2025-02-07", stampDuty: 0, preEmiInterest: 0 }) as Loan;
const installment = (id: string, loanId: string, dueDate: string, status: LoanInstallment["status"] = "Pending", totalDue = 15000): LoanInstallment => ({ id, loanId, installmentNumber: 1, dueDate, openingBalance: 0, principalDue: totalDue, interestDue: 0, totalDue, status });
const policy = (id: string, extra: Partial<Policy> = {}): Policy => ({ id, name: id, kind: "Health", insurer: "Insurer", covers: "You", sumInsured: 500000, status: "Active", ...extra }) as Policy;
const premium = (policyId: string, periodStart: string, amount = 12000): PolicyPayment => ({ id: `${policyId}-${periodStart}`, policyId, periodStart, years: 1, amount, status: "Paid" }) as PolicyPayment;
const sub = (id: string, anchor: string, over: Partial<Subscription> = {}): Subscription => ({ id, name: id, alias: id, category: "Software", amount: 649, billingCycle: "Monthly", billingAnchorDate: anchor, startDate: anchor, status: "Active", ...over }) as Subscription;
const deposit = (id: string, maturityDate: string, over: Partial<FixedDeposit> = {}): FixedDeposit => ({ id, name: id, principalAmount: 100000, interestRate: 7, compoundingType: "Cumulative", startDate: "2025-12-04", maturityDate, maturityAmount: 107200, status: "Active", ...over });
const source = (id: string, scheduleDate: string, over: Partial<IncomeSource> = {}): IncomeSource => ({ id, name: id, alias: id, category: "Salary", frequency: "Monthly", expectedAmount: 150000, status: "Active", scheduleDate, ...over }) as IncomeSource;
const received = (incomeSourceId: string, expectedDate: string): IncomeEntry => ({ id: `${incomeSourceId}-${expectedDate}`, incomeSourceId, expectedDate, receivedDate: expectedDate, amount: 150000, status: "Received", tag: "Regular" }) as IncomeEntry;

const none: ReminderInputs = {
  cards: [card], statements: [], loans: [], loanInstallments: [], subscriptions: [], subscriptionPayments: [], fixedDeposits: [], incomeSources: [], incomeEntries: [],
  insurance: { policies: [], payments: [], failed: false },
};
const run = (over: Partial<ReminderInputs>) => remindersFor({ ...none, ...over }, today);
const brief = (rs: Reminder[]) => rs.map((r) => `${r.label}|${r.when}|${r.days}|${r.amount}`);

describe("remindersFor: card bills", () => {
  it("reminds three days before, on the day, and every day while overdue, at what is still to pay", () => {
    const rs = run({ statements: [statement("soon", "2026-12-04", 34799), statement("today", "2026-12-01", 767), statement("late", "2026-11-29", 9331.66), statement("part", "2026-11-30", 5000, { amountPaid: 4900 })] });
    expect(brief(rs)).toEqual([
      "Millennia bill|overdue|-2|9331.66",
      "Millennia bill|overdue|-1|100",
      "Millennia bill|today|0|767",
      "Millennia bill|soon|3|34799",
    ]);
  });

  it("stays quiet two days before, one day before, and once a bill is paid or has nothing left", () => {
    const rs = run({ statements: [statement("two", "2026-12-03", 100), statement("one", "2026-12-02", 100), statement("paid", "2026-12-04", 100, { status: "Paid", amountPaid: 100 }), statement("zero", "2026-12-01", 100, { amountPaid: 100 }), statement("credit", "2026-12-01", -50)] });
    expect(rs).toEqual([]);
  });

  it("reminds about a bill overdue for months: it has to be paid or marked paid", () => {
    expect(brief(run({ statements: [statement("old", "2026-08-01", 500)] }))).toEqual(["Millennia bill|overdue|-122|500"]);
  });

  it("gives each bill and due date its own id, so a channel can tell it already sent it", () => {
    const [r] = run({ statements: [statement("s9", "2026-12-04", 1)] });
    expect(r.id).toBe("statement:s9:2026-12-04");
  });
});

describe("remindersFor: EMIs", () => {
  it("reminds for a Pending installment of an active loan, on the day and while overdue", () => {
    const rs = run({ loans: [loan("l1", "Car loan")], loanInstallments: [installment("i1", "l1", "2026-12-01"), installment("i0", "l1", "2026-11-07"), installment("i2", "l1", "2026-12-04"), installment("ok", "l1", "2026-11-28", "Paid")] });
    expect(brief(rs)).toEqual(["Car loan EMI|overdue|-24|15000", "Car loan EMI|today|0|15000", "Car loan EMI|soon|3|15000"]);
  });

  it("says nothing for a closed loan's leftover Pending installments", () => {
    expect(run({ loans: [loan("l2", "Old loan", "Closed")], loanInstallments: [installment("x", "l2", "2026-11-20")] })).toEqual([]);
  });
});

describe("remindersFor: insurance premiums", () => {
  it("reminds three days before the renewal and on the day", () => {
    const soon = run({ insurance: { policies: [policy("Health")], payments: [premium("Health", "2025-12-04")], failed: false } });
    expect(brief(soon)).toEqual(["Health premium|soon|3|12000"]);
    const onDay = run({ insurance: { policies: [policy("Health")], payments: [premium("Health", "2025-12-01")], failed: false } });
    expect(brief(onDay)).toEqual(["Health premium|today|0|12000"]);
  });

  it(`reminds daily while overdue for ${PREMIUM_OVERDUE_DAYS} days, then stops, so a policy let go doesn't remind for ever`, () => {
    const at = (periodStart: string) => run({ insurance: { policies: [policy("Bike")], payments: [premium("Bike", periodStart, 900)], failed: false } });
    expect(brief(at("2025-11-21"))).toEqual(["Bike premium|overdue|-10|900"]);
    expect(brief(at("2025-11-01"))).toEqual(["Bike premium|overdue|-30|900"]);
    expect(at("2025-10-31")).toEqual([]);
  });

  it("says nothing for a cancelled policy, or when the insurance tabs couldn't be read", () => {
    expect(run({ insurance: { policies: [policy("Gone", { status: "Cancelled" })], payments: [premium("Gone", "2025-12-01")], failed: false } })).toEqual([]);
    expect(run({ insurance: { policies: [policy("Health")], payments: [premium("Health", "2025-12-04")], failed: true } })).toEqual([]);
  });

  it("says nothing once the next term is recorded", () => {
    expect(run({ insurance: { policies: [policy("Health")], payments: [premium("Health", "2025-12-04"), premium("Health", "2026-12-04")], failed: false } })).toEqual([]);
  });
});

describe("remindersFor: subscriptions", () => {
  it("reminds for one paid from the bank three days before and on the day, never for one on a card", () => {
    const rs = run({ subscriptions: [sub("Netflix", "2026-01-04"), sub("Gym", "2026-01-01", { amount: 2500 }), sub("Spotify", "2026-01-04", { defaultPaidFromCardId: "c1" }), sub("Paused", "2026-01-04", { status: "Paused" })] });
    expect(brief(rs)).toEqual(["Gym|today|0|2500", "Netflix|soon|3|649"]);
  });

  it("says nothing on the day for a renewal already marked paid ahead (Mark paid is offered from three days before)", () => {
    const paidAhead: SubscriptionPayment = { id: "p", subscriptionId: "Gym", paymentDate: "2026-12-01", amount: 2500, status: "Paid" } as SubscriptionPayment;
    expect(run({ subscriptions: [sub("Gym", "2026-01-01", { amount: 2500 })], subscriptionPayments: [paidAhead] })).toEqual([]);
  });
});

describe("remindersFor: deposits", () => {
  it("says when a deposit matures, three days before and on the day, never once closed", () => {
    expect(brief(run({ fixedDeposits: [deposit("SBI FD", "2026-12-04"), deposit("HDFC FD", "2026-12-01"), deposit("Closed FD", "2026-12-01", { status: "Closed" }), deposit("Later", "2026-12-02")] }))).toEqual([
      "HDFC FD matures|today|0|107200",
      "SBI FD matures|soon|3|107200",
    ]);
  });
});

describe("remindersFor: income", () => {
  it("reminds daily once income is late (more than three days after it was expected), never before", () => {
    const rs = run({
      incomeSources: [source("Salary", "2026-10-25"), source("Rent", "2026-10-28", { expectedAmount: 20000 })],
      incomeEntries: [received("Salary", "2026-10-25"), received("Rent", "2026-10-28")],
    });
    // Salary expected Nov 25 is 6 days late; rent expected Nov 28 is only 3 days late, which isn't late yet.
    expect(brief(rs)).toEqual(["Salary|late|-6|150000"]);
  });
});

describe("remindersFor: order", () => {
  it("puts overdue first, then late income, then today, then the heads-ups", () => {
    const rs = run({
      statements: [statement("soon", "2026-12-04", 1), statement("late", "2026-11-29", 1)],
      loans: [loan("l1", "Car loan")], loanInstallments: [installment("i1", "l1", "2026-12-01")],
      incomeSources: [source("Salary", "2026-10-25")], incomeEntries: [received("Salary", "2026-10-25")],
    });
    expect(rs.map((r) => r.when)).toEqual(["overdue", "late", "today", "soon"]);
  });

  it("is empty on a day with nothing to say", () => {
    expect(run({})).toEqual([]);
  });
});
