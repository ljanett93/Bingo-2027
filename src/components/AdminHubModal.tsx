import { useEffect } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Gavel,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  UserPlus,
  X,
} from 'lucide-react';
import type { AdminHubItem, AdminHubSummary } from '../types/bingo';

interface AdminHubModalProps {
  open: boolean;
  belowHeader: boolean;
  summary: AdminHubSummary;
  loading: boolean;
  onRefresh: () => void;
  onSelectItem: (item: AdminHubItem) => void;
  onClose: () => void;
}

export function AdminHubModal({
  open,
  belowHeader,
  summary,
  loading,
  onRefresh,
  onSelectItem,
  onClose,
}: AdminHubModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-hub-title"
      className={`fixed inset-x-0 bottom-0 flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        belowHeader ? 'top-14 z-40' : 'inset-y-0 z-50'
      }`}
    >
      <button
        type="button"
        aria-label="Close Admin Hub"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      <div
        className={`relative w-full sm:max-w-xl bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up ${
          belowHeader
            ? 'max-h-[calc(100dvh-4.25rem)] sm:max-h-[calc(100dvh-6rem)]'
            : 'max-h-[92dvh]'
        }`}
      >
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <LayoutDashboard className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                <h2 id="admin-hub-title" className="text-xl sm:text-2xl font-bold text-ink">
                  Captain Admin Hub
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-ink-subtle mt-1">
                {summary.managedGroupCount === 0
                  ? 'No managed groups found on this device yet.'
                  : `${summary.totalPending} pending ${
                      summary.totalPending === 1 ? 'item' : 'items'
                    } across ${summary.managedGroupCount} managed ${
                      summary.managedGroupCount === 1 ? 'group' : 'groups'
                    }.`}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                aria-label="Refresh pending items"
                title="Refresh"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-ink-muted hover:text-gold-bright hover:bg-surface-muted disabled:opacity-50 transition-colors"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {summary.managedGroupCount > 0 && (
            <div className="grid grid-cols-3 gap-2 mt-4">
              <SummaryPill
                icon={UserPlus}
                label="Approvals"
                count={summary.totalApprovals}
              />
              <SummaryPill
                icon={ClipboardCheck}
                label="Boards"
                count={summary.totalBoards}
              />
              <SummaryPill
                icon={Gavel}
                label="Disputes"
                count={summary.totalDisputes}
              />
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          {loading && summary.groups.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-6 h-6 text-gold animate-spin" aria-hidden="true" />
              <p className="text-sm text-ink-muted">Checking your groups...</p>
            </div>
          ) : summary.totalPending === 0 ? (
            <div className="py-10 px-4 text-center rounded-2xl bg-canvas/60 border border-line space-y-2.5">
              <CheckCircle2 className="w-9 h-9 text-pine-ink mx-auto" aria-hidden="true" />
              <p className="text-base font-semibold text-ink">All caught up!</p>
              <p className="text-xs sm:text-sm text-ink-subtle max-w-xs mx-auto leading-relaxed">
                No pending member approvals, submitted boards, or open Tribunal disputes across your
                managed groups right now.
              </p>
            </div>
          ) : (
            summary.groups
              .filter((group) => group.totalPending > 0)
              .map((group) => (
                <section
                  key={group.roomCode}
                  className="rounded-2xl bg-canvas/65 border border-line overflow-hidden"
                >
                  <header className="px-4 py-3 bg-surface-muted/50 border-b border-line flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-ink truncate">
                        {group.roomName}
                      </h3>
                      <p className="text-[11px] font-mono tracking-wider text-ink-subtle">
                        {group.roomCode}
                      </p>
                    </div>
                    <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-gold text-gold-ink text-xs font-bold font-tabular shrink-0">
                      {group.totalPending}
                    </span>
                  </header>

                  <div className="divide-y divide-line">
                    <ItemGroup
                      title="Pending Member Approvals"
                      items={group.pendingApprovals}
                      icon={UserPlus}
                      onSelectItem={onSelectItem}
                    />
                    <ItemGroup
                      title="Submitted Boards Awaiting Review"
                      items={group.submittedBoards}
                      icon={ClipboardCheck}
                      onSelectItem={onSelectItem}
                    />
                    <ItemGroup
                      title="Open Tribunal Disputes"
                      items={group.openDisputes}
                      icon={Gavel}
                      onSelectItem={onSelectItem}
                    />
                  </div>
                </section>
              ))
          )}
        </div>
      </div>
    </div>
  );
}

function SummaryPill({
  icon: Icon,
  label,
  count,
}: {
  icon: typeof UserPlus;
  label: string;
  count: number;
}) {
  return (
    <div className="rounded-xl bg-canvas/75 border border-line px-3 py-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 min-w-0">
        <Icon className="w-3.5 h-3.5 text-gold-bright shrink-0" aria-hidden="true" />
        <span className="text-[11px] sm:text-xs font-medium text-ink-muted truncate">{label}</span>
      </div>
      <span
        className={`text-sm font-bold font-tabular ${
          count > 0 ? 'text-gold-bright' : 'text-ink-subtle'
        }`}
      >
        {count}
      </span>
    </div>
  );
}

function ItemGroup({
  title,
  items,
  icon: Icon,
  onSelectItem,
}: {
  title: string;
  items: AdminHubItem[];
  icon: typeof UserPlus;
  onSelectItem: (item: AdminHubItem) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="px-4 pt-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
        {title}
      </p>
      <ul className="divide-y divide-line/60">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onSelectItem(item)}
              className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-surface-muted/60 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    item.isEscalated ? 'text-amber-ink' : 'text-gold-bright'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">{item.title}</p>
                  <p
                    className={`text-xs truncate mt-0.5 ${
                      item.isEscalated ? 'text-amber-ink font-medium' : 'text-ink-subtle'
                    }`}
                  >
                    {item.subtitle}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
