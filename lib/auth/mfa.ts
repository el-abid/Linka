import { createHash, randomBytes } from "node:crypto";

import { ensureDb, pool } from "@/lib/db";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUri,
  verifyRecoveryCode,
  verifyTotp,
} from "./totp";

export type MfaStatus = {
  enabled: boolean;
  hasSecret: boolean;
  recoveryCodes: number;
};

export type MfaChallenge = {
  token: string;
  expiresAt: string;
};

type MfaUserRow = {
  id: number;
  email: string;
  role: string;
  mfa_secret: string | null;
  mfa_enabled: boolean;
  mfa_recovery_codes: string[] | null;
};

const CHALLENGE_MINUTES = 5;
const MAX_ATTEMPTS = 5;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function getUser(userId: number): Promise<MfaUserRow | null> {
  await ensureDb();
  const { rows } = await pool.query<MfaUserRow>(
    `SELECT id, email, role, mfa_secret, mfa_enabled, mfa_recovery_codes
     FROM users WHERE id = $1`,
    [userId]
  );
  return rows[0] ?? null;
}

export async function getMfaStatus(userId: number): Promise<MfaStatus> {
  const user = await getUser(userId);
  return {
    enabled: Boolean(user?.mfa_enabled),
    hasSecret: Boolean(user?.mfa_secret),
    recoveryCodes: Array.isArray(user?.mfa_recovery_codes)
      ? user.mfa_recovery_codes.length
      : 0,
  };
}

export async function startMfaSetup(
  userId: number
): Promise<{ secret: string; uri: string } | null> {
  const user = await getUser(userId);
  if (!user || user.role !== "admin" || user.mfa_enabled) return null;

  const secret = generateTotpSecret();
  await pool.query(
    `UPDATE users
     SET mfa_secret = $2,
         mfa_enabled = false,
         mfa_recovery_codes = '[]'::jsonb
     WHERE id = $1`,
    [userId, secret]
  );

  return { secret, uri: otpauthUri(user.email, secret) };
}

export async function enableMfa(
  userId: number,
  code: string
): Promise<string[] | null> {
  const user = await getUser(userId);
  if (!user || user.role !== "admin" || !user.mfa_secret) return null;
  if (!verifyTotp(user.mfa_secret, code)) return null;

  const recoveryCodes = generateRecoveryCodes();
  const hashes = recoveryCodes.map(hashRecoveryCode);

  await pool.query(
    `UPDATE users
     SET mfa_enabled = true,
         mfa_recovery_codes = $2::jsonb
     WHERE id = $1`,
    [userId, JSON.stringify(hashes)]
  );

  return recoveryCodes;
}

export async function disableMfa(
  userId: number,
  code: string
): Promise<boolean> {
  const user = await getUser(userId);
  if (!user || !user.mfa_enabled || !user.mfa_secret) return false;

  const recovery = Array.isArray(user.mfa_recovery_codes)
    ? user.mfa_recovery_codes
    : [];
  const valid =
    verifyTotp(user.mfa_secret, code) || verifyRecoveryCode(code, recovery).ok;

  if (!valid) return false;

  await pool.query(
    `UPDATE users
     SET mfa_enabled = false,
         mfa_secret = NULL,
         mfa_recovery_codes = '[]'::jsonb
     WHERE id = $1`,
    [userId]
  );

  return true;
}

export async function createMfaChallenge(
  userId: number
): Promise<MfaChallenge> {
  await ensureDb();

  await pool.query(`DELETE FROM mfa_challenges WHERE user_id = $1`, [userId]);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + CHALLENGE_MINUTES * 60_000);

  await pool.query(
    `INSERT INTO mfa_challenges (token_hash, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [hashToken(token), userId, expiresAt]
  );

  return { token, expiresAt: expiresAt.toISOString() };
}

export async function verifyMfaChallenge(
  token: string,
  code: string
): Promise<{ ok: boolean; userId?: number }> {
  await ensureDb();

  const { rows } = await pool.query<{
    token_hash: string;
    user_id: number;
    attempts: number;
    expires_at: Date;
  }>(
    `SELECT token_hash, user_id, attempts, expires_at
     FROM mfa_challenges
     WHERE token_hash = $1`,
    [hashToken(token)]
  );

  const challenge = rows[0];
  if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now()) {
    return { ok: false };
  }

  if (challenge.attempts >= MAX_ATTEMPTS) {
    await pool.query(`DELETE FROM mfa_challenges WHERE token_hash = $1`, [
      challenge.token_hash,
    ]);
    return { ok: false };
  }

  const user = await getUser(challenge.user_id);
  if (!user || !user.mfa_enabled || !user.mfa_secret) return { ok: false };

  const recovery = Array.isArray(user.mfa_recovery_codes)
    ? user.mfa_recovery_codes
    : [];
  const recoveryMatch = verifyRecoveryCode(code, recovery);
  const valid = verifyTotp(user.mfa_secret, code) || recoveryMatch.ok;

  if (!valid) {
    await pool.query(
      `UPDATE mfa_challenges SET attempts = attempts + 1 WHERE token_hash = $1`,
      [challenge.token_hash]
    );
    return { ok: false };
  }

  if (recoveryMatch.ok) {
    const remaining = recovery.filter(
      (_, index) => index !== recoveryMatch.index
    );
    await pool.query(
      `UPDATE users SET mfa_recovery_codes = $2::jsonb WHERE id = $1`,
      [user.id, JSON.stringify(remaining)]
    );
  }

  await pool.query(`DELETE FROM mfa_challenges WHERE token_hash = $1`, [
    challenge.token_hash,
  ]);

  return { ok: true, userId: user.id };
}
