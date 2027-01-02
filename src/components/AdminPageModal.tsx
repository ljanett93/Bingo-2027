import { useEffect } from 'react';
import { ChevronRight, ShieldCheck, X } from 'lucide-react';
import type { PossibleHitWithContext } from '../lib/bingoService';
import type { AdminHubItem, AdminHubSummary, BingoWatchScanResponse } from '../types/bingo';
import { PendingTasksStrip } from './PendingTasksStrip';
import { PossibleHitsBoard } from './PossibleHitsBoard';

interface AdminPageModalProps {
  open: boolean;
  belowHeader: boolean;
  summary: AdminHubSummary;
  loading: boolean;
  possibleHits?: PossibleHitWithContext[];
  possibleHitsLoading?: boolean;
  scanningPossibleHits?: boolean;
  lastScanResult?: BingoWatchScanResponse | null;
  onRefresh: () => void;
  onSelectItem: (item: AdminHubItem) => void;
  onOpenGroupAdmin: (roomCode: string) => void;
  onRunPossibleHitsScan?: () => Promise<void>;
  onClaimPossibleHitForPlayer?: (item: PossibleHitWithContext) => Promise<void>;
  onDismissPossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
  onInspectPossibleHitBoard?: (item: PossibleHitWithContext) => void;
  onClose: () => void;
}

export function AdminPageModal({
  open,
  belowHeader,
  summary,
  loading,
  possibleHits = [],
  possibleHitsLoading = false,
  scanningPossibleHits = false,
  lastScanResult = null,
  onRefresh,
  onSelectItem,
  onOpenGroupAdmin,
  onRunPossibleHitsScan,
  onClaimPossibleHitForPlayer,
  onDismissPossibleHit,
  onInspectPossibleHitBoard,
  onClose,
}: AdminPageModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const managedRoomCodes = summary.groups.map((g) => g.roomCode);
  const totalAttention = summary.totalPending + possibleHits.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-page-title"
      className={`fixed inset-x-0 bottom-0 flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        belowHeader ? 'top-14 z-40' : 'inset-y-0 z-50'
      }`}
    >
      <button
        type="button"
        aria-label="Close Admin Page"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      <div
        className={`relative w-full sm:max-w-lg bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up ${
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
                <ShieldCheck className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                <h2 id="admin-page-title" className="text-xl sm:text-2xl font-bold text-ink">
                  Admin Page
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-ink-subtle mt-1">
                {summary.managedGroupCount === 0
                  ? 'No managed groups found on this device yet.'
                  : totalAttention > 0
                    ? `${summary.managedGroupCount} managed ${
                        summary.managedGroupCount === 1 ? 'group' : 'groups'
                      } · ${totalAttention} ${
                        totalAttention === 1 ? 'item needing attention' : 'items needing attention'
                      }`
                    : `${summary.managedGroupCount} managed ${
                        summary.managedGroupCount === 1 ? 'group' : 'groups'
                      } · Dates, settings & link recovery`}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          <PendingTasksStrip
            summary={summary}
            loading={loading}
            defaultExpanded
            onRefresh={onRefresh}
            onSelectItem={onSelectItem}
          />

          {summary.managedGroupCount > 0 &&
            onRunPossibleHitsScan &&
            onClaimPossibleHitForPlayer &&
            onDismissPossibleHit &&
            onInspectPossibleHitBoard && (
              <PossibleHitsBoard
                items={possibleHits}
                loading={possibleHitsLoading}
                scanning={scanningPossibleHits}
                lastScanResult={lastScanResult}
                managedRoomCodes={managedRoomCodes}
                onRunScan={onRunPossibleHitsScan}
                onClaimForPlayer={onClaimPossibleHitForPlayer}
                onDismissHit={onDismissPossibleHit}
                onInspectBoard={onInspectPossibleHitBoard}
              />
            )}

          {summary.groups.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle px-1">
                Groups You Manage
              </h3>
              <ul className="rounded-2xl bg-canvas/70 border border-line divide-y divide-line overflow-hidden">
                {summary.groups.map((group) => {
                  const roomHitsCount = possibleHits.filter(
                    (h) => h.room.code === group.roomCode,
                  ).length;
                  const badgeCount = group.totalPending + roomHitsCount;
                  return (
                    <li key={group.roomCode}>
                      <button
                        type="button"
                        onClick={() => onOpenGroupAdmin(group.roomCode)}
                        className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-surface-muted/60 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink truncate">
                            {group.roomName}
                          </p>
                          <p className="text-[11px] font-mono tracking-wider text-ink-subtle mt-0.5">
                            {group.roomCode}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {badgeCount > 0 && (
                            <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-gold text-gold-ink text-[11px] font-bold font-tabular">
                              {badgeCount}
                            </span>
                          )}
                          <ChevronRight className="w-4 h-4 text-ink-subtle" aria-hidden="true" />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
