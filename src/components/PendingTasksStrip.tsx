import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Gavel,
  Loader2,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import type { AdminHubItem, AdminHubSummary } from '../types/bingo';

type FilterKind = 'all' | 'approvals' | 'boards' | 'disputes';

interface PendingTasksStripProps {
  summary: AdminHubSummary;
  loading: boolean;
  currentRoomCode?: string | null;
  defaultExpanded?: boolean;
  onRefresh: () => void;
  onSelectItem: (item: AdminHubItem) => void;
}

export function PendingTasksStrip({
  summary,
  loading,
  currentRoomCode = null,
  defaultExpanded = false,
  onRefresh,
  onSelectItem,
}: PendingTasksStripProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [filter, setFilter] = useState<FilterKind>('all');

  const pooledItems = useMemo(() => {
    const out: Array<AdminHubItem & { category: FilterKind }> = [];
    for (const group of summary.groups) {
      for (const item of group.pendingApprovals) {
        out.push({ ...item, category: 'approvals' });
      }
      for (const item of group.submittedBoards) {
        out.push({ ...item, category: 'boards' });
      }
      for (const item of group.openDisputes) {
        out.push({ ...item, category: 'disputes' });
      }
    }
    if (filter === 'all') return out;
    return out.filter((item) => item.category === filter);
  }, [summary.groups, filter]);

  const handleToggleFilter = (next: FilterKind) => {
    if (!expanded) {
      setFilter(next);
      setExpanded(true);
      return;
    }
    if (filter === next) {
      setExpanded(false);
    } else {
      setFilter(next);
    }
  };

  const hasGroups = summary.managedGroupCount > 0;
  if (!hasGroups && !loading) return null;

  return (
    <section
      aria-label="Pending tasks and responses"
      className="rounded-2xl bg-canvas/70 border border-line overflow-hidden"
    >
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-line/80">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="min-w-0 flex items-center gap-2 text-left group"
        >
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted group-hover:text-ink transition-colors truncate">
            Pending Tasks / Responses
          </span>
          {summary.totalPending > 0 && (
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-gold text-gold-ink text-[11px] font-bold font-tabular shrink-0">
              {summary.totalPending}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-ink-subtle transition-transform shrink-0 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh pending tasks"
          title="Refresh"
          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-ink-muted hover:text-gold-bright hover:bg-surface-muted disabled:opacity-50 transition-colors shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Compact 3-pill summary row */}
      <div className="grid grid-cols-3 gap-1.5 p-2.5">
        <SummaryChip
          icon={UserPlus}
          label="Approvals"
          count={summary.totalApprovals}
          active={expanded && filter === 'approvals'}
          onClick={() => handleToggleFilter('approvals')}
        />
        <SummaryChip
          icon={ClipboardCheck}
          label="Boards"
          count={summary.totalBoards}
          active={expanded && filter === 'boards'}
          onClick={() => handleToggleFilter('boards')}
        />
        <SummaryChip
          icon={Gavel}
          label="Tribunal"
          count={summary.totalDisputes}
          active={expanded && filter === 'disputes'}
          onClick={() => handleToggleFilter('disputes')}
        />
      </div>

      {/* Expandable pooled jump list */}
      {expanded && (
        <div className="border-t border-line/80">
          {loading && summary.groups.length === 0 ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-ink-muted">
              <Loader2 className="w-4 h-4 text-gold animate-spin" aria-hidden="true" />
              <span>Checking your groups...</span>
            </div>
          ) : summary.totalPending === 0 ? (
            <div className="px-4 py-4 flex items-center gap-2.5 text-xs text-ink-muted">
              <CheckCircle2 className="w-4 h-4 text-pine-ink shrink-0" aria-hidden="true" />
              <span>All caught up across all groups you manage.</span>
            </div>
          ) : pooledItems.length === 0 ? (
            <div className="px-4 py-4 flex items-center justify-between gap-2 text-xs text-ink-subtle">
              <span>No pending items in this category.</span>
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="text-gold-bright font-medium hover:underline underline-offset-2"
              >
                Show all ({summary.totalPending})
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-line/60 max-h-64 overflow-y-auto">
              {pooledItems.map((item) => {
                const Icon =
                  item.category === 'approvals'
                    ? UserPlus
                    : item.category === 'boards'
                      ? ClipboardCheck
                      : Gavel;
                const isOtherRoom =
                  Boolean(currentRoomCode) && item.roomCode !== currentRoomCode;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 hover:bg-surface-muted/60 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                            item.isEscalated ? 'text-amber-ink' : 'text-gold-bright'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-ink truncate">
                            {item.title}
                          </p>
                          <p
                            className={`text-[11px] truncate mt-0.5 ${
                              item.isEscalated ? 'text-amber-ink font-medium' : 'text-ink-subtle'
                            }`}
                          >
                            {item.roomName}
                            {isOtherRoom ? ` (${item.roomCode})` : ''} · {item.subtitle}
                          </p>
                        </div>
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
        </div>
      )}
    </section>
  );
}

function SummaryChip({
  icon: Icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: typeof UserPlus;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border transition-colors flex items-center justify-between gap-1.5 ${
        active
          ? 'bg-gold-soft/70 border-gold/80 text-ink'
          : 'bg-surface/80 border-line hover:border-gold/50 text-ink-muted hover:text-ink'
      }`}
    >
      <span className="flex items-center gap-1 min-w-0">
        <Icon className="w-3.5 h-3.5 text-gold-bright shrink-0" aria-hidden="true" />
        <span className="text-[11px] font-medium truncate">{label}</span>
      </span>
      <span
        className={`text-xs font-bold font-tabular shrink-0 ${
          count > 0 ? 'text-gold-bright' : 'text-ink-subtle'
        }`}
      >
        {count}
      </span>
    </button>
  );
}
