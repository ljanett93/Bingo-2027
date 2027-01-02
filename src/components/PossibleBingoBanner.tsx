import { useState } from 'react';
import { Check, ChevronDown, Clock, ExternalLink, Loader2, Sparkles, X } from 'lucide-react';
import type { PossibleHitWithContext } from '../lib/bingoService';
import { formatHitDate, normalizeExternalSourceUrl } from '../lib/utils';

interface PossibleBingoBannerProps {
  items: PossibleHitWithContext[];
  showGroupName?: boolean;
  onClaim: (item: PossibleHitWithContext) => Promise<void>;
  onSnooze: (item: PossibleHitWithContext) => Promise<void>;
  onDismiss: (item: PossibleHitWithContext) => Promise<void>;
  onOpenGroup?: (roomCode: string, playerId: string) => void;
}

export function PossibleBingoBanner({
  items,
  showGroupName = false,
  onClaim,
  onSnooze,
  onDismiss,
  onOpenGroup,
}: PossibleBingoBannerProps) {
  const [expanded, setExpanded] = useState(false);
  const [busyState, setBusyState] = useState<{
    hitId: string;
    action: 'claim' | 'snooze' | 'dismiss';
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (items.length === 0) {
    return null;
  }

  const visibleItems = expanded || items.length <= 2 ? items : items.slice(0, 2);

  const runAction = async (
    item: PossibleHitWithContext,
    action: 'claim' | 'snooze' | 'dismiss',
    fn: (entry: PossibleHitWithContext) => Promise<void>,
  ) => {
    setError(null);
    setBusyState({ hitId: item.hit.id, action });
    try {
      await fn(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update that possible hit.');
    } finally {
      setBusyState(null);
    }
  };

  return (
    <section
      aria-label="Possible Bingo alerts"
      className="w-full rounded-2xl bg-surface/95 backdrop-blur-sm border border-gold/55 shadow-[0_8px_28px_rgba(0,0,0,0.28)] px-4 py-3.5 text-left space-y-3 animate-sheet-up"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-gold-soft border border-gold/50 shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-gold-bright" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-semibold text-gold-bright flex items-center gap-1.5">
              <span>Possible Bingo</span>
              {items.length > 1 && (
                <span className="px-1.5 py-0.5 rounded-full bg-gold text-gold-ink text-[10px] font-bold font-tabular leading-none">
                  {items.length}
                </span>
              )}
            </h2>
            <p className="text-[11px] text-ink-subtle truncate">
              Recent news may match — confirm if this happened
            </p>
          </div>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3 py-2"
        >
          {error}
        </p>
      )}

      <ul className="space-y-2.5">
        {visibleItems.map((item) => {
          const { hit, room, player } = item;
          const isBusy = busyState?.hitId === hit.id;
          const busyAction = isBusy ? busyState.action : null;
          const safeUrl = normalizeExternalSourceUrl(hit.sourceUrl);
          const checkedLabel = formatHitDate(hit.checkedAt);

          return (
            <li
              key={`${hit.roomCode}:${hit.id}`}
              className="rounded-xl bg-canvas/80 border border-line-strong px-3 py-2.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-ink-subtle">
                {showGroupName ? (
                  onOpenGroup ? (
                    <button
                      type="button"
                      onClick={() => onOpenGroup(room.code, player.id)}
                      className="font-semibold text-gold-bright hover:underline truncate max-w-[220px]"
                    >
                      {room.name}
                    </button>
                  ) : (
                    <span className="font-semibold text-gold-bright truncate max-w-[220px]">
                      {room.name}
                    </span>
                  )
                ) : (
                  <span className="font-medium text-ink-muted">Your prediction</span>
                )}
                {checkedLabel && <span className="font-tabular shrink-0">{checkedLabel}</span>}
              </div>

              <p className="text-xs sm:text-sm font-semibold text-ink leading-snug">
                &ldquo;{hit.predictionText}&rdquo;
              </p>

              <div className="text-xs text-ink-muted leading-snug space-y-1">
                <p>{hit.headline}</p>
                {safeUrl && (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-gold-bright hover:underline break-all"
                  >
                    <span>{hit.sourceTitle || 'Read source'}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </a>
                )}
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={Boolean(busyState)}
                  onClick={() => void runAction(item, 'claim', onClaim)}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {busyAction === 'claim' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Claim Bingo</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyState)}
                  onClick={() => void runAction(item, 'snooze', onSnooze)}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-surface-muted border border-line-strong text-xs font-medium text-ink-muted hover:text-ink hover:border-gold/50 disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                >
                  {busyAction === 'snooze' ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Clock className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>Not Yet / Snooze</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyState)}
                  onClick={() => void runAction(item, 'dismiss', onDismiss)}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-ink-subtle hover:text-rose-accent hover:bg-rose-bg/50 disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap ml-auto"
                >
                  {busyAction === 'dismiss' ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <X className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>Dismiss</span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {items.length > 2 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full py-1 text-xs font-medium text-gold-bright hover:underline inline-flex items-center justify-center gap-1"
        >
          <span>{expanded ? 'Show fewer' : `Show all ${items.length} matches`}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      )}
    </section>
  );
}
