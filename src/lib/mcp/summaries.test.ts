import { describe, expect, it } from "vitest";
import { overviewModel, type OverviewData } from "@/app/overview/model";
import type { OverviewWarning } from "@/app/overview/warnings";
import type { MonthExpenses } from "@/lib/aggregate/expenses";
import type { Account, Card, Instrument, InvestmentTransaction, Loan, LoanInstallment, Statement } from "@/lib/sheets/types";
import { cardsSummary, investmentsSummary, loansSummary, monthSpan, monthsSummary, netWorthHistory, overviewSummary } from "./summaries";

// The Overview's own fixture (app/overview/views.test.ts), with a statement password on the card to prove it never comes through.
const account: Account = { id: "a1", name: "HDFC Salary", bank: "HDFC", accountType: "Savings", purpose: "Spending", startDate: "2026-01-01", status: "Active" };
const card: Card = { id: "c1", name: "Regalia", alias: "HDFC Regalia", issuer: "HDFC-Bank", cardType: "Cashback", creditLimit: 100000, statementDay: 1, dueDayBuffer: 19, status: "Active", statementPdfPassword: "SECRET-PDF-PW" };
const statement: Statement = { id: "st1", cardId: "c1", statementDate: "2026-10-28", dueDate: "2026-11-18", totalAmountDue: 30000, minimumAmountDue: 500, status: "Pending", amountPaid: 5000 };
const paidStatement: Statement = { id: "st0", cardId: "c1", statementDate: "2026-09-28", dueDate: "2026-10-18", totalAmountDue: 12000, minimumAmountDue: 500, status: "Paid", amountPaid: 12000, paidDate: "2026-10-15" };
const loan = { id: "l1", name: "Home Loan", lenderName: "SBI", category: "Home", repaymentStructure: "Standard-Emi", principalAmount: 200000, annualInterestRate: 9, tenureMonths: 3, paymentFrequency: "Monthly", processingFee: 0, disbursementDate: "2026-06-01", accountId: "a1", status: "Active", firstEmiDate: "2026-07-02", stampDuty: 0, preEmiInterest: 0 } as Loan;
const installments: LoanInstallment[] = [
  { id: "i1", loanId: "l1", installmentNumber: 1, dueDate: "2026-11-02", openingBalance: 200000, principalDue: 100000, interestDue: 0, totalDue: 31200, status: "Paid", paidDate: "2026-11-02", amountPaid: 31200 },
  { id: "i2", loanId: "l1", installmentNumber: 2, dueDate: "2026-12-02", openingBalance: 100000, principalDue: 100000, interestDue: 0, totalDue: 31200, status: "Pending" },
];
const trade: InvestmentTransaction = { id: "t1", tradeDate: "2026-08-10", symbol: "AAA", market: "IND", currency: "INR", tradeType: "Buy", source: "Market", quantity: 10, price: 1000, total: 10000, assetType: "Equity", broker: "B" };
const instrument = { symbol: "AAA", market: "IND", name: "AAA", priceTicker: "AAA.NS", assetType: "Equity" } as unknown as Instrument;
const data: OverviewData = {
  accounts: [account], balanceSnapshots: [{ id: "s1", accountId: "a1", date: "2026-08-01", balance: 300000 }], unpriced: undefined, cards: [card], statements: [paidStatement, statement], subscriptions: [], subscriptionPayments: [],
  loans: [loan], loanInstallments: installments, loanPrepayments: [], trades: [trade], instruments: [instrument], closes: new Map([["AAA.NS", [{ date: "2026-08-10", close: 1000 }, { date: "2026-11-05", close: 1500 }]]]), pricesFailed: false,
  fixedDeposits: [], incomeEntries: [], incomeSources: [], epf: { accounts: [], entries: [], rates: [], failed: false }, lent: { loans: [], repayments: [], failed: false }, goals: { goals: [], contributions: [], failed: false }, insurance: { policies: [], payments: [], failed: false },
};
const TODAY = "2026-11-07";
const model = overviewModel(data, TODAY);
const warning: OverviewWarning = { id: "w", tone: "red", page: "loans", text: "EMI due", detail: "Home Loan EMI 2", act: "Pay", href: "/loans", date: "2026-12-02" };

describe("overviewSummary", () => {
  const s = overviewSummary(model, [warning]);

  it("is the Overview's net worth, and its parts add up to it", () => {
    expect(s.netWorth).toBe(model.worth.netWorth);
    // ₹3L in the bank + ₹15,000 of shares at today's price − ₹25,000 still on the card − ₹1L of loan principal.
    expect(s.netWorth).toBe(190000);
    const owned = Object.values(s.owned).reduce((t, n) => t + n, 0);
    const owed = s.owed.cards + s.owed.loans;
    expect(owned - owed).toBe(s.netWorth);
  });

  it("has this month's figures from the Overview's own monthFigures", () => {
    expect(s.thisMonth).toEqual({ stillToPay: 25000, paid: 31200, due: 56200 });
  });

  it("names each warning's page, keeps its date, and leaves out the page links", () => {
    expect(s.keepInMind).toEqual([{ tone: "red", page: "Loans", text: "EMI due", detail: "Home Loan EMI 2", date: "2026-12-02" }]);
  });
});

describe("netWorthHistory", () => {
  it("ends on today's net worth, the figure the overview answers with", () => {
    const h = netWorthHistory(model);
    expect(h.months.at(-1)!.month).toBe("2026-11");
    expect(h.months.at(-1)!.netWorth).toBe(model.worth.netWorth);
    for (const p of h.months) expect(Math.round((p.owned - p.owed) * 100) / 100).toBe(p.netWorth);
  });
});

describe("cardsSummary", () => {
  const s = cardsSummary(model);

  it("gives each card's outstanding (what's left after a part payment) and utilisation against its limit", () => {
    expect(s.cards[0]).toMatchObject({ id: "c1", name: "HDFC Regalia", outstanding: 25000, utilization: 0.25, creditLimit: 100000 });
    expect(s.totalOutstanding).toBe(model.worth.cardOutstanding);
  });

  it("lists only the unpaid statements, with what's still due", () => {
    expect(s.cards[0].unpaidStatements).toEqual([{ id: "st1", statementDate: "2026-10-28", dueDate: "2026-11-18", totalDue: 30000, minimumDue: 500, stillDue: 25000, overdue: false }]);
  });

  it("never carries the statement password", () => {
    expect(JSON.stringify(s)).not.toContain("SECRET-PDF-PW");
    expect(JSON.stringify(s)).not.toContain("statementPdfPassword");
  });

  it("leaves out a Pending statement that is already fully paid", () => {
    const covered: Statement = { ...statement, id: "st2", amountPaid: 30000 };
    const s2 = cardsSummary(overviewModel({ ...data, statements: [paidStatement, statement, covered] }, "2026-11-20"));
    expect(s2.cards[0].unpaidStatements.map((st) => st.id)).toEqual(["st1"]);
  });

  it("marks a statement overdue once its due date has passed", () => {
    const late = cardsSummary(overviewModel(data, "2026-11-20"));
    expect(late.cards[0].unpaidStatements[0].overdue).toBe(true);
  });
});

describe("loansSummary", () => {
  it("gives the outstanding principal, what's paid, and the next EMI", () => {
    const s = loansSummary(model);
    expect(s.loans[0]).toMatchObject({ id: "l1", outstandingPrincipal: 100000, paidSoFar: 31200, emisPaid: 1, emisLeft: 1, overdueEmis: [] });
    expect(s.loans[0].nextEmi).toMatchObject({ id: "i2", number: 2, dueDate: "2026-12-02", amount: 31200 });
    expect(s.totalOutstanding).toBe(model.worth.loanOutstanding);
  });

  it("lists an EMI still pending past its due date as overdue", () => {
    const s = loansSummary(overviewModel(data, "2026-12-10"));
    expect(s.loans[0].overdueEmis).toEqual([{ id: "i2", number: 2, dueDate: "2026-12-02", amount: 31200 }]);
  });

  it("gives a Closed loan no next or overdue EMI and nothing outstanding, as net worth counts it", () => {
    const s = loansSummary(overviewModel({ ...data, loans: [{ ...loan, status: "Closed" }] }, "2026-12-10"));
    expect(s.loans[0]).toMatchObject({ status: "Closed", outstandingPrincipal: 0, nextEmi: null, overdueEmis: [], emisLeft: 0 });
    expect(s.totalOutstanding).toBe(0);
  });
});

describe("overview change", () => {
  it("keeps a small move as a small fraction, not 0", () => {
    const s = overviewSummary(model, []);
    for (const c of [s.change.onLastMonth, s.change.overYear]) if (c && c.amount !== 0) expect(c.fraction).not.toBe(0);
  });
});

describe("investmentsSummary", () => {
  it("values the holdings at the latest price, with the gain on cost", () => {
    const s = investmentsSummary(model);
    expect(s).toMatchObject({ value: 15000, cost: 10000, gain: 5000, gainFraction: 0.5 });
    expect(s.holdings).toHaveLength(1);
    expect(s.holdings[0]).toMatchObject({ symbol: "AAA", quantity: 10, price: 1500, value: 15000, share: 1 });
    expect(s.value).toBe(model.worth.investmentValueInr);
  });

  it("leaves out the day-by-day series the page draws", () => {
    expect(Object.keys(investmentsSummary(model))).not.toContain("series");
  });
});

describe("monthSpan", () => {
  it("defaults to the twelve months up to this one", () => {
    expect(monthSpan(TODAY)).toEqual({ from: "2025-12", to: "2026-11" });
  });

  it("stops at this month when asked about a later one", () => {
    expect(monthSpan(TODAY, "2026-09", "2027-03")).toEqual({ from: "2026-09", to: "2026-11" });
  });

  it("refuses a malformed month, a backwards span and more than 36 months, in words", () => {
    expect(monthSpan(TODAY, "2026-13")).toMatch(/from must be a month/);
    expect(monthSpan(TODAY, "2026-10", "2026-09")).toMatch(/is after/);
    expect(monthSpan(TODAY, "2023-01", "2026-11")).toMatch(/more than 36 months/);
    expect(monthSpan(TODAY, "2023-12", "2026-11")).toEqual({ from: "2023-12", to: "2026-11" });
    expect(monthSpan(TODAY, "2027-01", "2027-03")).toBe("There are no figures after this month (2026-11) yet.");
  });
});

describe("monthsSummary", () => {
  const month = (over: Partial<MonthExpenses>): MonthExpenses =>
    ({
      month: "2026-10", status: "done", cameIn: 150000, borrowed: 0, cameBack: 0, sold: 0, bought: 40000, lentOut: 0, held: 0, returned: 0, invested: 40000,
      parts: { card: 30000, emi: 31200, subs: 1500, ins: 0, big: 0, cash: 20000 }, explained: 62700, spent: 82700, kept: 27300, poolStart: 0, poolEnd: 0, accounts: [], payments: [], bigSpends: [], usdInr: null,
      ...over,
    }) as MonthExpenses;

  it("names each part of what was paid", () => {
    const [m] = monthsSummary([month({})]).months;
    expect(m).toMatchObject({ month: "2026-10", status: "done", cameIn: 150000, invested: 40000, spent: 82700, kept: 27300 });
    expect(m.paid).toEqual({ cardBills: 30000, emis: 31200, subscriptions: 1500, insurance: 0, bigSpends: 0, cash: 20000 });
  });

  it("leaves cash unknown on a month still in progress", () => {
    const [m] = monthsSummary([month({ month: "2026-11", status: "progress", spent: null, kept: null })]).months;
    expect(m.paid.cash).toBeNull();
    expect(m.spent).toBeNull();
  });
});
