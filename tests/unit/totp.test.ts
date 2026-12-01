import { describe, expect, it } from "vitest";

import {
  decodeBase32,
  encodeBase32,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUri,
  verifyRecoveryCode,
  verifyTotp,
} from "@/lib/auth/totp";

describe("TOTP", () => {
  it("encode et décode le base32", () => {
    const buffer = Buffer.from("CasaMove");
    expect(decodeBase32(encodeBase32(buffer)).toString()).toBe("CasaMove");
  });

  it("génère et vérifie un code à 6 chiffres", () => {
    const secret = generateTotpSecret();
    const code = generateTotpCode(secret);

    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotp(secret, code)).toBe(true);
    expect(verifyTotp(secret, "000000")).toBe(false);
  });

  it("produit une URI otpauth exploitable", () => {
    const secret = generateTotpSecret();
    const uri = otpauthUri("admin@casamove.ma", secret);

    expect(uri.startsWith("otpauth://totp/")).toBe(true);
    expect(uri).toContain("issuer=CasaMove");
    expect(uri).toContain(`secret=${secret}`);
  });

  it("vérifie un code de secours une seule fois par hash", () => {
    const codes = generateRecoveryCodes(2);
    const hashes = codes.map(hashRecoveryCode);

    expect(verifyRecoveryCode(codes[0], hashes).ok).toBe(true);
    expect(verifyRecoveryCode(codes[1], hashes).ok).toBe(true);
    expect(verifyRecoveryCode("AAAAA-BBBBB", hashes).ok).toBe(false);
  });
});
