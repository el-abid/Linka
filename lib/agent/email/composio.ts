import { Composio } from "@composio/core";
import { MultiServerMCPClient } from "@langchain/mcp-adapters";
import type { DynamicStructuredTool } from "@langchain/core/tools";

import { emailConfig } from "./config";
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

export async function createComposioTransport(): Promise<EmailTransport> {
  const config = emailConfig();
  if (!config.apiKey || !config.userId) {
    throw new Error("composio_not_configured");
  }

  const composio = new Composio({ apiKey: config.apiKey });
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
        "x-api-key": config.apiKey,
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
