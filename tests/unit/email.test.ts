import { describe, expect, it } from "vitest";
import {
  detectEmailLocale,
  ignoreReason,
  normalizeInboundMessages,
  normalizeSentResult,
  stripQuotedReply,
} from "@/lib/agent/email/normalize";
import type { InboundEmail } from "@/lib/agent/email/types";

function email(patch: Partial<InboundEmail> = {}): InboundEmail {
  return {
    id: "msg-1",
    threadId: "thread-1",
    from: "usager@example.com",
    fromName: "Usager",
    to: "linka.reclamation@gmail.com",
    subject: "Réclamation",
    body: "Le tram était en retard hier soir.",
    receivedAt: new Date().toISOString(),
    labels: ["INBOX", "UNREAD"],
    autoSubmitted: null,
    autoReply: null,
    precedence: null,
    listId: null,
    messageId: "<msg-1@example.com>",
    attachments: [],
    ...patch,
  };
}

describe("email Gmail", () => {
  it("normalise une réponse Composio sérialisée", () => {
    const result = {
      successful: true,
      data: JSON.stringify({
        messages: [
          {
            messageId: "19bf77729bcb3a44",
            threadId: "19bf77729bcb3a45",
            sender: "Amina <Amina@Example.com>",
            subject: "Retard ligne T1",
            messageText: "Bonjour,\nle tram était en retard hier.",
            labelIds: ["INBOX", "UNREAD"],
            internalDate: "1790000000000",
          },
        ],
      }),
    };

    const [parsed] = normalizeInboundMessages(result);
    expect(parsed).toMatchObject({
      id: "19bf77729bcb3a44",
      threadId: "19bf77729bcb3a45",
      from: "amina@example.com",
      fromName: "Amina",
      subject: "Retard ligne T1",
    });
    expect(parsed.body).toContain("retard hier");
    expect(parsed.receivedAt).toBe(new Date(1790000000000).toISOString());
  });

  it("extrait le texte d’un payload HTML", () => {
    const html = Buffer.from(
      "<p>Bonjour,</p><p>Le bus <b>L006</b> est passé sans s’arrêter.</p>",
      "utf8"
    )
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");

    const [parsed] = normalizeInboundMessages({
      data: {
        messages: [
          {
            messageId: "m1",
            threadId: "t1",
            sender: "usager@example.com",
            subject: "Bus",
            labelIds: ["INBOX"],
            payload: {
              mimeType: "text/html",
              body: { data: html },
            },
          },
        ],
      },
    });

    expect(parsed.body).toContain("L006");
    expect(parsed.body).not.toContain("<p>");
  });

  it("coupe la citation Gmail", () => {
    const body = [
      "Bonjour, je signale un retard.",
      "",
      "Le 2 déc. 2026, CasaMove a écrit :",
      "> Votre dossier est en cours.",
    ].join("\n");
    expect(stripQuotedReply(body)).toBe("Bonjour, je signale un retard.");
  });

  it("détecte la langue", () => {
    expect(detectEmailLocale("أريد تقديم شكاية")).toBe("ar");
    expect(detectEmailLocale("Hello, my bus was late yesterday")).toBe("en");
    expect(detectEmailLocale("Bonjour, le tram est en retard")).toBe("fr");
    expect(
      detectEmailLocale(
        "l'un de vos agents du tram m'a insulté car j'ai perdu ma carte tram, l'incident c'est fait aujourd'hui à 10 du matin dans le station Abdelmoumen."
      )
    ).toBe("fr");
  });

  it("ignore les messages automatiques et les expéditeurs système", () => {
    expect(
      ignoreReason(email({ from: "no-reply@example.com" }), "x@y.com")
    ).toBe("no_reply");
    expect(
      ignoreReason(
        email({ from: "googlecommunityteam-noreply@google.com" }),
        "x@y.com"
      )
    ).toBe("no_reply");
    expect(
      ignoreReason(
        email({ listUnsubscribe: "<mailto:unsubscribe@example.com>" }),
        "x@y.com"
      )
    ).toBe("unsubscribe");
    expect(
      ignoreReason(email({ autoSubmitted: "auto-replied" }), "x@y.com")
    ).toBe("auto_submitted");
    expect(ignoreReason(email({ precedence: "bulk" }), "x@y.com")).toBe("bulk");
    expect(
      ignoreReason(
        email({ from: "linka.reclamation@gmail.com" }),
        "linka.reclamation@gmail.com"
      )
    ).toBe("self");
    expect(ignoreReason(email(), "x@y.com")).toBeNull();
  });

  it("normalise le résultat d’envoi", () => {
    expect(
      normalizeSentResult({
        successful: true,
        data: { id: "m2", threadId: "t2" },
      })
    ).toEqual({ messageId: "m2", threadId: "t2" });
    expect(normalizeSentResult({ data: "{}" })).toEqual({
      messageId: null,
      threadId: null,
    });
  });
});
