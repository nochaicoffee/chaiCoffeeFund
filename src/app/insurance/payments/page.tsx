import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { RefreshButton } from "@/components/RefreshButton";
import { SkippedRowsNotice } from "@/components/SkippedRowsNotice";
import { HeaderFormButtons, InsuranceFormsProvider } from "@/components/insurance/forms/InsuranceForms";
import { PaymentSections } from "@/components/insurance/PaymentSections";
import { PickChips, Picked } from "@/components/shell/InPageFilter";
import { NO_PICK } from "@/components/shell/noPick";
import { PageHeader } from "@/components/shell/PageHeader";
import { todayIso } from "@/lib/format/date";
import { insuranceFormsData } from "../formsView";
import { loadInsuranceData } from "../loadInsuranceData";
import { insuranceHref } from "../views";
import { paymentsPageView } from "../widgetsView";

export const metadata: Metadata = { title: "Insurance payments" };

/**
 * The premium payments page (as Cards' Statements, Loans' Installments and Income's Entries): every term of every policy, a section
 * each, newest first, with Edit (to enter the day it was paid or where from, which the PDFs don't say) and Delete. `?policy=` shows one
 * policy, and `?demo` shows sample data in development. The forms are the Insurance page's. The policy is switched in the browser (InPageFilter), so every choice is drawn here.
 */
export default async function InsurancePaymentsPage({ searchParams }: PageProps<"/insurance/payments">) {
  const params = await searchParams;
  const today = todayIso();
  const { demo, data, skipped } = await loadInsuranceData(params, today);
  const ids = [NO_PICK, ...data.policies.map((p) => p.id)];
  const choices = ids.map((id) => ({ id, policyId: id === NO_PICK ? undefined : id, view: paymentsPageView(data, today, id === NO_PICK ? undefined : id) }));
  const each = (draw: (choice: (typeof choices)[number]) => ReactNode) => Object.fromEntries(choices.map((c) => [c.id, draw(c)]));
  const picks = [{ id: NO_PICK, name: "All policies" }, ...data.policies.map((p) => ({ id: p.id, name: p.name }))].map((p) => ({ ...p, href: insuranceHref("/insurance/payments", { demo, policy: p.id }) }));

  return (
    <InsuranceFormsProvider forms={insuranceFormsData(data, today, demo !== null)}>
      <div className="flex flex-col gap-5">
        <PageHeader
          section="Insurance"
          eyebrow={
            <Picked
              param="policy"
              views={each((c) => (
                <Link href={insuranceHref("/insurance", { demo, policy: c.policyId })} className="inline-flex min-h-11 items-center gap-1.5 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent md:min-h-0">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="19" y1="12" x2="5" y2="12" />
                    <polyline points="11 6 5 12 11 18" />
                  </svg>
                  Insurance · Payments
                </Link>
              ))}
            />
          }
          title={<Picked param="policy" views={each((c) => (c.policyId ? `Payments · ${data.policies.find((p) => p.id === c.policyId)?.name ?? ""}` : "Payments"))} />}
          actions={
            <>
              <RefreshButton iconOnly />
              <HeaderFormButtons />
            </>
          }
        >
          <Picked param="policy" views={each((c) => <p className="max-w-[720px] text-[length:var(--greeting-sentence-size-sm,15px)] font-semibold text-[color:var(--greeting-sentence-color,var(--muted))] md:text-[length:var(--greeting-sentence-size,15px)]">{c.view.sentence} Edit a payment to enter the day it was paid or where it was paid from.</p>)} />
          {demo !== null && <p className="w-fit rounded-full badge-edge bg-accent-tint px-3 py-1 text-xs font-bold text-accent-text">Sample data. Nothing here is from your Sheet.</p>}
          <SkippedRowsNotice tabs={skipped} />
        </PageHeader>
        <PickChips label="Policies" param="policy" picks={picks} />
        <Picked param="policy" views={each((c) => (c.view.sections.length === 0 ? <p className="rounded-card border border-dashed border-divider bg-surface px-6 py-14 text-center text-sm font-semibold text-muted">{c.policyId ? "This policy has no payment recorded. Renew it to record its next term." : "No payments yet. Add a policy and its first payment is recorded with it."}</p> : <PaymentSections sections={c.view.sections} />))} />
      </div>
    </InsuranceFormsProvider>
  );
}
