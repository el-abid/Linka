export function emailConfig() {
  return {
    apiKey: process.env.COMPOSIO_API_KEY ?? "",
    userId: process.env.COMPOSIO_USER_ID ?? "",
    selfAddress: (
      process.env.EMAIL_SELF_ADDRESS ?? "linka.reclamation@gmail.com"
    ).toLowerCase(),
    maxAgeDays: Number(process.env.EMAIL_MAX_AGE_DAYS ?? 7),
    batchSize: Math.min(Number(process.env.EMAIL_BATCH_SIZE ?? 10), 25),
    autoAck: process.env.EMAIL_AUTO_ACK !== "false",
    syncSecret: process.env.EMAIL_SYNC_SECRET ?? "",
  };
}

export function emailConfigured(): boolean {
  const config = emailConfig();
  return Boolean(config.apiKey && config.userId);
}
