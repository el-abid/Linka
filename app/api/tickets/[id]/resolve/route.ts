import {
  addTicketMessage,
  getTicket,
  listTicketMessages,
  recordTicketEvent,
  resolveTicket,
} from "@/lib/agent/tickets";
import { getCurrentUser, isAdmin } from "@/lib/auth/session";
import { deliverTicketEmail } from "@/lib/agent/email/deliver";

function closureText(number: string, locale: string): string {
  if (locale === "ar") {
    return `تم إغلاق ملفك ${number}. شكراً لثقتك في كازاموف.`;
  }
  if (locale === "en") {
    return `Your case ${number} is now closed. Thank you for choosing CasaMove.`;
  }
  return `Votre dossier ${number} est clôturé. Merci de votre confiance.`;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const user = await getCurrentUser();

  if (!user || !isAdmin(user)) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }

  const ticket = await getTicket(id);
  if (!ticket) {
    return Response.json({ error: "ticket_not_found" }, { status: 404 });
  }

  if (ticket.status === "resolved") {
    return Response.json(
      { error: "ticket_already_resolved", ticket },
      { status: 409 }
    );
  }

  if (ticket.status !== "in_progress") {
    return Response.json(
      { error: "ticket_not_in_progress", ticket },
      { status: 409 }
    );
  }

  await resolveTicket(id);

  await addTicketMessage({
    ticketNumber: id,
    role: "system",
    body: "Dossier clôturé avec l'accord de l'usager.",
    authorEmail: user.email,
  });

  await recordTicketEvent({
    ticketNumber: id,
    event: "resolved",
    actorId: user.id,
    actorEmail: user.email,
    detail: "Clôture confirmée avec l'usager",
  });

  const closed = await getTicket(id);
  const email = closed
    ? await deliverTicketEmail(
        closed,
        closureText(closed.number, closed.locale)
      ).catch(() => null)
    : null;

  return Response.json({
    ticket: closed,
    messages: await listTicketMessages(id),
    email,
  });
}
