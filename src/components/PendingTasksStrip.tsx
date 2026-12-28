import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import type { AdminHubItem, AdminHubSummary } from '../types/bingo';

interface PendingTasksStripProps {
  summary: AdminHubSummary;
  loading: boolean;
  currentRoomCode?: string | null;
  defaultExpanded?: boolean;
  onRefresh: () => void;
  onSelectItem: (item: AdminHubItem) => void;
}

/**
 * Lightweight strip that ONLY appears when there are active queries,
 * rejections, or flagged claims across managed groups.
 */
export function PendingTasksStrip({
  summary,
  loading,
  currentRoomCode = null,
  defaultExpanded = false,
  onRefresh,
  onSelectItem,
}: PendingTasksStripProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const flaggedItems = useMemo(() => {
    const out: AdminHubItem[] = [];
    for (const group of summary.groups) {
      out.push(...group.submittedBoards);
      out.push(...group.openDisputes);
    }
    return out;
  }, [summary.groups]);

  if (flaggedItems.length === 0) return null;

  return (
    <section
      aria-label="Active queries and flagged claims"
      className="rounded-2xl bg-amber-bg/35 border border-amber-line/70 overflow-hidden"
    >
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="min-w-0 flex items-center gap-2 text-left group"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-ink shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold uppercase tracking-wider text-amber-ink truncate">
            Queries &amp; Flagged Claims
          </span>
          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-gold text-gold-ink text-[11px] font-bold font-tabular shrink-0">
            {flaggedItems.length}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-amber-ink/80 transition-transform shrink-0 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh flagged items"
          title="Refresh"
          className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-ink-muted hover:text-gold-bright hover:bg-surface-muted disabled:opacity-50 transition-colors shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {expanded && (
        <ul className="border-t border-amber-line/50 divide-y divide-line/60 max-h-60 overflow-y-auto bg-canvas/55">
          {flaggedItems.map((item) => {
            const isOtherRoom =
              Boolean(currentRoomCode) && item.roomCode !== currentRoomCode;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 hover:bg-surface-muted/60 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-ink truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-ink-subtle truncate mt-0.5">
                      {item.roomName}
                      {isOtherRoom ? ` (${item.roomCode})` : ''} · {item.subtitle}
                    </p>
                  </div>
                  <ChevronRight
                    className="w-3.5 h-3.5 text-ink-subtle shrink-0"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
