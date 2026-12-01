import { describe, expect, it } from "vitest";

import { consumeRateLimit } from "@/lib/security/rate-limit";

describe("rate limiting", () => {
  it("bloque au-delà de la limite et donne un délai de reprise", async () => {
    const key = `test:${Date.now()}:${Math.random().toString(36).slice(2)}`;

    const first = await consumeRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
    });
    const second = await consumeRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
    });
    const third = await consumeRateLimit({
      key,
      limit: 2,
      windowSeconds: 60,
    });

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
  });
});
