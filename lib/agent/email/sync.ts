import { ensureDb, pool } from "@/lib/db";
import { createComposioTransport } from "./composio";
import { emailConfigured } from "./config";
import { runInboundSync } from "./inbound";
import { sendPendingEmails } from "./outbox";
import type { EmailSyncResult, EmailTransport } from "./types";

const LOCK_KEY = "casamove_email_sync";

function emptyResult(configured: boolean): EmailSyncResult {
  return {
    configured,
    imported: 0,
    skipped: 0,
    tickets: 0,
    sent: 0,
    failed: 0,
    errors: [],
    details: { ticketNumbers: [], ignored: [] },
  };
}

export async function runEmailSync(
  options: {
    transport?: EmailTransport;
  } = {}
): Promise<EmailSyncResult> {
  const configured = emailConfigured();
  if (!options.transport && !configured) {
    return {
      ...emptyResult(false),
      errors: [
        "Composio non configuré : ajoutez COMPOSIO_CONSUMER_KEY (ck_) ou COMPOSIO_API_KEY (ak_) + COMPOSIO_USER_ID.",
      ],
    };
  }

  await ensureDb();
  const client = await pool.connect();
  let locked = false;
  let transport = options.transport;
  const ownsTransport = !transport;

  try {
    const lock = await client.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext($1)) AS locked`,
      [LOCK_KEY]
    );
    locked = Boolean(lock.rows[0]?.locked);
    if (!locked) {
      return { ...emptyResult(configured), locked: true };
    }

    if (!transport) transport = await createComposioTransport();

    const inbound = await runInboundSync(transport);
    const outbound = await sendPendingEmails(transport);

    return {
      configured: true,
      imported: inbound.imported,
      skipped: inbound.skipped,
      tickets: inbound.tickets,
      sent: outbound.sent,
      failed: inbound.errors.length + outbound.failed,
      errors: [...inbound.errors, ...outbound.errors],
      details: {
        ticketNumbers: inbound.ticketNumbers,
        ignored: inbound.ignored,
      },
    };
  } catch (error) {
    return {
      ...emptyResult(configured),
      errors: [error instanceof Error ? error.message : "email_sync_failed"],
    };
  } finally {
    if (locked) {
      await client
        .query(`SELECT pg_advisory_unlock(hashtext($1))`, [LOCK_KEY])
        .catch(() => {});
    }
    client.release();
    if (ownsTransport && transport?.close) {
      await transport.close().catch(() => {});
    }
  }
}
