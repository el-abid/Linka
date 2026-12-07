import type { Locale } from "@/content/dictionary";
import type { InboundEmail } from "./types";

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : null;
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return "";
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const result = text(value).trim();
    if (result) return result;
  }
  return "";
}

function unwrapToolData(result: unknown): unknown {
  const root = record(result);
  if (!root) return result;
  if ("data" in root && root.data !== undefined) {
    if (typeof root.data === "string") {
      try {
        return JSON.parse(root.data);
      } catch {
        return root.data;
      }
    }
    return root.data;
  }
  return result;
}

function headerMap(payload: unknown): Record<string, string> {
  const root = record(payload);
  const headers = root?.headers;
  if (!Array.isArray(headers)) return {};
  const map: Record<string, string> = {};
  for (const item of headers) {
    const header = record(item);
    const name = firstText(header?.name).toLowerCase();
    const value = firstText(header?.value);
    if (name && value) map[name] = value;
  }
  return map;
}

function decodeBase64Url(value: string): string {
  try {
    return Buffer.from(
      value.replace(/-/g, "+").replace(/_/g, "/"),
      "base64"
    ).toString("utf8");
  } catch {
    return "";
  }
}

function stripHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function payloadText(payload: unknown): string {
  const root = record(payload);
  if (!root) return "";

  const mimeType = firstText(root.mimeType, root.mime_type).toLowerCase();
  const body = record(root.body);
  const data = firstText(body?.data);
  if (data) {
    const decoded = decodeBase64Url(data);
    if (decoded) {
      return mimeType.includes("html") ? stripHtml(decoded) : decoded.trim();
    }
  }

  const parts = root.parts;
  if (!Array.isArray(parts)) return "";

  let html = "";
  for (const part of parts) {
    const candidate = record(part);
    const type = firstText(
      candidate?.mimeType,
      candidate?.mime_type
    ).toLowerCase();
    const decoded = payloadText(part);
    if (!decoded) continue;
    if (type.includes("plain")) return decoded;
    if (type.includes("html") && !html) html = decoded;
  }
  return html;
}

function attachmentNames(payload: unknown): string[] {
  const root = record(payload);
  if (!root) return [];
  const names: string[] = [];
  const filename = firstText(root.filename);
  if (filename) names.push(filename);
  const parts = root.parts;
  if (Array.isArray(parts)) {
    for (const part of parts) names.push(...attachmentNames(part));
  }
  return names;
}

function parseAddress(value: unknown): { email: string; name: string } {
  const raw = firstText(value);
  if (!raw) return { email: "", name: "" };
  const match = /<([^>]+)>/.exec(raw);
  const email = (match?.[1] ?? raw).trim().toLowerCase();
  const name = match
    ? raw.slice(0, match.index).trim().replace(/^"|"$/g, "")
    : "";
  return { email, name };
}

function normalizeDate(value: unknown): string {
  if (typeof value === "number" || /^\d{10,}$/.test(text(value))) {
    const timestamp = Number(value);
    const date = new Date(
      timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp
    );
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  const raw = firstText(value);
  if (raw) {
    const date = new Date(raw);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return new Date().toISOString();
}

export function stripQuotedReply(value: string): string {
  const lines = value.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];

  for (const line of lines) {
    if (/^\s*(>|&gt;)/.test(line)) break;
    if (
      /^\s*(On .+ wrote:|Le .+ a écrit\s*:|-{2,}\s*Original Message\s*-{2,}|De\s*:.+$)/i.test(
        line
      ) &&
      kept.join("\n").trim().length > 12
    ) {
      break;
    }
    kept.push(line);
  }

  return kept.join("\n").trim();
}

export function detectEmailLocale(value: string): Locale {
  if (/[\u0600-\u06ff]/.test(value)) return "ar";
  const textValue = value.toLowerCase();
  const french =
    textValue.match(
      /\b(bonjour|bonsoir|salut|je|j'ai|vous|nous|notre|votre|le|la|les|un|une|des|est|sont|merci|cordialement|réclamation|reclamation|plainte|tramway|station|ligne|arrêt|arret|chauffeur|conducteur|aujourd'hui|hier|demain|perdu|carte|incident|agression|insulte|procédure|procedure|problème|probleme)\b/g
    )?.length ?? 0;
  const english =
    textValue.match(
      /\b(the|this|that|my|your|please|hello|dear|complaint|refund|driver|stop|yesterday|morning|i|you|we|is|are|was|were|have|has|had|would|could|should|thanks|regards)\b/g
    )?.length ?? 0;
  return english > french + 1 ? "en" : "fr";
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export function ignoreReason(
  email: InboundEmail,
  selfAddress: string
): string | null {
  if (!email.id) return "missing_id";
  if (!email.threadId) return "missing_thread";
  if (!isValidEmail(email.from)) return "invalid_sender";
  if (email.from === selfAddress.toLowerCase()) return "self";
  if (
    /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster)@/i.test(email.from)
  ) {
    return "no_reply";
  }
  if (
    /(^|[._-])(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?)([._-]|@)/i.test(
      email.from
    )
  ) {
    return "no_reply";
  }
  if (email.listUnsubscribe) return "unsubscribe";
  if (email.autoSubmitted && email.autoSubmitted.toLowerCase() !== "no") {
    return "auto_submitted";
  }
  if (email.autoReply) return "auto_reply";
  if (/^(bulk|list|junk)/i.test(email.precedence ?? "")) return "bulk";
  if (email.listId) return "mailing_list";
  if (
    email.labels.some((label) =>
      ["SPAM", "TRASH", "DRAFT", "SENT"].includes(label)
    )
  ) {
    return "system_label";
  }
  if (email.body.trim().length < 5) return "empty_body";
  if (
    /^(out of office|absence|automatic reply|réponse automatique)/i.test(
      email.subject.trim()
    )
  ) {
    return "auto_reply";
  }
  return null;
}

export function normalizeInboundMessages(result: unknown): InboundEmail[] {
  const data = unwrapToolData(result);
  const root = record(data);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(root?.messages)
      ? root.messages
      : [];

  const emails: InboundEmail[] = [];
  for (const item of list) {
    const message = record(item);
    if (!message) continue;

    const payload = message.payload;
    const headers = headerMap(payload);
    const sender = parseAddress(message.sender ?? message.from ?? headers.from);
    const subject = firstText(message.subject, headers.subject);
    const bodyCandidate =
      firstText(
        message.messageText,
        message.body,
        message.text,
        message.snippet
      ) || firstText(payloadText(payload));
    const rawBody = /<[^>]+>/.test(bodyCandidate)
      ? stripHtml(bodyCandidate)
      : bodyCandidate;

    const body = stripQuotedReply(rawBody).slice(0, 6_000);
    const labels = Array.isArray(message.labelIds)
      ? message.labelIds.map((label) => text(label))
      : Array.isArray(message.labels)
        ? message.labels.map((label) => text(label))
        : [];

    emails.push({
      id: firstText(message.messageId, message.id, message.message_id),
      threadId: firstText(message.threadId, message.thread_id),
      from: sender.email,
      fromName: sender.name,
      to: parseAddress(message.recipient ?? message.to ?? headers.to).email,
      subject,
      body,
      receivedAt: normalizeDate(
        message.messageTimestamp ??
          message.internalDate ??
          message.date ??
          headers.date
      ),
      labels,
      autoSubmitted: headers["auto-submitted"] ?? null,
      autoReply: headers["x-autoreply"] ?? headers["x-autorespond"] ?? null,
      precedence: headers.precedence ?? null,
      listId: headers["list-id"] ?? null,
      listUnsubscribe: headers["list-unsubscribe"] ?? null,
      messageId: headers["message-id"] ?? null,
      attachments: attachmentNames(payload),
    });
  }

  return emails.filter((email) => Boolean(email.id && email.threadId));
}

export function normalizeSentResult(result: unknown): {
  messageId: string | null;
  threadId: string | null;
} {
  const data = unwrapToolData(result);
  const root = record(data);
  const nested = record(root?.data);
  return {
    messageId:
      firstText(
        root?.messageId,
        root?.message_id,
        root?.id,
        nested?.messageId,
        nested?.id
      ) || null,
    threadId:
      firstText(root?.threadId, root?.thread_id, nested?.threadId) || null,
  };
}
