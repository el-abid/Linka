export const MAX_MESSAGE_LENGTH = 2_000;
export const MAX_SESSION_LENGTH = 128;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_NAME_LENGTH = 120;
export const MAX_PHONE_LENGTH = 30;
export const MAX_COMMENT_LENGTH = 2_000;
export const MAX_DRAFT_LENGTH = 5_000;

const SESSION_ID = /^[A-Za-z0-9_-]{8,128}$/;
const TICKET_NUMBER = /^CM-\d{4}-\d{6}$/;

export function isValidSessionId(value: string): boolean {
  return SESSION_ID.test(value);
}

export function isValidTicketNumber(value: string): boolean {
  return TICKET_NUMBER.test(value);
}

export function normalizeSessionId(
  value: unknown,
  fallback = "anonymous"
): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return isValidSessionId(trimmed) ? trimmed : fallback;
}
