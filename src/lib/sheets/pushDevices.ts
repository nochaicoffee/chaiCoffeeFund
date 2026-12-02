import "server-only";
import { z } from "zod";
import { createRepository } from "./repository";
import { isoDate, nonEmptyString, clearableToUnset } from "./validation";
import { isPushEndpoint } from "../reminders/pushEndpoint";
import type { PushDevice } from "./types";

/**
 * The browsers that asked for the morning reminder as a notification (ADR 0019). A row is made by the "Turn on reminders" switch, never
 * typed, and removed when it is turned off or the push service says the browser is gone. Not read by any page or over MCP.
 */
const base64Url = z.string().regex(/^[A-Za-z0-9_-]{16,200}={0,2}$/);

const pushDeviceFields = z.object({
  endpoint: z.string().max(1000).refine(isPushEndpoint, "Not a browser push service's address"),
  p256dh: base64Url,
  auth: base64Url,
  device: nonEmptyString.max(40),
  addedOn: isoDate,
  lastSentOn: isoDate.optional(),
});

export const createPushDeviceSchema = pushDeviceFields;
export const updatePushDeviceSchema = pushDeviceFields.partial().extend({ lastSentOn: clearableToUnset(isoDate).optional() });
/** A row as read back from the Sheet: a valid create, plus its id. */
export const pushDeviceRowSchema = pushDeviceFields.extend({ id: nonEmptyString });

/** The PushDevices tab's columns, in order. The tab is created by `/api/dev/sheet-columns?tab=PushDevices` or by /setup. */
export const PUSH_DEVICE_COLUMNS: (keyof PushDevice)[] = ["id", "endpoint", "p256dh", "auth", "device", "addedOn", "lastSentOn"];

export const pushDevicesRepository = createRepository<PushDevice>({
  sheetName: "PushDevices",
  columns: PUSH_DEVICE_COLUMNS,
  dateColumns: ["addedOn", "lastSentOn"],
  schema: pushDeviceRowSchema,
});
