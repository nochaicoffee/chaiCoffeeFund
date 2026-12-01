import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { handleRouteErrors } from "@/lib/api/createCrudRoutes";
import { todayIso } from "@/lib/format/date";
import { CACHE_TAGS } from "@/lib/sheets/cached";
import { recordPrepayment, unknownPlace } from "@/lib/sheets/loanPayments";
import { addLoanPrepaymentSchema, loanPrepaymentsRepository } from "@/lib/sheets/loanPrepayments";

export async function GET() {
  return handleRouteErrors(async () => NextResponse.json(await loanPrepaymentsRepository.list()));
}

// Custom (not createListRoute): a prepayment also rebuilds the loan's EMIs after it, and may close the loan, with the
// same rules as the Loans page's Add prepayment (recordPrepayment). No [id] route: the page only adds and deletes them,
// and Claude's connector doesn't delete.
export async function POST(request: Request) {
  return handleRouteErrors(async () => {
    const parsed = addLoanPrepaymentSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    const place = await unknownPlace(parsed.data);
    if (place) return NextResponse.json({ error: place.message }, { status: 409 });
    const outcome = await recordPrepayment({ ...parsed.data, amount: parsed.data.amount ?? 0, usualPlaceIfNone: true }, todayIso());
    if (!outcome.ok) {
      if ("gone" in outcome) return NextResponse.json({ error: `There's no loan ${parsed.data.loanId}` }, { status: 404 });
      return NextResponse.json({ error: outcome.refusal.message }, { status: 409 });
    }
    revalidateTag(CACHE_TAGS.loans, "max");
    revalidateTag(CACHE_TAGS.loanInstallments, "max");
    revalidateTag(CACHE_TAGS.loanPrepayments, "max");
    return NextResponse.json({ ...outcome.value.prepayment, loanClosed: outcome.value.closes }, { status: 201 });
  });
}
