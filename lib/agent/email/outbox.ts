import { createHash } from "node:crypto";

import { ensureDb, pool } from "@/lib/db";
import type { Ticket } from "@/lib/agent/types";
import type { EmailTransport, SentEmail } from "./types";

type OutboxRow = {
  id: number;
  ticket_number: string;
  gmail_thread_id: string | null;
  recipient_email: string;
  subject: string;
  body: string;
  status: string;
  attempts: number;
};

export type EmailStatus = {
  queued: number;
  sent: number;
  failed: number;
  configured: boolean;
  errors: string[];
};

const MAX_ATTEMPTS = 3;

function dedupeKey(ticketNumber: string, threadId: string, body: string) {
  return createHash("sha256")
    .update(`${ticketNumber}:${threadId}:${body}`)
    .digest("hex");
}

export async function enqueueEmail(input: {
  ticketNumber: string;
  threadId: string | null;
  recipient: string;
  body: string;
  subject?: string;
}): Promise<boolean> {
  await ensureDb();
  const body = input.body.trim();
  if (!body || !input.recipient.includes("@")) return false;

  const { rowCount } = await pool.query(
    `INSERT INTO email_outbox
       (ticket_number, gmail_thread_id, recipient_email, subject, body, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [
      input.ticketNumber,
      input.threadId,
      input.recipient.trim().toLowerCase(),
      input.subject?.trim() ?? "",
      body,
      dedupeKey(input.ticketNumber, input.threadId ?? "", body),
    ]
  );
  return (rowCount ?? 0) > 0;
}

export async function enqueueTicketReply(
  ticket: Ticket,
  body: string,
  subject?: string
): Promise<boolean> {
  if (ticket.channel !== "email" || !ticket.requesterEmail) return false;
  return enqueueEmail({
    ticketNumber: ticket.number,
    threadId: ticket.externalThreadId ?? null,
    recipient: ticket.requesterEmail,
    body,
    subject,
  });
}

async function pendingEmails(limit: number): Promise<OutboxRow[]> {
  await ensureDb();
  const { rows } = await pool.query<OutboxRow>(
    `SELECT id, ticket_number, gmail_thread_id, recipient_email, subject, body,
            status, attempts
     FROM email_outbox
     WHERE status IN ('pending', 'failed') AND attempts < $1
     ORDER BY created_at ASC
     LIMIT $2`,
    [MAX_ATTEMPTS, limit]
  );
  return rows;
}

async function markSent(id: number, sent: SentEmail) {
  await pool.query(
    `UPDATE email_outbox
     SET status = 'sent', sent_at = now(), attempts = attempts + 1,
         external_message_id = $2, last_error = NULL
     WHERE id = $1`,
    [id, sent.messageId]
  );
}

async function markFailed(id: number, error: string) {
  await pool.query(
    `UPDATE email_outbox
     SET status = CASE WHEN attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END,
         attempts = attempts + 1,
         last_error = $2
     WHERE id = $1`,
    [id, error.slice(0, 500), MAX_ATTEMPTS]
  );
}

export async function sendPendingEmails(
  transport: EmailTransport,
  limit = 10
): Promise<EmailStatus> {
  const rows = await pendingEmails(limit);
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of rows) {
    try {
      const result = await transport.reply({
        threadId: row.gmail_thread_id,
        to: row.recipient_email,
        subject: row.subject || `CasaMove · dossier ${row.ticket_number}`,
        body: row.body,
      });
      await markSent(row.id, result);
      sent += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : "send_failed";
      errors.push(`${row.ticket_number}: ${message}`);
      await markFailed(row.id, message);
    }
  }

  return {
    queued: rows.length - sent,
    sent,
    failed,
    configured: true,
    errors,
  };
}

export async function emailQueueStatus(): Promise<{
  pending: number;
  failed: number;
  sent24h: number;
}> {
  await ensureDb();
  const { rows } = await pool.query<{
    pending: string;
    failed: string;
    sent24h: string;
  }>(
    `SELECT
       count(*) FILTER (WHERE status = 'pending') AS pending,
       count(*) FILTER (WHERE status = 'failed') AS failed,
       count(*) FILTER (WHERE status = 'sent' AND sent_at > now() - interval '24 hours') AS "sent24h"
     FROM email_outbox`
  );
  const row = rows[0];
  return {
    pending: Number(row?.pending ?? 0),
    failed: Number(row?.failed ?? 0),
    sent24h: Number(row?.sent24h ?? 0),
  };
}
