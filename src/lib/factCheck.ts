import { LIMITS, SQUARE_IDS, type FactCheckFlag } from '../types/bingo';

export interface FactCheckApiItem {
  text: string;
  possiblyAlreadyHappened: boolean;
  reason: string | null;
}

const CLIENT_TIMEOUT_MS = 18_000;

/**
 * Checks predictions against POST /api/fact-check and fails open on any error
 * or timeout so players are never blocked from submitting their board.
 */
export async function checkPredictionsForPastEvents(
  predictions: string[],
): Promise<FactCheckFlag[]> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

  try {
    const response = await fetch('/api/fact-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ predictions }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return [];
    }

    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
      return [];
    }

    const flags: FactCheckFlag[] = [];
    for (let i = 0; i < Math.min(predictions.length, LIMITS.SQUARE_COUNT_MAX); i += 1) {
      const squareId = SQUARE_IDS[i];
      const text = (predictions[i] ?? '').trim().slice(0, LIMITS.GUESS_TEXT_MAX);
      const item = data[i] as Partial<FactCheckApiItem> | undefined;
      if (
        !text ||
        !item ||
        item.possiblyAlreadyHappened !== true ||
        typeof item.reason !== 'string'
      ) {
        continue;
      }
      const reason = item.reason.trim().slice(0, LIMITS.FACT_CHECK_REASON_MAX);
      if (!reason) continue;
      flags.push({ squareId, text, reason });
    }

    return flags;
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeoutId);
  }
}
