const baseUrl = process.env.APP_URL ?? "http://localhost:3000";
const secret = process.env.EMAIL_SYNC_SECRET;
const intervalSeconds = Math.max(
  15,
  Number(process.env.EMAIL_SYNC_INTERVAL_SECONDS ?? 60)
);

if (!secret) {
  console.error(
    "EMAIL_SYNC_SECRET absent. Ajoutez-le dans .env.local avant de lancer le worker."
  );
  process.exit(1);
}

let running = false;

async function tick() {
  if (running) return;
  running = true;
  const started = Date.now();

  try {
    const response = await fetch(`${baseUrl}/api/email/sync`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    });
    const data = await response.json().catch(() => ({}));
    console.log(
      new Date().toISOString(),
      response.status,
      JSON.stringify({
        configured: data.configured ?? null,
        imported: data.imported ?? 0,
        skipped: data.skipped ?? 0,
        sent: data.sent ?? 0,
        failed: data.failed ?? 0,
        locked: data.locked ?? false,
        ms: Date.now() - started,
      })
    );
  } catch (error) {
    console.error(
      new Date().toISOString(),
      "sync échouée",
      error instanceof Error ? error.message : String(error)
    );
  } finally {
    running = false;
  }
}

console.log(
  `Worker email démarré sur ${baseUrl}, intervalle ${intervalSeconds}s.`
);
await tick();
setInterval(tick, intervalSeconds * 1000);

process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
