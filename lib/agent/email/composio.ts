import { Composio } from "@composio/core";
import { MultiServerMCPClient } from "@langchain/mcp-adapters";
import type { DynamicStructuredTool } from "@langchain/core/tools";

import { composioMode, emailConfig } from "./config";
import { normalizeInboundMessages, normalizeSentResult } from "./normalize";
import type {
  EmailTransport,
  InboundEmail,
  OutboundEmail,
  SentEmail,
} from "./types";

function normalizeToolName(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function findTool(
  tools: DynamicStructuredTool[],
  slug: string
): DynamicStructuredTool {
  const target = normalizeToolName(slug);
  const tool =
    tools.find((item) => normalizeToolName(item.name) === target) ??
    tools.find((item) => normalizeToolName(item.name).endsWith(target)) ??
    tools.find((item) => normalizeToolName(item.name).includes(target));

  if (!tool) {
    throw new Error(
      `Outil MCP ${slug} absent. Disponibles : ${tools
        .map((item) => item.name)
        .slice(0, 12)
        .join(", ")}`
    );
  }
  return tool;
}

function toolError(result: unknown): string | null {
  if (!result || typeof result !== "object") return null;
  const record = result as Record<string, unknown>;
  if (record.successful === false) {
    return typeof record.error === "string" ? record.error : "tool_failed";
  }
  if (typeof record.error === "string" && record.error) return record.error;
  return null;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function unwrapMetaResponse(result: unknown): unknown {
  const root = parseJson(result);
  if (!root || typeof root !== "object") {
    throw new Error("composio_meta_invalid");
  }
  const record = root as Record<string, unknown>;
  if (record.successful === false) {
    throw new Error(
      typeof record.error === "string" ? record.error : "composio_meta_failed"
    );
  }

  const data = record.data;
  if (!data || typeof data !== "object") {
    throw new Error("composio_meta_empty");
  }
  const results = (data as Record<string, unknown>).results;
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error("composio_meta_empty");
  }

  const first = results[0];
  if (!first || typeof first !== "object") {
    throw new Error("composio_meta_empty");
  }
  const response = parseJson((first as Record<string, unknown>).response);
  if (!response || typeof response !== "object") {
    throw new Error("composio_meta_empty");
  }
  return response;
}

async function createConsumerTransport(): Promise<EmailTransport> {
  const config = emailConfig();
  if (!config.consumerKey) throw new Error("composio_consumer_key_missing");

  const headers: Record<string, string> = {
    "x-consumer-api-key": config.consumerKey,
  };
  if (process.env.COMPOSIO_PROJECT_API_KEY) {
    headers["x-api-key"] = process.env.COMPOSIO_PROJECT_API_KEY;
  }

  const client = new MultiServerMCPClient({
    composio: {
      transport: "http",
      url: config.mcpUrl,
      headers,
    },
  });

  const tools = await client.getTools();
  const meta = findTool(tools, "COMPOSIO_MULTI_EXECUTE_TOOL");

  async function execute(
    toolSlug: string,
    args: Record<string, unknown>,
    step: string
  ): Promise<unknown> {
    const raw = await meta.invoke({
      tools: [{ tool_slug: toolSlug, arguments: args }],
      sync_response_to_workbench: false,
      thought: `CasaMove email sync: ${step}`,
      current_step: step,
      current_step_metric: "0/1",
    });
    const response = unwrapMetaResponse(raw);
    const error = toolError(response);
    if (error) throw new Error(`${toolSlug}: ${error}`);
    return response;
  }

  return {
    async listUnread(limit: number): Promise<InboundEmail[]> {
      const response = await execute(
        "GMAIL_FETCH_EMAILS",
        {
          query: `is:unread -from:me newer_than:${config.maxAgeDays}d`,
          max_results: limit,
          verbose: true,
          include_payload: true,
          include_spam_trash: false,
          user_id: "me",
        },
        "FETCH_EMAILS"
      );
      return normalizeInboundMessages(response);
    },

    async markRead(messageId: string): Promise<void> {
      await execute(
        "GMAIL_ADD_LABEL_TO_EMAIL",
        {
          message_id: messageId,
          remove_label_ids: ["UNREAD"],
          user_id: "me",
        },
        "MARK_EMAIL_READ"
      );
    },

    async reply(input: OutboundEmail): Promise<SentEmail> {
      const response = input.threadId
        ? await execute(
            "GMAIL_REPLY_TO_THREAD",
            {
              thread_id: input.threadId,
              recipient_email: input.to,
              message_body: input.body,
              is_html: false,
              include_signature: false,
              user_id: "me",
            },
            "SEND_REPLY"
          )
        : await execute(
            "GMAIL_SEND_EMAIL",
            {
              recipient_email: input.to,
              subject: input.subject ?? "CasaMove",
              body: input.body,
              is_html: false,
              user_id: "me",
            },
            "SEND_EMAIL"
          );
      return normalizeSentResult(response);
    },

    async close() {
      await client.close();
    },
  };
}

async function createProjectTransport(): Promise<EmailTransport> {
  const config = emailConfig();
  if (!config.projectKey || !config.userId) {
    throw new Error("composio_not_configured");
  }

  const composio = new Composio({ apiKey: config.projectKey });
  const session = await composio.sessions.create(config.userId, {
    toolkits: ["gmail"],
    mcp: true,
  });

  const client = new MultiServerMCPClient({
    gmail: {
      transport: "http",
      url: session.mcp.url,
      headers: {
        ...(session.mcp.headers ?? {}),
        "x-api-key": config.projectKey,
      },
    },
  });

  const tools = await client.getTools();
  const fetchTool = findTool(tools, "GMAIL_FETCH_EMAILS");
  const markReadTool = findTool(tools, "GMAIL_ADD_LABEL_TO_EMAIL");
  const replyTool = findTool(tools, "GMAIL_REPLY_TO_THREAD");
  const sendTool = findTool(tools, "GMAIL_SEND_EMAIL");

  return {
    async listUnread(limit: number): Promise<InboundEmail[]> {
      const result = await fetchTool.invoke({
        query: `is:unread -from:me newer_than:${config.maxAgeDays}d`,
        max_results: limit,
        verbose: true,
        include_payload: true,
        include_spam_trash: false,
        user_id: "me",
      });
      const error = toolError(result);
      if (error) throw new Error(`gmail_fetch: ${error}`);
      return normalizeInboundMessages(result);
    },

    async markRead(messageId: string): Promise<void> {
      const result = await markReadTool.invoke({
        message_id: messageId,
        remove_label_ids: ["UNREAD"],
        user_id: "me",
      });
      const error = toolError(result);
      if (error) throw new Error(`gmail_mark_read: ${error}`);
    },

    async reply(input: OutboundEmail): Promise<SentEmail> {
      const result = input.threadId
        ? await replyTool.invoke({
            thread_id: input.threadId,
            recipient_email: input.to,
            message_body: input.body,
            is_html: false,
            include_signature: false,
            user_id: "me",
          })
        : await sendTool.invoke({
            recipient_email: input.to,
            subject: input.subject ?? "CasaMove",
            body: input.body,
            is_html: false,
            user_id: "me",
          });

      const error = toolError(result);
      if (error) throw new Error(`gmail_send: ${error}`);
      return normalizeSentResult(result);
    },

    async close() {
      await client.close();
    },
  };
}

export async function createComposioTransport(): Promise<EmailTransport> {
  const mode = composioMode();
  if (mode === "consumer") return createConsumerTransport();
  if (mode === "project") return createProjectTransport();
  throw new Error("composio_not_configured");
}
