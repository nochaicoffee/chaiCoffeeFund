import { NextResponse } from "next/server";
import { loadOverviewData } from "@/app/overview/loadOverviewData";
import { handleRouteErrors } from "@/lib/api/createCrudRoutes";
import { remindersFor } from "@/lib/aggregate/reminders";
import { formatDayDate, todayIso } from "@/lib/format/date";
import { dailyEmailKey, sendEmail, type EmailEnv, type EmailOutcome } from "@/lib/reminders/email";
import { emailMessage, pushMessage, type EmailMessage } from "@/lib/reminders/messages";

/** What a send reports: counts and outcomes only, never what is due or how much, so the cron log says nothing about his money. */
export interface SendReport {
  today: string;
  reminders: number;
  email: EmailOutcome["status"] | "nothing-to-send";
  /** Why email was off or failed, in words with no secret in them. */
  reason?: string;
}

/** A test send says so, and goes out even on a quiet day, so he can check the email arrives. */
function testMessage(message: EmailMessage | null, today: string): EmailMessage {
  if (message) return { subject: `[Test] ${message.subject}`, text: `This is a test send from chaiCoffeeFund.\n\n${message.text}` };
  return { subject: `[Test] Reminders for ${formatDayDate(today)}: nothing due`, text: "This is a test send from chaiCoffeeFund. Nothing needs you today, so the daily email would stay quiet." };
}

/**
 * Sends today's reminders (docs/adr/0019-reminders.md): `POST /api/reminders/send`, behind the sign-in like every other route, and called
 * in-process by the daily cron. Email only for now (step 2); the phone push joins in step 3.
 *
 * - `?dryRun=1` sends nothing and answers with what would be sent, wording and all, for checking by hand (it is behind the sign-in).
 * - `?test=1` sends a marked test email now, even on a quiet day, under its own key so it can be repeated. The daily send is once a day.
 */
export async function POST(request: Request) {
  return handleRouteErrors(async () => {
    const params = new URL(request.url).searchParams;
    const dryRun = params.get("dryRun") === "1";
    const test = params.get("test") === "1";
    const today = todayIso();
    const reminders = remindersFor(await loadOverviewData(), today);
    const message = emailMessage(reminders, today);

    if (dryRun) return NextResponse.json({ today, reminders: reminders.length, email: message, push: pushMessage(reminders) });

    const toSend = test ? testMessage(message, today) : message;
    if (!toSend) return NextResponse.json({ today, reminders: 0, email: "nothing-to-send" } satisfies SendReport);
    const outcome = await sendEmail(toSend, test ? `chai-reminders-test-${Date.now()}` : dailyEmailKey(today), process.env as EmailEnv);
    const report: SendReport = { today, reminders: reminders.length, email: outcome.status, ...("reason" in outcome ? { reason: outcome.reason } : {}) };
    return NextResponse.json(report, { status: outcome.status === "error" ? 502 : 200 });
  });
}
