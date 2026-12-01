import { HEADS_UP_DAYS, type Reminder, type ReminderWhen } from "../aggregate/reminders";
import { formatDayDate } from "../format/date";
import { formatInr } from "../format/money";

/**
 * The morning reminder in words (docs/adr/0019-reminders.md). One list, two forms, picked 2026-12-01: the phone push has **no amounts**,
 * since it shows on a lock screen; the email, which only he opens, has them. Pure, so the wording is tested.
 */

/** A phone notification stays short: this many lines, then "and N more". */
export const PUSH_MAX_LINES = 4;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** When, in words: "due in 3 days (Fri, Dec 4)", "due today", "overdue by 2 days (was due Mon, Nov 30)", "expected Tue, Dec 1, 4 days late". */
export function whenText(r: Pick<Reminder, "kind" | "when" | "date" | "days">): string {
  const day = formatDayDate(r.date);
  switch (r.when) {
    case "soon":
      return r.kind === "deposit" ? `in ${plural(r.days, "day")} (${day})` : `due in ${plural(r.days, "day")} (${day})`;
    case "today":
      return r.kind === "deposit" ? "today" : "due today";
    case "overdue":
      return `overdue by ${plural(-r.days, "day")} (was due ${day})`;
    case "late":
      return `expected ${day}, not in yet (${plural(-r.days, "day")} late)`;
  }
}

/** One line of the push: what and when, never an amount. */
export const pushLine = (r: Reminder): string => `${r.label}: ${whenText(r)}`;

/** One line of the email: what, how much, and when. */
export const emailLine = (r: Reminder): string => `${r.label}: ${formatInr(r.amount)}, ${whenText(r)}`;

const COUNT_WORDS: Record<ReminderWhen, (n: number) => string> = {
  overdue: (n) => `${n} overdue`,
  late: (n) => `${n} income late`,
  today: (n) => `${n} due today`,
  soon: (n) => `${n} in ${plural(HEADS_UP_DAYS, "day")}`,
};

/** "1 overdue, 2 due today, 1 in 3 days": the counts in the reminders' own order (most pressing first). */
export function countsText(reminders: Reminder[]): string {
  const counts = new Map<ReminderWhen, number>();
  for (const r of reminders) counts.set(r.when, (counts.get(r.when) ?? 0) + 1);
  return (["overdue", "late", "today", "soon"] as const).filter((w) => counts.has(w)).map((w) => COUNT_WORDS[w](counts.get(w)!)).join(", ");
}

export interface PushMessage {
  title: string;
  body: string;
}

/** The phone notification, or null on a day with nothing to say (nothing is sent then). */
export function pushMessage(reminders: Reminder[]): PushMessage | null {
  if (reminders.length === 0) return null;
  const shown = reminders.slice(0, PUSH_MAX_LINES).map(pushLine);
  const more = reminders.length - shown.length;
  return { title: countsText(reminders), body: [...shown, ...(more > 0 ? [`and ${more} more`] : [])].join("\n") };
}

export interface EmailMessage {
  subject: string;
  /** Plain text, one reminder a line, with amounts. */
  text: string;
}

/** The email, or null on a day with nothing to say. */
export function emailMessage(reminders: Reminder[], today: string): EmailMessage | null {
  if (reminders.length === 0) return null;
  return {
    subject: `Reminders for ${formatDayDate(today)}: ${countsText(reminders)}`,
    text: [`${countsText(reminders)}.`, "", ...reminders.map((r) => `- ${emailLine(r)}`)].join("\n"),
  };
}
