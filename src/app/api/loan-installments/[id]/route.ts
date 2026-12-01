import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { handleRouteErrors } from "@/lib/api/createCrudRoutes";
import { todayIso } from "@/lib/format/date";
import { formatInr } from "@/lib/format/money";
import { CACHE_TAGS } from "@/lib/sheets/cached";
import { LOAN_INSTALLMENT_SCHEDULE_FIELDS, loanInstallmentsRepository, updateLoanInstallmentSchema } from "@/lib/sheets/loanInstallments";
import { editInstallmentPayment, markInstallmentPaid, unknownPlace, type LoanWriteResult, type PaidFrom } from "@/lib/sheets/loanPayments";

const refused = (message: string) => NextResponse.json({ error: message }, { status: 409 });

function invalidateLoans() {
  revalidateTag(CACHE_TAGS.loans, "max");
  revalidateTag(CACHE_TAGS.loanInstallments, "max");
  revalidateTag(CACHE_TAGS.loanPrepayments, "max");
}

/** A refusal or a missing row, as the route answers it. */
function notWritten(outcome: Exclude<LoanWriteResult<unknown>, { ok: true }>, id: string): NextResponse {
  if ("gone" in outcome) return NextResponse.json({ error: outcome.gone === "EMI" ? `There's no installment ${id}` : "Its loan isn't in the Sheet any more" }, { status: 404 });
  return refused(outcome.refusal.message);
}

/**
 * Custom (not createItemRoute): marking an EMI paid or correcting a paid one follows the Loans page's Mark paid and
 * Edit payment rules (lib/sheets/loanPayments.ts), so an amount below the EMI is refused and one above it becomes a
 * prepayment that rebuilds the EMIs after it, however the write arrives. The schedule's own fields can't be changed.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRouteErrors(async () => {
    const { id } = await params;
    const body: unknown = await request.json();
    const schedule = body !== null && typeof body === "object" ? LOAN_INSTALLMENT_SCHEDULE_FIELDS.filter((field) => field in body) : [];
    if (schedule.length) return refused(`${schedule.join(", ")} ${schedule.length === 1 ? "comes" : "come"} from the loan's schedule and can't be changed. The EMIs are worked out from the loan and its prepayments`);
    const parsed = updateLoanInstallmentSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    const patch = parsed.data;

    const stored = await loanInstallmentsRepository.get(id);
    if (!stored) return NextResponse.json({ error: `There's no installment ${id}` }, { status: 404 });
    const label = `EMI ${stored.installmentNumber}`;
    const status = patch.status ?? stored.status;
    const payment = (["paidDate", "amountPaid", "overdueCharge", "paidFromAccountId", "paidFromCardId", "prepaymentEffect", "prepaymentCharge"] as const).filter((field) => field in patch);

    if (status === "Pending") {
      if (stored.status === "Paid") return refused(`${label} is marked paid, and can't be set back to pending here`);
      if (payment.length) return refused(`${label} isn't paid yet. To mark it paid, set status to Paid with paidDate and amountPaid`);
      return NextResponse.json(stored);
    }

    // Naming one place clears the other, as the forms do, and "" names none; naming neither keeps what's stored, or on
    // marking paid takes the loan's usual place, as the Mark paid dialog starts with.
    const placeGiven = "paidFromAccountId" in patch || "paidFromCardId" in patch;
    const place: PaidFrom = placeGiven ? { paidFromAccountId: patch.paidFromAccountId || undefined, paidFromCardId: patch.paidFromCardId || undefined } : { paidFromAccountId: stored.paidFromAccountId, paidFromCardId: stored.paidFromCardId };
    if (placeGiven) {
      const unknown = await unknownPlace(place);
      if (unknown) return refused(unknown.message);
    }

    if (stored.status === "Pending") {
      if (patch.paidDate === undefined || patch.amountPaid === undefined) return refused(`To mark ${label} paid, give paidDate and amountPaid (at least its EMI, ${formatInr(stored.totalDue)})`);
      const outcome = await markInstallmentPaid({ installmentId: id, paidDate: patch.paidDate, amountPaid: patch.amountPaid, overdueCharge: patch.overdueCharge, ...place, usualPlaceIfNone: !placeGiven, effect: patch.prepaymentEffect, charge: patch.prepaymentCharge }, todayIso());
      if (!outcome.ok) return notWritten(outcome, id);
      invalidateLoans();
      const { installment, excess, prepayment, closes, prepaymentFailed } = outcome.value;
      if (prepaymentFailed) {
        return NextResponse.json({ error: `${label} is marked paid at its own amount, but the ${formatInr(excess)} above it couldn't be saved as a prepayment. Add it with add_record on loan_prepayments.` }, { status: 500 });
      }
      return NextResponse.json(prepayment ? { ...installment, prepayment, loanClosed: closes } : installment);
    }

    // Paid, and staying paid: a correction (Edit payment). Editing never makes or removes a prepayment.
    if (!payment.length) return NextResponse.json(stored);
    if (patch.prepaymentEffect !== undefined || patch.prepaymentCharge !== undefined) return refused(`${label} is already paid. What extra does is set when an EMI is first marked paid; to prepay more, add a loan_prepayments record`);
    const paidDate = patch.paidDate ?? stored.paidDate;
    const amountPaid = patch.amountPaid ?? stored.amountPaid;
    if (paidDate === undefined || amountPaid === undefined) return refused(`${label} is marked paid without its day or amount. Give both paidDate and amountPaid`);
    const outcome = await editInstallmentPayment({ installmentId: id, paidDate, amountPaid, overdueCharge: "overdueCharge" in patch ? patch.overdueCharge : stored.overdueCharge, ...place }, todayIso());
    if (!outcome.ok) return notWritten(outcome, id);
    invalidateLoans();
    return NextResponse.json(outcome.value);
  });
}

/** Removes one installment row. Nothing in the app calls it (a loan's EMIs go with the loan); kept as it was. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRouteErrors(async () => {
    const { id } = await params;
    await loanInstallmentsRepository.remove(id);
    revalidateTag(CACHE_TAGS.loanInstallments, "max");
    return new NextResponse(null, { status: 204 });
  });
}
