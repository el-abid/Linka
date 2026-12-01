import { AsyncLocalStorage } from "node:async_hooks";

export type UsageTotals = {
  promptTokens: number;
  completionTokens: number;
  calls: number;
};

const storage = new AsyncLocalStorage<UsageTotals>();

export function createUsageTotals(): UsageTotals {
  return { promptTokens: 0, completionTokens: 0, calls: 0 };
}

export function runWithUsage<T>(
  usage: UsageTotals,
  callback: () => Promise<T>
): Promise<T> {
  return storage.run(usage, callback);
}

export function recordLlmUsage(input: {
  promptTokens?: number;
  completionTokens?: number;
}): void {
  const usage = storage.getStore();
  if (!usage) return;

  usage.calls += 1;
  usage.promptTokens += Math.max(0, Math.round(input.promptTokens ?? 0));
  usage.completionTokens += Math.max(
    0,
    Math.round(input.completionTokens ?? 0)
  );
}
