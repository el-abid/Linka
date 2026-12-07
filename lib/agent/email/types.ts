export type InboundEmail = {
  id: string;
  threadId: string;
  from: string;
  fromName: string;
  to: string;
  subject: string;
  body: string;
  receivedAt: string;
  labels: string[];
  autoSubmitted: string | null;
  autoReply: string | null;
  precedence: string | null;
  listId: string | null;
  listUnsubscribe?: string | null;
  messageId: string | null;
  attachments: string[];
};

export type OutboundEmail = {
  threadId: string | null;
  to: string;
  subject?: string;
  body: string;
};

export type SentEmail = {
  messageId: string | null;
  threadId: string | null;
};

export type EmailTransport = {
  listUnread(limit: number): Promise<InboundEmail[]>;
  markRead(messageId: string): Promise<void>;
  reply(input: OutboundEmail): Promise<SentEmail>;
  close?(): Promise<void>;
};

export type EmailSyncResult = {
  configured: boolean;
  locked?: boolean;
  imported: number;
  skipped: number;
  tickets: number;
  sent: number;
  failed: number;
  errors: string[];
  details?: {
    ticketNumbers: string[];
    ignored: { id: string; reason: string }[];
  };
};
