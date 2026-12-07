import { describe, expect, it } from "vitest";
import { runEmailSync } from "@/lib/agent/email/sync";
import {
  enqueueTicketReply,
  sendPendingEmails,
} from "@/lib/agent/email/outbox";
import type {
  EmailTransport,
  InboundEmail,
  OutboundEmail,
  SentEmail,
} from "@/lib/agent/email/types";
import {
  findTicketByExternalThread,
  listTicketMessages,
} from "@/lib/agent/tickets";

class FakeTransport implements EmailTransport {
  read: string[] = [];
  sent: OutboundEmail[] = [];

  constructor(private messages: InboundEmail[]) {}

  async listUnread(limit: number): Promise<InboundEmail[]> {
    return this.messages.slice(0, limit);
  }

  async markRead(messageId: string): Promise<void> {
    this.read.push(messageId);
  }

  async reply(input: OutboundEmail): Promise<SentEmail> {
    this.sent.push(input);
    return {
      messageId: `sent-${this.sent.length}`,
      threadId: input.threadId,
    };
  }
}

function message(patch: Partial<InboundEmail> = {}): InboundEmail {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id: `gmail-msg-${suffix}`,
    threadId: `gmail-thread-${suffix}`,
    from: `usager-${suffix}@example.com`,
    fromName: "Usager test",
    to: "linka.reclamation@gmail.com",
    subject: "Agression ligne T1",
    body: "Je veux signaler une agression sur la ligne T1 hier soir à Casa Port. Le conducteur a fermé les portes sur un usager.",
    receivedAt: new Date().toISOString(),
    labels: ["INBOX", "UNREAD"],
    autoSubmitted: null,
    autoReply: null,
    precedence: null,
    listId: null,
    messageId: `<${suffix}@example.com>`,
    attachments: [],
    ...patch,
  };
}

describe("synchronisation email", () => {
  it("importe un email en dossier et envoie l’accusé de réception", async () => {
    const incoming = message();
    const transport = new FakeTransport([incoming]);

    const result = await runEmailSync({ transport });

    expect(result.configured).toBe(true);
    expect(result.imported).toBe(1);
    expect(result.tickets).toBe(1);
    expect(result.errors).toEqual([]);

    const ticket = await findTicketByExternalThread("email", incoming.threadId);
    expect(ticket).toBeDefined();
    expect(ticket?.channel).toBe("email");
    expect(ticket?.requesterEmail).toBe(incoming.from);
    expect(ticket?.externalThreadId).toBe(incoming.threadId);
    expect(ticket?.status).toBe("pending");
    expect(ticket?.number).toMatch(/^CM-\d{4}-\d{6}$/);

    expect(transport.read).toContain(incoming.id);
    expect(transport.sent.some((item) => item.to === incoming.from)).toBe(true);
    expect(
      transport.sent.some((item) => item.body.includes(ticket!.number))
    ).toBe(true);
    expect(result.details?.ticketNumbers).toContain(ticket?.number);
  });

  it("ajoute un suivi au même dossier sans créer de doublon", async () => {
    const first = message();
    const transport = new FakeTransport([first]);
    await runEmailSync({ transport });

    const ticket = await findTicketByExternalThread("email", first.threadId);
    expect(ticket).toBeDefined();

    const followUp = message({
      threadId: first.threadId,
      from: first.from,
      id: `gmail-msg-follow-${Date.now()}`,
      body: "Bonjour, avez-vous des nouvelles de mon dossier ?",
      subject: "Re: Agression ligne T1",
    });
    const followTransport = new FakeTransport([followUp]);
    const result = await runEmailSync({ transport: followTransport });

    expect(result.imported).toBe(1);
    expect(result.tickets).toBe(0);

    const messages = await listTicketMessages(ticket!.number);
    expect(messages.some((item) => item.body.includes("des nouvelles"))).toBe(
      true
    );
    expect(followTransport.read).toContain(followUp.id);
  });

  it("ignore un expéditeur no-reply", async () => {
    const incoming = message({
      from: "no-reply@example.com",
      id: `gmail-msg-noreply-${Date.now()}`,
      threadId: `gmail-thread-noreply-${Date.now()}`,
    });
    const transport = new FakeTransport([incoming]);

    const result = await runEmailSync({ transport });

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.details?.ignored[0]?.reason).toBe("no_reply");
    expect(transport.read).toContain(incoming.id);
  });

  it("n’ouvre pas de dossier pour un email marketing", async () => {
    const incoming = message({
      from: "news@example.com",
      subject: "Finalisez la configuration de votre établissement",
      body: "Bonjour, complétez votre fiche d’établissement Google pour attirer des clients. Ajoutez vos horaires, photos et adresse.",
      id: `gmail-msg-marketing-${Date.now()}`,
      threadId: `gmail-thread-marketing-${Date.now()}`,
    });
    const transport = new FakeTransport([incoming]);

    const result = await runEmailSync({ transport });

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.details?.ignored[0]?.reason).toBe("not_complaint");
    expect(transport.sent).toHaveLength(0);
    expect(
      await findTicketByExternalThread("email", incoming.threadId)
    ).toBeUndefined();
  });

  it("met une réponse en file et l’envoie sans doublon", async () => {
    const incoming = message();
    const transport = new FakeTransport([incoming]);
    await runEmailSync({ transport });

    const ticket = await findTicketByExternalThread("email", incoming.threadId);
    expect(ticket).toBeDefined();

    expect(
      await enqueueTicketReply(ticket!, "Réponse de test au dossier.")
    ).toBe(true);
    expect(
      await enqueueTicketReply(ticket!, "Réponse de test au dossier.")
    ).toBe(false);

    const outbound = new FakeTransport([]);
    const result = await sendPendingEmails(outbound);
    expect(result.sent).toBeGreaterThanOrEqual(1);
    expect(
      outbound.sent.some((item) => item.body === "Réponse de test au dossier.")
    ).toBe(true);
    expect(outbound.sent.every((item) => item.to === incoming.from)).toBe(true);
  });
});
