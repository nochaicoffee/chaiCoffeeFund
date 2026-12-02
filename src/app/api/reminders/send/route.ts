import { NextResponse } from "next/server";
import { loadOverviewData } from "@/app/overview/loadOverviewData";
import { handleRouteErrors } from "@/lib/api/createCrudRoutes";
import { remindersFor } from "@/lib/aggregate/reminders";
import { formatDayDate, todayIso } from "@/lib/format/date";
import { dailyEmailKey, sendEmail, type EmailEnv, type EmailOutcome } from "@/lib/reminders/email";
import { emailMessage, pushMessage, type EmailMessage, type PushMessage } from "@/lib/reminders/messages";
import { sendPush, type PushEnv, type PushOutcome } from "@/lib/reminders/push";
import { pushDevicesRepository } from "@/lib/sheets/pushDevices";

/** What a send reports: counts and outcomes only, never what is due or how much, so the cron log says nothing about his money. */
export interface SendReport {
  today: string;
  reminders: number;
  email: EmailOutcome["status"] | "nothing-to-send";
  push: PushOutcome["status"] | "nothing-to-send";
  /** Why email or push was off or failed, in words with no secret in them. */
  reason?: string;
  pushReason?: string;
}

/** A test send says so, and goes out even on a quiet day, so he can check it arrives. */
function testEmail(message: EmailMessage | null, today: string): EmailMessage {
  if (message) return { subject: `[Test] ${message.subject}`, text: `This is a test send from chaiCoffeeFund.\n\n${message.text}` };
  return { subject: `[Test] Reminders for ${formatDayDate(today)}: nothing due`, text: "This is a test send from chaiCoffeeFund. Nothing needs you today, so the daily email would stay quiet." };
}

function testPush(message: PushMessage | null): PushMessage {
  if (message) return { title: `[Test] ${message.title}`, body: message.body };
  return { title: "[Test] Nothing due", body: "Reminders reach this device. On a quiet day none is sent." };
}

/**
 * Sends today's reminders (docs/adr/0019-reminders.md): `POST /api/reminders/send`, behind the sign-in like every other route, and called
 * in-process by the daily cron. Email and phone push, each on its own: one being off or failing doesn't stop the other.
 *
 * - `?dryRun=1` sends nothing and answers with what would be sent, wording and all, for checking by hand (it is behind the sign-in).
 * - `?test=1` sends a marked test now, even on a quiet day, so it can be repeated. The daily send is once a day per channel and phone.
 */
export async function POST(request: Request) {
  return handleRouteErrors(async () => {
    const params = new URL(request.url).searchParams;
    const dryRun = params.get("dryRun") === "1";
    const test = params.get("test") === "1";
    const today = todayIso();
    const reminders = remindersFor(await loadOverviewData(), today);
    const email = emailMessage(reminders, today);
    const push = pushMessage(reminders);

    if (dryRun) return NextResponse.json({ today, reminders: reminders.length, email, push });

    if (!test && (!email || !push)) return NextResponse.json({ today, reminders: 0, email: "nothing-to-send", push: "nothing-to-send" } satisfies SendReport);
    const [emailed, pushed] = await Promise.all([
      sendEmail(test ? testEmail(email, today) : email!, test ? `chai-reminders-test-${Date.now()}` : dailyEmailKey(today), process.env as EmailEnv),
      sendPush(test ? testPush(push) : push!, today, process.env as PushEnv, pushDevicesRepository, { test }),
    ]);
    const report: SendReport = {
      today,
      reminders: reminders.length,
      email: emailed.status,
      push: pushed.status,
      ...("reason" in emailed ? { reason: emailed.reason } : {}),
      ...(pushed.reason ? { pushReason: pushed.reason } : {}),
    };
    return NextResponse.json(report, { status: emailed.status === "error" || pushed.status === "error" ? 502 : 200 });
  });
}
