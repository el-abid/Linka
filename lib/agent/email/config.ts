export type ComposioMode = "consumer" | "project" | "none";

export function emailConfig() {
  const apiKey = process.env.COMPOSIO_API_KEY ?? "";
  const consumerKey =
    process.env.COMPOSIO_CONSUMER_KEY ??
    (apiKey.startsWith("ck_") ? apiKey : "");
  const projectKey =
    process.env.COMPOSIO_PROJECT_API_KEY ??
    (apiKey.startsWith("ak_") ? apiKey : "");

  return {
    apiKey,
    consumerKey,
    projectKey,
    userId: process.env.COMPOSIO_USER_ID ?? "",
    mcpUrl: process.env.COMPOSIO_MCP_URL ?? "https://connect.composio.dev/mcp",
    selfAddress: (
      process.env.EMAIL_SELF_ADDRESS ?? "linka.reclamation@gmail.com"
    ).toLowerCase(),
    maxAgeDays: Number(process.env.EMAIL_MAX_AGE_DAYS ?? 7),
    batchSize: Math.min(Number(process.env.EMAIL_BATCH_SIZE ?? 10), 25),
    autoAck: process.env.EMAIL_AUTO_ACK !== "false",
    syncSecret: process.env.EMAIL_SYNC_SECRET ?? "",
  };
}

export function composioMode(): ComposioMode {
  const config = emailConfig();
  const forced = process.env.COMPOSIO_MODE;
  if (forced === "consumer" && config.consumerKey) return "consumer";
  if (forced === "project" && config.projectKey && config.userId) {
    return "project";
  }
  if (config.consumerKey) return "consumer";
  if (config.projectKey && config.userId) return "project";
  return "none";
}

export function emailConfigured(): boolean {
  return composioMode() !== "none";
}
