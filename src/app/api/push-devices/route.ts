import { NextResponse } from "next/server";
import { handleRouteErrors } from "@/lib/api/createCrudRoutes";
import { todayIso } from "@/lib/format/date";
import { createPushDeviceSchema, pushDevicesRepository } from "@/lib/sheets/pushDevices";

/**
 * Turning the reminder notification on and off for one browser (ADR 0019). Behind the sign-in like every /api route, and not listed for
 * Claude. There is no GET: a device's address and keys are never sent back out.
 */

/** Registers a browser. The same one again (its keys may have changed) updates its row instead of adding a second. */
export async function POST(request: Request) {
  return handleRouteErrors(async () => {
    const body = (await request.json().catch(() => null)) as { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; device?: unknown } | null;
    const parsed = createPushDeviceSchema.safeParse({
      endpoint: body?.subscription?.endpoint,
      p256dh: body?.subscription?.keys?.p256dh,
      auth: body?.subscription?.keys?.auth,
      device: body?.device,
      addedOn: todayIso(),
    });
    if (!parsed.success) return NextResponse.json({ error: "That isn't a browser push subscription" }, { status: 400 });
    const { endpoint, p256dh, auth, device, addedOn } = parsed.data;
    const existing = (await pushDevicesRepository.list()).find((d) => d.endpoint === endpoint);
    if (existing) await pushDevicesRepository.update(existing.id, { p256dh, auth, device });
    else await pushDevicesRepository.create({ endpoint, p256dh, auth, device, addedOn });
    return NextResponse.json({ ok: true }, { status: existing ? 200 : 201 });
  });
}

/** Forgets a browser, by its address. Forgetting one that isn't there is fine. */
export async function DELETE(request: Request) {
  return handleRouteErrors(async () => {
    const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
    if (typeof body?.endpoint !== "string" || body.endpoint === "") return NextResponse.json({ error: "Which browser?" }, { status: 400 });
    await pushDevicesRepository.removeWhere((row) => row.endpoint === body.endpoint);
    return NextResponse.json({ ok: true });
  });
}
