import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { appConfig } from "@/lib/appConfig";
import { MCP_ENTITIES, type McpEntity } from "./entities";
import { SUMMARY_TOPICS, TOPIC_ABOUT } from "./topics";
import type { SummaryArgs } from "./loadSummary";
import { addRecord, listEntities, listRecords, MAX_LIMIT, updateRecord, type ToolOutcome } from "./tools";

// Whose app it is, as the setting has it; "the owner" when OWNER_NAME is unset.
const possessive = appConfig.ownerName ? `${appConfig.ownerName}'s` : "the owner's";
const INSTRUCTIONS = `This is ${possessive} personal finance app. Its data lives in a Google Sheet, and these tools read and write it through the app's own checks.
- For figures (net worth, what is due, spending by month, how cards, loans or investments stand), call get_summary. It answers with the numbers the app's pages show; don't add rows up yourself.
- Call list_entities first for the names of the record types, then again with one entity for the fields to add or change it with.
- Amounts are plain numbers in rupees (an account in dollars says so). Dates are ISO, "2026-11-13".
- Records point at each other by id (a payment's subscriptionId). Look the id up with list_records. Never invent one.
- Before adding or changing a record, say what you are about to write and get ${possessive} go-ahead, unless they have just asked for exactly that.
- Nothing can be deleted from here. If a mistake needs a row removed, tell them to remove it in the app.
- Write one record at a time: wait for each add_record or update_record to answer before sending the next. The Sheet can't take two writes to the same tab at once.
- If a write is refused, read the reason and fix the data. Don't retry the same call.`;

function asResult({ ok, text }: ToolOutcome) {
  return { content: [{ type: "text" as const, text }], isError: !ok };
}

/** What answers get_summary. Imported when first asked for, so a request that only lists or writes rows never loads the pages' code. */
export type Summarize = (args: SummaryArgs) => Promise<ToolOutcome>;
const summarize: Summarize = async (args) => (await import("./loadSummary")).loadSummary(args);

const summaryTopics = SUMMARY_TOPICS.map((topic) => `${topic}: ${TOPIC_ABOUT[topic]}`).join("; ");

/** A server with the five tools. Built per request: the endpoint holds no session between calls. */
export function createMcpServer(entities: McpEntity[] = MCP_ENTITIES, summary: Summarize = summarize): McpServer {
  const server = new McpServer({ name: `${appConfig.appName}-mcp`, version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const keys = entities.map((entity) => entity.key) as [string, ...string[]];
  const entityKey = z.enum(keys).describe("The record type, from list_entities");

  server.registerTool(
    "list_entities",
    {
      title: "List record types",
      description: "Every kind of record the app holds and what each is for. Give an entity to get that record type's fields (addFields, updateFields) as JSON Schema. Call this first.",
      inputSchema: { entity: entityKey.optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ entity }) => asResult(listEntities(entities, entity)),
  );

  server.registerTool(
    "list_records",
    {
      title: "List records",
      description: `Read rows of one record type. Returns the newest "limit" rows that match (default 50, at most ${MAX_LIMIT}), oldest of those first, with how many matched in all. Use it to find an id, or to check what is there before adding.`,
      inputSchema: {
        entity: entityKey,
        where: z.record(z.string(), z.unknown()).optional().describe('Only rows whose fields equal these, e.g. {"subscriptionId":"…"}'),
        limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => asResult(await listRecords(entities, args)),
  );

  server.registerTool(
    "get_summary",
    {
      title: "Get a summary",
      description: `The figures the app's pages work out, in rupees, with fractions as 0.25 for 25%. Use it for any total or computed figure instead of adding rows up. Topics: ${summaryTopics}.`,
      inputSchema: {
        topic: z.enum(SUMMARY_TOPICS),
        from: z.string().optional().describe('For months: the first month, "2026-01". Default: eleven months before `to`.'),
        to: z.string().optional().describe('For months: the last month, "2026-12". Default: this month.'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => asResult(await summary(args)),
  );

  server.registerTool(
    "add_record",
    {
      title: "Add a record",
      description: "Add one row. `data` holds the fields from list_entities' addFields; the app checks them exactly as its own forms do and refuses a row that doesn't fit.",
      inputSchema: { entity: entityKey, data: z.record(z.string(), z.unknown()).describe("The new row's fields, without an id") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => asResult(await addRecord(entities, args)),
  );

  server.registerTool(
    "update_record",
    {
      title: "Change a record",
      description: "Change fields of one existing row. `data` holds only the fields to change (updateFields in list_entities); the rest stay as they are. An optional field is cleared by setting it to an empty string.",
      inputSchema: {
        entity: entityKey,
        id: z.string().min(1).describe("The row's id, from list_records"),
        data: z.record(z.string(), z.unknown()).describe("The fields to change"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async (args) => asResult(await updateRecord(entities, args)),
  );

  return server;
}

/** Answers one MCP request (Streamable HTTP, stateless, plain JSON replies). */
export async function handleMcpRequest(request: Request, entities: McpEntity[] = MCP_ENTITIES, summary: Summarize = summarize): Promise<Response> {
  const server = createMcpServer(entities, summary);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
