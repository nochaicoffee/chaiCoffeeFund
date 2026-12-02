// Enum-style fields use Title-Case, hyphenated for multi-word values
// (e.g. "Emergency-Fund") — matching the Sheet's actual dropdown option
// text exactly, since Sheets Tables validate against that literal text.

/** Brokerage is cash lying at a broker (ADR 0012). */
export type AccountType = "Savings" | "Current" | "Brokerage";
/** The currency an account's balances are kept in (ADR 0012). Only USD besides rupees. */
export type AccountCurrency = "INR" | "USD";
export type AccountPurpose = "Spending" | "Investment" | "Emergency-Fund" | "Loan-Payments";
/** Closed is Inactive with a ₹0 balance on the day (#160): the Sheet's dropdown stays Active or Inactive. */
export type AccountStatus = "Active" | "Inactive";

export interface Account {
  id: string;
  name: string;
  bank: string;
  accountType: AccountType;
  purpose: AccountPurpose;
  startDate: string;
  status: AccountStatus;
  /** The account's card colour. Optional: a row without one shows its purpose's colour (accountColor in lib/aggregate/accounts.ts). */
  color?: CardColor;
  /** Last 4 digits of the account number, text so a leading zero survives. Never the full number. */
  last4?: string;
  /** Password to open this account's statement PDFs. Used only by the Gmail statement import; never sent to the browser (FormAccount carries `hasPdfPassword` instead). */
  statementPdfPassword?: string;
  /** What its balances are in. Optional: a row without one is INR. A dollar balance is counted in rupees at today's rate (lib/aggregate/accountCurrency.ts). */
  currency?: AccountCurrency;
}

/** Where a balance came from. A row with none was typed in, so it reads as Manual. */
export const BALANCE_SOURCES = ["Manual", "Statement"] as const;
export type BalanceSource = (typeof BALANCE_SOURCES)[number];

/**
 * Money he moved between two of his own accounts: a bank to a broker (investing), a broker back to a bank, or bank to bank. It changes
 * neither account's total on its own (the balances say where money sits); it says why money left one and arrived in the other. The
 * Accounts page counts a transfer between a bank and a Brokerage account as invested, or taken back from investments.
 */
export const HELD_DIRECTIONS = ["Received", "Returned"] as const;
export type HeldDirection = (typeof HELD_DIRECTIONS)[number];

/**
 * Money held for someone else: a friend's share of an investment he sent to Prathik, and what Prathik handed back. Neither is income or
 * spending. `Received` landed in the account, `Returned` left it (the friend's share, profit and all). The accounts counts them like a loan
 * taken and paid back, so a month's cash and UPI isn't made up by them.
 */
export interface PushDevice {
  id: string;
  /** The push service's address for this browser, and the two keys a message to it is encrypted with. Never sent back to the browser. */
  endpoint: string;
  p256dh: string;
  auth: string;
  /** What it was turned on from: "iPhone", "Android", "Mac". */
  device: string;
  addedOn: string;
  /** The day the last reminder reached it, so a second run the same day doesn't push again. */
  lastSentOn?: string;
}

export interface HeldMoney {
  id: string;
  /** Whose money it is: "Trishal". */
  person: string;
  date: string;
  direction: HeldDirection;
  amount: number;
  /** The bank account it landed in or left. */
  accountId: string;
  note?: string;
}

export interface Transfer {
  id: string;
  date: string;
  fromAccountId: string;
  toAccountId: string;
  /** What left `fromAccountId`, in its own currency (rupees for a bank account). */
  amount: number;
  /** What arrived, when it's in another currency (dollars at a US broker). Left blank, it's the same as `amount`. */
  receivedAmount?: number;
  /** The broker's or bank's reference for it, so an import never records the same transfer twice. */
  reference?: string;
  /** Read off a statement, or typed in (a row with none was typed in). */
  source?: BalanceSource;
}

export interface BalanceSnapshot {
  id: string;
  accountId: string;
  date: string;
  balance: number;
  source?: BalanceSource;
}

export type RecurrenceCycle = "Monthly" | "Quarterly" | "Yearly";

// --- Cards ---

export type CardStatus = "Active" | "Inactive" | "Closed";

/**
 * Every colour a card, an account or a subscription can be given: one palette for all the
 * dashboards (Prathik, 2026-10-23). The text is the Sheets colour dropdowns' options, and each
 * name has its --card-<name>-from/-to/<name> tokens in globals.css. Ordered by hue, each with its
 * darker "dusk" twin after it, for the pickers; the neutrals last. Rose, Forest and Indigo are
 * kept from the earlier palette so saved rows stay valid.
 */
export const COLORS = [
  "Ruby", "Burgundy", "Coral", "Rose", "Pink", "Raspberry", "Magenta", "Plum", "Mulberry", "Orchid", "Violet", "Aubergine",
  "Indigo", "Sapphire", "Cobalt", "Azure", "Ocean", "Navy", "Sky", "Teal", "Spruce", "Jade", "Emerald", "Pine", "Forest",
  "Olive", "Moss", "Amber", "Bronze", "Honey", "Copper", "Rust", "Onyx", "Slate", "Mocha", "Graphite",
] as const;
export type Color = (typeof COLORS)[number];

/** Emerald is also the All Cards tile's colour, so a card or an account can't be given it; a subscription can. */
type NotEmerald = Exclude<Color, "Emerald">;
export const CARD_COLORS = COLORS.filter((c) => c !== "Emerald") as unknown as readonly [NotEmerald, ...NotEmerald[]];
export type CardColor = NotEmerald;

/** What a card earns (#75). Shown as "Reward Points" and "Cashback". */
export const CARD_TYPES = ["Reward-Points", "Cashback"] as const;
export type CardType = (typeof CARD_TYPES)[number];

/**
 * The banks that issue cards in India, as the Cards tab's issuer dropdown lists
 * them (#75). Shown without the hyphens ("HDFC Bank"). Other is for a bank not
 * listed yet; add it here and to the Sheet's dropdown together.
 */
export const CARD_ISSUERS = [
  "HDFC-Bank",
  "ICICI-Bank",
  "Axis-Bank",
  "SBI-Card",
  "Kotak-Mahindra-Bank",
  "YES-Bank",
  "IDFC-FIRST-Bank",
  "IndusInd-Bank",
  "AU-Small-Finance-Bank",
  "RBL-Bank",
  "Federal-Bank",
  "CSB-Bank",
  "HSBC",
  "Standard-Chartered",
  "American-Express",
  "Other",
] as const;
export type CardIssuer = (typeof CARD_ISSUERS)[number];

export type StatementStatus = "Pending" | "Paid";

export interface Card {
  id: string;
  name: string;
  alias: string;
  issuer: CardIssuer;
  cardType: CardType;
  creditLimit: number;
  /** Day of the month the statement is generated, 1–31. A short month uses its last day (see cardSchedule.ts). */
  statementDay: number;
  /** Days from a statement to its due date. Each statement's actual due date comes from its PDF. */
  dueDayBuffer: number;
  status: CardStatus;
  /** Password to open this card's statement PDF — used only by the Gmail ingestion pipeline. */
  statementPdfPassword?: string;
  /** Comma-separated extra keywords for matching a statement email to this card, beyond name/alias. */
  emailMatchKeywords?: string;
  /**
   * Last 4 digits of the card number, shown on its tile ("•••• 7042"). Text, so a leading zero survives.
   * Optional: the statement import fills it in from the PDF, and checks it on every statement after (#78).
   */
  last4?: string;
  /** The card's tile colour. Optional only for rows created before it existed. */
  color?: CardColor;
  /** The bank account this card's bill is usually paid from: Mark paid's default. */
  defaultPaidFromAccountId?: string;
}

export interface Statement {
  id: string;
  cardId: string;
  statementDate: string;
  dueDate: string;
  totalAmountDue: number;
  minimumAmountDue: number;
  status: StatementStatus;
  amountPaid?: number;
  /** At most one set — see the cross-cutting payment-source principle. */
  paidFromAccountId?: string;
  paidFromCardId?: string;
  paidDate?: string;
}

// --- Statement sync (#82) ---

/** What happened to one statement email: its statement was added, was already in the Sheet, or couldn't be read. */
export const STATEMENT_EMAIL_RESULTS = ["Imported", "Duplicate", "Failed"] as const;
export type StatementEmailResult = (typeof STATEMENT_EMAIL_RESULTS)[number];

/** One statement email the Gmail sync has looked at, so the next sync knows what to skip. */
export interface StatementEmail {
  id: string;
  messageId: string;
  /** The email's date. Blank only when the email itself couldn't be read. */
  receivedDate?: string;
  subject?: string;
  cardId?: string;
  result: StatementEmailResult;
  /** Why it failed, or anything else the import did, like filling in the card's last 4. */
  details?: string;
  /** The statement it added, or the one already in the Sheet. */
  statementId?: string;
  attempts: number;
  /** An ISO timestamp, like every *At field. */
  lastTriedAt: string;
}

/** What a sync reads: card statements, or bank account statements. A row with none is a Cards sync (the tab had no kind before). */
export const SYNC_KINDS = ["Cards", "Accounts"] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];

/** One bank statement email the account sync has looked at, so the next sync knows what to skip. */
export interface AccountStatementEmail {
  id: string;
  messageId: string;
  /** The email's date. Blank only when the email itself couldn't be read. */
  receivedDate?: string;
  subject?: string;
  accountId?: string;
  /** The first and last day the statement covers, once it has been read. */
  periodStart?: string;
  periodEnd?: string;
  result: StatementEmailResult;
  /** Why it failed, or anything else the import did. */
  details?: string;
  attempts: number;
  /** An ISO timestamp, like every *At field. */
  lastTriedAt: string;
}

/** Open: waiting for an answer. Accepted: the statement's balance was written. Kept: the recorded balance stays. Superseded: a corrected statement replaced the question. */
export const REVIEW_STATUSES = ["Open", "Accepted", "Kept", "Superseded"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** A balance a statement disagreed with, left as recorded until it's answered (lib/aggregate/statementBalances.ts). */
export interface BalanceReview {
  id: string;
  accountId: string;
  date: string;
  /** The balance this is about, as recorded. */
  snapshotId: string;
  recordedBalance: number;
  statementBalance: number;
  messageId: string;
  status: ReviewStatus;
  createdAt: string;
  resolvedAt?: string;
}

export const SYNC_TRIGGERS = ["Manual", "Scheduled"] as const;
export type SyncTrigger = (typeof SYNC_TRIGGERS)[number];

/** Skipped: another sync was already running, so this one did nothing. */
export const SYNC_RUN_STATUSES = ["Running", "Done", "Failed", "Skipped"] as const;
export type SyncRunStatus = (typeof SYNC_RUN_STATUSES)[number];

/** One run of the Gmail sync: how it was started and what it did. */
export interface SyncRun {
  id: string;
  kind?: SyncKind;
  trigger: SyncTrigger;
  status: SyncRunStatus;
  startedAt: string;
  finishedAt?: string;
  imported?: number;
  duplicates?: number;
  failed?: number;
  /** New emails left for the next sync, when this one ran out of time. */
  remaining?: number;
  /** Why it failed or was skipped. */
  details?: string;
}

// --- Subscriptions ---

/** Paused and cancelled subscriptions are left out of every total. A cancelled one keeps its payments (#124). */
export type SubscriptionStatus = "Active" | "Paused" | "Cancelled";
/**
 * Skipped is a renewal that didn't charge, stored as a ₹0 payment (#125). Nothing in the
 * app writes Pending, since upcoming renewals are computed from the schedule; it stays
 * so a row that has it still reads.
 */
export type SubscriptionPaymentStatus = "Pending" | "Paid" | "Skipped";

/**
 * What a subscription is for, as the Subscriptions tab's category dropdown lists
 * it (#124). Shown without the hyphen ("Cloud storage"). Each has a colour on the
 * Subscriptions page, so a subscription needs no colour of its own.
 */
export const SUBSCRIPTION_CATEGORIES = ["Streaming", "Music", "Software", "Cloud-Storage", "Fitness", "Food", "Shopping", "News", "Utilities", "Other"] as const;
export type SubscriptionCategory = (typeof SUBSCRIPTION_CATEGORIES)[number];

/** The colours a subscription can be given, picked freely in Add and Edit: the whole palette. A row from before this column has none, and shows its category's colour. */
export const SUBSCRIPTION_COLORS = COLORS;
export type SubscriptionColor = Color;

export interface Subscription {
  id: string;
  name: string;
  alias: string;
  category: SubscriptionCategory;
  amount: number;
  billingCycle: RecurrenceCycle;
  billingAnchorDate: string;
  startDate: string;
  status: SubscriptionStatus;
  /** The day it was cancelled. Optional: a subscription can be cancelled without a date. */
  endDate?: string;
  /**
   * When it last started again after a pause or a cancellation (#128). The renewals
   * between its last payment before then and this date weren't expected, so they're
   * never flagged as not recorded.
   */
  resumedOn?: string;
  /** Its colour, chosen in Add and Edit. */
  color?: SubscriptionColor;
  /**
   * Where it's usually charged, at most one set, as on payments: a bank account, or a card.
   * New payments start from it. A card-charged subscription is already inside that card's
   * statement, so totals of everything you spend count it only there (monthlySpendOffCards in
   * lib/aggregate/subscriptions.ts, used by the Overview's monthly obligations).
   */
  defaultPaidFromAccountId?: string;
  defaultPaidFromCardId?: string;
}

export interface SubscriptionPayment {
  id: string;
  subscriptionId: string;
  paymentDate: string;
  amount: number;
  status: SubscriptionPaymentStatus;
  paidFromAccountId?: string;
  paidFromCardId?: string;
}

// --- Income ---

export type IncomeCategory = "Salary" | "Investment" | "Other";
export type IncomeFrequency = "Monthly" | "Quarterly" | "Yearly" | "One-Time";
export type IncomeSourceStatus = "Active" | "Inactive";
export type IncomeEntryStatus = "Received" | "Pending";
export type IncomeTag = "Regular" | "Bonus" | "Other";
/** A source's icon on the Income page (#185). Shown as each name's icon, never as text. */
export const INCOME_ICONS = ["Briefcase", "Trend", "Lock", "Pie", "Receipt", "Gift", "Home", "Coins"] as const;
export type IncomeIcon = (typeof INCOME_ICONS)[number];

export interface IncomeSource {
  id: string;
  name: string;
  alias: string;
  category: IncomeCategory;
  frequency: IncomeFrequency;
  expectedAmount: number;
  status: IncomeSourceStatus;
  // The rest were added on the end for the Income page (#185); rows from before have none of them.
  /** A day it's expected; the schedule counts from it both ways. A one-time source's only date. */
  scheduleDate?: string;
  color?: CardColor;
  icon?: IncomeIcon;
  /** The account it usually lands in. */
  accountId?: string;
  /** Text in a bank statement line that marks a deposit as this income (#187). */
  statementMatch?: string;
}

export interface IncomeEntry {
  id: string;
  incomeSourceId: string;
  expectedDate: string;
  receivedDate?: string;
  amount: number;
  status: IncomeEntryStatus;
  accountId?: string;
  tag: IncomeTag;
  /** Typed in the app, or read from a bank statement (#187): the same two as a balance's source. Rows from before #185 have none. */
  origin?: BalanceSource;
  /** The statement line it was read from, so a statement read twice adds nothing (#187). */
  statementRef?: string;
}

// --- Loans ---
// Scoped to personal loans borrowed from a bank — no lending-to-others
// concept here, so there's no "direction" field.

export type LoanCategory = "Personal" | "Auto" | "Home" | "Other";
// Only "Standard-Emi" (true reducing-balance amortization) is designed so
// far. Other structures (pre-deducted interest, interest-only, bullet) need
// their own dedicated design pass before being added here — not inferred
// from old-sheet numbers.
export type RepaymentStructure = "Standard-Emi";
export type LoanStatus = "Active" | "Closed";
export type LoanInstallmentStatus = "Pending" | "Paid";
// Bank EMIs are monthly. Quarterly and yearly were dropped (2026-10-25)
// rather than given their own math, since no real loan uses them.
export type LoanPaymentFrequency = "Monthly";

export interface Loan {
  id: string;
  name: string;
  lenderName: string;
  category: LoanCategory;
  repaymentStructure: RepaymentStructure;
  principalAmount: number;
  annualInterestRate: number;
  tenureMonths: number;
  paymentFrequency: LoanPaymentFrequency;
  /** Processing fee including GST, taken out of the disbursal. */
  processingFee: number;
  disbursementDate: string;
  /** The account the money was paid into. Blank only when it went straight to the seller (disbursedTo "Seller"). */
  accountId?: string;
  status: LoanStatus;
  /** The first EMI's due date, from the sanction letter. Every later EMI falls on the same day of the month. */
  firstEmiDate: string;
  /** Stamp duty, taken out of the disbursal. */
  stampDuty: number;
  /** Interest from disbursement to the start of the EMI cycle ("pre-EMI" or "gap" interest), taken out of the disbursal. */
  preEmiInterest: number;
  // Added for the Loans page (docs/design/loans.md). All optional, so a row from before reads as the defaults.
  /** What a prepayment usually does on this loan, and each prepayment's default. A row without one reduces the tenure. */
  prepaymentEffect?: LoanPrepaymentEffect;
  /** The loan's colour. A row without one shows its category's (loanColor in lib/aggregate/loans.ts). */
  color?: CardColor;
  /** Where the EMI usually leaves: an account, or a card it's charged to. Never both. */
  emiPaidFromAccountId?: string;
  emiPaidFromCardId?: string;
  /** The bank's prepayment charge, as a percentage of the amount before GST (4 for HDFC's "4% + GST"). Blank is none. */
  prepaymentChargePercent?: number;
  // The bank's limits on part-payments. Warnings only, never blocks (system-design.md, Loan). Blank is no limit.
  /** At most this percentage of the outstanding principal at a time (25 for HDFC). */
  prepaymentMaxPercent?: number;
  /** How many part-payments a financial year (April to March). */
  prepaymentsPerYear?: number;
  /** How many part-payments over the loan's life. */
  prepaymentsInLoan?: number;
  /** How many EMIs must be paid before the first part-payment (1 for HDFC: "only after the first EMI"). */
  prepaymentAfterEmis?: number;
  /** Where the bank paid the money: into the account, or straight to the seller (a car loan usually goes to the dealer). Blank is the account. */
  disbursedTo?: LoanDisbursedTo;
}

export const LOAN_DISBURSED_TO = ["Account", "Seller"] as const;
/** Where a loan's money went when it was paid out. Only an Account disbursal is money that came into the pool (lib/aggregate/expenses.ts). */
export type LoanDisbursedTo = (typeof LOAN_DISBURSED_TO)[number];

export const LOAN_PREPAYMENT_EFFECTS = ["Reduce-Tenure", "Reduce-Emi"] as const;
/** What a prepayment does to the rest of the schedule: the same EMI for fewer months, or a lower EMI to the same end. */
export type LoanPrepaymentEffect = (typeof LOAN_PREPAYMENT_EFFECTS)[number];
/** A prepayment's effect, which can also close the loan (foreclosure). */
export type PrepaymentEffect = LoanPrepaymentEffect | "Close";
export type PrepaymentSource = "Manual" | "Excess-Emi";

/**
 * Principal paid off beyond the EMIs (system-design.md, Loan, "Prepayments"). Saving one rebuilds the pending
 * installments after it; paid installments never change.
 */
export interface LoanPrepayment {
  id: string;
  loanId: string;
  date: string;
  /** The principal it pays off. */
  amount: number;
  /** The bank's charge with GST: a separate debit that doesn't reduce principal. */
  charge: number;
  effect: PrepaymentEffect;
  /** Manual, or Excess-Emi when it's the part of an EMI payment above the EMI. */
  source: PrepaymentSource;
  /** The installment it was paid with, for Excess-Emi: the rebuild starts after that installment. */
  installmentId?: string;
  paidFromAccountId?: string;
  paidFromCardId?: string;
  /** The bank's own figures from its revised schedule. When set, the rebuild uses them instead of its own. */
  bankEmi?: number;
  bankInstallments?: number;
}

export interface LoanInstallment {
  id: string;
  loanId: string;
  installmentNumber: number;
  dueDate: string;
  openingBalance: number;
  principalDue: number;
  interestDue: number;
  totalDue: number;
  status: LoanInstallmentStatus;
  amountPaid?: number;
  paidDate?: string;
  overdueCharge?: number;
  paidFromAccountId?: string;
  paidFromCardId?: string;
}

// --- Insurance ---

/**
 * What a policy insures, as the Policies tab's kind dropdown lists it. Accident is a personal
 * accident cover, such as the owner-driver cover that goes with a vehicle. The kind decides which
 * fields the forms ask for (a vehicle has an IDV and a no-claim step); the Sheet keeps one shape.
 */
export const POLICY_KINDS = ["Health", "Life", "Motor", "Home", "Accident"] as const;
export type PolicyKind = (typeof POLICY_KINDS)[number];

/** A cancelled policy is left out of every total and keeps its payments, as a cancelled subscription does. Lapsed is worked out from the dates, never stored. */
export const POLICY_STATUSES = ["Active", "Cancelled"] as const;
export type PolicyStatus = (typeof POLICY_STATUSES)[number];
/** Nothing in the app writes Pending yet (a quote not yet paid); it stays so a row that has it still reads. */
export const POLICY_PAYMENT_STATUSES = ["Pending", "Paid"] as const;
export type PolicyPaymentStatus = (typeof POLICY_PAYMENT_STATUSES)[number];

/** The colours a policy can be given: the whole palette, as for a subscription. */
export const POLICY_COLORS = COLORS;
export type PolicyColor = Color;

/** A term can buy one to five years of cover (a single premium for several years is one payment). */
export const MAX_POLICY_YEARS = 5;
/** The no-claim bonus steps of a motor policy, in percent. The insurer's certificate is the truth; the app can't see claims. */
export const NCB_STEPS = [0, 20, 25, 35, 45, 50] as const;

export interface Policy {
  id: string;
  name: string;
  kind: PolicyKind;
  insurer: string;
  /** Kept whole in the private Sheet. A view must cut it to its last four characters before the page gets it: never hand a whole Policy to a client component. */
  policyNumber?: string;
  /** What it covers, as the page groups policies: "You", "Parents", "Car", "Bike", "Home". */
  covers: string;
  /** More about what it covers, such as a vehicle's model and the end of its registration. */
  coversDetail?: string;
  /** The sum insured, or the IDV for a vehicle: what the current term covers. */
  sumInsured: number;
  status: PolicyStatus;
  /** The day it was cancelled. Optional: a policy can be cancelled without a date. */
  endedOn?: string;
  color?: PolicyColor;
  /** Where it's usually paid from, at most one set. New payments start from it. */
  paidFromAccountId?: string;
  paidFromCardId?: string;
  /** The add-ons and extra covers, separated by commas. */
  addOns?: string;
  claimsPhone?: string;
  documentUrl?: string;
  /** Anything to look up when claiming: waiting periods, deductible, what it excludes. */
  notes?: string;
}

/** One term of a policy: the cover a premium bought and what it cost. Renewing records the next one. */
export interface PolicyPayment {
  id: string;
  policyId: string;
  /** The first day of the cover this premium bought. The last day is `years` later, less one day. */
  periodStart: string;
  /** How many years the premium buys. A single premium for three years is one payment with years 3. */
  years: number;
  /** What was paid, in all, with GST. */
  amount: number;
  /** Blank when the day isn't known: the term start stands in, and the page marks it assumed. */
  paidOn?: string;
  status: PolicyPaymentStatus;
  paidFromAccountId?: string;
  paidFromCardId?: string;
  /** What this term covered (the IDV for a vehicle), when it differs from the policy's current one. */
  sumInsured?: number;
  /** A motor policy's no-claim bonus step on this term, in percent. */
  ncb?: number;
}

// --- Goals ---
// A goal is an earmark, not money: the money already sits in an account the app counts, so a goal never changes
// net worth. What's saved is derived from GoalContributions, never typed as a total (docs/design/goals.md).

/** The fixed category list. Each has a colour and an icon on the page, so there's no icon column. */
export const GOAL_CATEGORIES = ["Vehicle", "Home", "Appliance", "Gadget", "Travel", "Education", "Family", "Health", "Other"] as const;
export type GoalCategory = (typeof GOAL_CATEGORIES)[number];
/** Need: something breaks or a duty is missed without it. Want: everything else. It decides who gets money first. */
export const GOAL_NECESSITIES = ["Need", "Want"] as const;
export type GoalNecessity = (typeof GOAL_NECESSITIES)[number];
/** The time horizon, picked per goal (Prathik, 2026-10-29): Major is a long-term financial commitment, Minor a short-term thing. Not derived from the amount or the dates. */
export const GOAL_SCALES = ["Minor", "Major"] as const;
export type GoalScale = (typeof GOAL_SCALES)[number];
/** A Fixed date can't slip (a wedding, the old fridge is dead) and is served first; a Flexible one slides if money is short. */
export const GOAL_DATE_TYPES = ["Fixed", "Flexible"] as const;
export type GoalDateType = (typeof GOAL_DATE_TYPES)[number];
/** Funded, overdue, on track and behind are worked out, never stored (the FD `Matured` lesson). */
export const GOAL_STATUSES = ["Active", "Paused", "Done", "Dropped"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];
/** A Take-back releases money from a goal: when it's dropped, or the plan changes. */
export const GOAL_CONTRIBUTION_KINDS = ["Set-aside", "Take-back"] as const;
export type GoalContributionKind = (typeof GOAL_CONTRIBUTION_KINDS)[number];
export const GOAL_COLORS = COLORS;
export type GoalColor = Color;

export interface Goal {
  id: string;
  name: string;
  /** A top-level goal's id. A goal with a parent can't have children: one level only. */
  parentId?: string;
  category: GoalCategory;
  necessity: GoalNecessity;
  scale: GoalScale;
  /** This goal's own part. A leaf must be above 0; a parent's can be 0 (its sub-goals hold the rest). */
  amount: number;
  /** Blank is "someday". */
  targetDate?: string;
  /** A row without one reads as Flexible. */
  dateType?: GoalDateType;
  /** When saving began: the expected-pace line counts from it. */
  startDate: string;
  /** What you intend to put aside each month. */
  plannedMonthly?: number;
  status: GoalStatus;
  /** Set when Done: the day it was bought, what it cost, and where it was paid from (an account or a card, at most one). */
  doneOn?: string;
  actualCost?: number;
  paidFromAccountId?: string;
  paidFromCardId?: string;
  /** A row without one shows its category's colour. */
  color?: GoalColor;
  link?: string;
  notes?: string;
}

export interface GoalContribution {
  id: string;
  goalId: string;
  date: string;
  /** Above 0. */
  amount: number;
  kind: GoalContributionKind;
  /** Where the money actually sits, for the earmark check. */
  accountId?: string;
  note?: string;
}

// --- Investments ---
// Positions/holdings are never stored as raw rows — they're computed in
// lib/aggregate/investments.ts from this transaction log.

export type InvestmentMarket = "IND" | "US";
export type InvestmentCurrency = "INR" | "USD";
export type TradeType = "Buy" | "Sell";
// How the shares were acquired. RSU vests and ESPP purchases are logged as
// a normal Buy (quantity + price = FMV at vest, or the discounted purchase
// price) — this field just tags which kind, it doesn't change the row shape.
export type InvestmentSource = "Market" | "RSU" | "ESPP";
/**
 * What kind of holding it is. The market (IND or US) already says where, so these don't repeat
 * it: an Indian equity is `Equity` on `IND`, a US stock `Equity` on `US`. RSU is a `source`, not
 * an asset type: vested NTAP and NTAP bought on the market are one holding.
 */
export const INVESTMENT_ASSET_TYPES = ["Equity", "ETF", "Mutual-Fund", "Debt-Fund", "Gold", "Other"] as const;
export type InvestmentAssetType = (typeof INVESTMENT_ASSET_TYPES)[number];

export interface InvestmentTransaction {
  id: string;
  tradeDate: string;
  symbol: string;
  market: InvestmentMarket;
  currency: InvestmentCurrency;
  tradeType: TradeType;
  source: InvestmentSource;
  quantity: number;
  price: number;
  total: number;
  assetType: InvestmentAssetType;
  broker: string;
  /** Debited for a Buy, credited for a Sell. */
  settlementAccountId?: string;
  /**
   * USD→INR rate on `tradeDate`, captured once and never recomputed — a
   * historical fact for cost-basis math, distinct from the live rate in
   * `Prices` used for today's portfolio value. Only meaningful when
   * `market` is "US"; leave blank for "IND".
   */
  fxRateToInr?: number;
  /**
   * Which shares a Sell took: the ones bought with cash (Market), an ESPP purchase's or an RSU vest's. Only a Sell has it, and only
   * "How it came in" reads it. Left blank, an ESPP sale or an RSU sell-to-cover took its own source's shares and any other sale is
   * counted in proportion to what was held (docs/system-design.md, "How it came in").
   */
  soldFrom?: InvestmentSource;
}

// --- Fixed deposits ---
// Structurally the mirror of a Loan (money placed with a bank rather than
// borrowed from one), but simpler: no repayment schedule, just a principal
// that grows to a bank-quoted maturity value. That maturity amount is
// stored as a fact from the bank, not computed — real FDs compound on
// conventions (quarterly compounding, day-count basis) that vary by bank,
// so guessing the formula risks being confidently wrong, the same mistake
// avoided for Loan EMI math.

export type FixedDepositCompounding = "Cumulative" | "Non-Cumulative";
export type FixedDepositStatus = "Active" | "Matured" | "Closed";
/** How a closed deposit ended: when its term ran out, or early (his FD app calls these Matured and Pre-closed). */
export const FIXED_DEPOSIT_CLOSE_KINDS = ["Matured", "Pre-closed"] as const;
export type FixedDepositCloseKind = (typeof FIXED_DEPOSIT_CLOSE_KINDS)[number];

export interface FixedDeposit {
  id: string;
  name: string;
  /** Optional: his FD app doesn't show the bank. */
  bankName?: string;
  principalAmount: number;
  interestRate: number;
  compoundingType: FixedDepositCompounding;
  /** Only meaningful for Non-Cumulative (interest paid out, not reinvested). */
  payoutFrequency?: RecurrenceCycle;
  startDate: string;
  maturityDate: string;
  /** Bank-quoted, not computed — see the note above. Optional: his FD app doesn't show it, so the value is estimated until it is entered. */
  maturityAmount?: number;
  accountId?: string;
  status: FixedDepositStatus;
  /** Only on a Closed deposit: the day the money was received, what was received, and how it ended. */
  closedDate?: string;
  receivedAmount?: number;
  closeKind?: FixedDepositCloseKind;
}

// ---------- EPF (ADR 0011): contributions plus yearly interest, never a stored balance ----------
export const EPF_ENTRY_KINDS = ["Contribution", "Interest", "Opening"] as const;
export type EpfEntryKind = (typeof EPF_ENTRY_KINDS)[number];
/** Where an entry came from: read from a passbook, or entered by hand (counted, but marked less certain). */
export const EPF_ENTRY_SOURCES = ["Passbook", "Typed"] as const;
export type EpfEntrySource = (typeof EPF_ENTRY_SOURCES)[number];
/** A rate someone entered: declared by EPFO, or assumed for a year not declared yet. A credited year's rate is worked out, never stored. */
export const EPF_RATE_SOURCES = ["Declared", "Assumed"] as const;
export type EpfRateSource = (typeof EPF_RATE_SOURCES)[number];

export const EPF_ACCOUNT_STATUSES = ["Active", "Closed"] as const;
export type EpfAccountStatus = (typeof EPF_ACCOUNT_STATUSES)[number];

export interface EpfAccount {
  id: string;
  /** Such as "NetApp India". */
  name: string;
  establishment?: string;
  /** To match a statement to the account. The UAN, date of birth and the whole member ID are never stored. */
  memberIdLast4?: string;
  status: EpfAccountStatus;
  /** Both shares together, for the growth path; defaults to the last credit. */
  projectionCredit?: number;
  /** The day the latest imported passbook was printed: it is complete up to then. Set only by an import. */
  confirmedThrough?: string;
}

export interface EpfEntry {
  id: string;
  epfAccountId: string;
  kind: EpfEntryKind;
  /** The day it was credited; 31 March for a year's interest. */
  date: string;
  /** A contribution's wage month, "2026-09". */
  wageMonth?: string;
  /** Amounts in rupees. The pension share (EPS) earns no interest here. */
  employee: number;
  employer: number;
  pension: number;
  source: EpfEntrySource;
}

export interface EpfRate {
  id: string;
  epfAccountId: string;
  /** "2026-27". */
  financialYear: string;
  ratePercent: number;
  source: EpfRateSource;
}

// ---------- Targets and limits he sets on what he holds (docs/design/investments.md, "Your targets" and "How concentrated") ----------
/** The four buckets a target is set on, as the design draws them. */
export const TARGET_NAMES = ["India-Equity", "US-Equity", "Debt", "Gold"] as const;
/**
 * The limits he can set on his own holdings: no one holding above a share (One-Holding), dollars above a share (Dollars), debt below a share
 * (Debt-Floor, the only floor) and single companies above a share (Single-Companies).
 */
export const LIMIT_NAMES = ["One-Holding", "Dollars", "Debt-Floor", "Single-Companies"] as const;
export const INVESTMENT_TARGET_NAMES = [...TARGET_NAMES, ...LIMIT_NAMES] as const;
export const INVESTMENT_TARGET_KINDS = ["Target", "Limit"] as const;
export type InvestmentTargetKind = (typeof INVESTMENT_TARGET_KINDS)[number];
export type InvestmentTargetName = (typeof INVESTMENT_TARGET_NAMES)[number];

/** One number he sets: a target share for a bucket, or a limit on his holdings. Compared with what he holds, never suggested by the app. */
export interface InvestmentTarget {
  id: string;
  kind: InvestmentTargetKind;
  name: InvestmentTargetName;
  /** A percent of what he holds, 0 to 100 (35 is 35%). */
  percent: number;
}

// ---------- Prices (ADR 0013): what each instrument is, and the closes saved once a day ----------
/** A holding's identity and where its price comes from. A holding with no Instruments row is valued at cost and the page says so. */
export interface Instrument {
  id: string;
  /** How it appears on his trades: NTAP, NIFTYBEES. */
  symbol: string;
  market: InvestmentMarket;
  name: string;
  assetType: InvestmentAssetType;
  /** Yahoo's ticker (`NTAP`, `NIFTYBEES.NS`) or, for a mutual fund, its all-digit AMFI scheme code. */
  priceTicker: string;
  color?: Color;
}

/** Where a saved close came from. */
export const PRICE_SOURCES = ["Yahoo", "AMFI", "Frankfurter"] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

/** One day's close for one ticker (an instrument's, an index's such as `^NSEI`, or `USDINR=X`), saved as it was read. */
export interface PriceSnapshot {
  id: string;
  /** An ISO day, on the exchange's own calendar. */
  date: string;
  ticker: string;
  close: number;
  currency: InvestmentCurrency;
  source: PriceSource;
}

// ---------- Lent out: money lent to people, tracked outside any bank (docs/system-design.md, "Lent out") ----------
/** Accruing: simple interest builds up and is paid with the principal, whenever the borrower pays. Paid-out: a fixed amount comes every period, and the principal stays out. */
export const LENT_INTEREST_MODES = ["Accruing", "Paid-out"] as const;
export type LentInterestMode = (typeof LENT_INTEREST_MODES)[number];
export const LENT_LOAN_STATUSES = ["Active", "Repaid"] as const;
export type LentLoanStatus = (typeof LENT_LOAN_STATUSES)[number];

export interface LentLoan {
  id: string;
  borrowerName: string;
  /** What was handed over, before any of it was paid back. */
  principalAmount: number;
  /** The day the money was handed over: simple interest counts from it. */
  startDate: string;
  interestMode: LentInterestMode;
  /** Annual simple interest, in percent. Required when the interest accrues; a paid-out loan's rate is worked out from what it pays. */
  interestRate?: number;
  /** Only for a Paid-out loan: how often the fixed amount arrives, and how much. */
  payoutFrequency?: RecurrenceCycle;
  payoutAmount?: number;
  status: LentLoanStatus;
  /** The day the last of it came back. Only on a Repaid loan. */
  closedDate?: string;
  /** Only a Paid-out loan: the income source its interest arrives through (ADR 0014). Added on the end of the tab for the Lent page. */
  incomeSourceId?: string;
  /** The loan's colour on the Lent page. A row without one gets a stable one from its id (lentLoanColor in lib/aggregate/lentOut.ts). */
  color?: CardColor;
  /** The bank account the money left, so Accounts counts it going out (and repayments coming back to it). Blank: not counted there. */
  paidFromAccountId?: string;
}

/** What a repayment paid: some of the principal, or some interest. */
export const LENT_REPAYMENT_KINDS = ["Principal", "Interest"] as const;
export type LentRepaymentKind = (typeof LENT_REPAYMENT_KINDS)[number];

/** Money that came back on a lent loan. Interest of a Paid-out loan arrives as Income instead, so this holds mostly principal and an Accruing loan's interest. */
export interface LentRepayment {
  id: string;
  lentLoanId: string;
  date: string;
  amount: number;
  kind: LentRepaymentKind;
}

// --- Expenses (docs/design/expenses.md) ---

/** What a big spend was, as the BigSpends tab's category dropdown lists it. Each has a colour and an icon on the page. */
export const BIG_SPEND_CATEGORIES = ["Travel", "Shopping", "Electronics", "Home", "Health", "Gifts", "Vehicle", "Education", "Other"] as const;
export type BigSpendCategory = (typeof BIG_SPEND_CATEGORIES)[number];

/**
 * A large purchase he enters by hand, so a month's spending can say what made it high. On Expenses it explains part of a month and never
 * adds to it: one on a card is already inside that card's bill, and one from a bank account is already inside cash and UPI. On Accounts one
 * from a bank account is money that left it, an expense like a bill, since nothing else records it (lib/aggregate/accountFlows.ts).
 */
export interface BigSpend {
  id: string;
  date: string;
  amount: number;
  /** What it was: "Flights home", "Diwali shopping". */
  name: string;
  category: BigSpendCategory;
  /** At most one set, as on payments: the bank account it left, or the card it was charged to. */
  paidFromAccountId?: string;
  paidFromCardId?: string;
  note?: string;
}

// --- Daily spends (docs/design/daily.md) ---

/** How an everyday spend was paid, as the DailySpends tab's method dropdown lists it. "Card" is a credit card; "Cash" is cash he kept note of (a bank withdrawal is not a spend). */
export const DAILY_SPEND_METHODS = ["UPI", "Card", "Cash"] as const;
export type DailySpendMethod = (typeof DAILY_SPEND_METHODS)[number];

/**
 * One everyday spend he writes down by hand, a rough diary of where the day's money went. It feeds only the Daily page: it is
 * not read by Expenses, Cards or Accounts, whose figures come from statements and balances, so it never double counts.
 */
export interface DailySpend {
  id: string;
  date: string;
  amount: number;
  method: DailySpendMethod;
  /** A category's id: a built-in one's ("food", lib/daily/categories.ts) or a DailyCategories row's. Free text in the Sheet, since the list grows. */
  category?: string;
  /** What it was: "Lunch", "Auto to office". */
  note?: string;
}

/** Whether a category is offered when adding a spend. Hidden ones stay on the spends that have them. Never deleted. */
export const DAILY_CATEGORY_STATUSES = ["Active", "Hidden"] as const;
export type DailyCategoryStatus = (typeof DAILY_CATEGORY_STATUSES)[number];

/**
 * A category he added, or a change to a built-in one (a rename, a colour, hiding it). The eight built-in categories live in code
 * (lib/daily/categories.ts); `builtIn` names the one a row changes, and is blank on one he added.
 */
export interface DailyCategory {
  id: string;
  name: string;
  color: Color;
  status: DailyCategoryStatus;
  builtIn?: string;
}

/**
 * The monthly limit on the Daily page. One row per change, not per month: a month uses the latest row at or before it,
 * so a row is added only when the limit changes (lib/aggregate/dailySpends.ts, limitFor).
 */
/** The app's looks (ADR 0018), as the Settings tab's `look` row holds them. Classic is the default. */
export const LOOKS = ["Classic", "Neubrutalism"] as const;
export type Look = (typeof LOOKS)[number];

/** The keys a Settings row can have. Each key has one row. */
export const SETTING_KEYS = ["look"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** One app-wide setting (ADR 0018): a key and its value, one row per key, so every device reads the same. */
export interface Setting {
  id: string;
  key: SettingKey;
  value: string;
}

export interface DailyBudget {
  id: string;
  /** "2026-11": the first month the limit applies to. */
  month: string;
  limit: number;
}

/**
 * A limit for one category (docs/design/daily.md, round 6, L1): the first month it applies to and how much. One row per change, like DailyBudget, per
 * category; a month uses the latest row at or before it. A limit of 0 means "no limit from this month on", so a limit can be taken off without deleting rows.
 */
export interface DailyCategoryLimit {
  id: string;
  /** A category's id (lib/daily/categories.ts). */
  category: string;
  /** "YYYY-MM": the first month it applies to. */
  month: string;
  limit: number;
}
