import { useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Eye,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { PossibleHitWithContext } from '../lib/bingoService';
import { formatHitDate, normalizeExternalSourceUrl } from '../lib/utils';
import type { BingoWatchScanResponse } from '../types/bingo';
import { PlayerAvatar } from './PlayerAvatar';

interface PossibleHitsBoardProps {
  items: PossibleHitWithContext[];
  loading: boolean;
  scanning: boolean;
  lastScanResult?: BingoWatchScanResponse | null;
  managedRoomCodes: string[];
  currentRoomCode?: string | null;
  onRunScan: () => Promise<void>;
  onClaimForPlayer: (item: PossibleHitWithContext) => Promise<void>;
  onDismissHit: (item: PossibleHitWithContext) => Promise<void>;
  onInspectBoard: (item: PossibleHitWithContext) => void;
}

interface PlayerHitGroup {
  playerId: string;
  playerName: string;
  photoUrl: string | null;
  items: PossibleHitWithContext[];
}

interface RoomHitGroup {
  roomCode: string;
  roomName: string;
  playerGroups: PlayerHitGroup[];
  totalCount: number;
}

export function PossibleHitsBoard({
  items,
  loading,
  scanning,
  lastScanResult,
  managedRoomCodes,
  currentRoomCode,
  onRunScan,
  onClaimForPlayer,
  onDismissHit,
  onInspectBoard,
}: PossibleHitsBoardProps) {
  const [busyState, setBusyState] = useState<{
    key: string;
    action: 'claim' | 'dismiss';
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const groupedByRoom = useMemo<RoomHitGroup[]>(() => {
    const roomMap = new Map<
      string,
      {
        roomCode: string;
        roomName: string;
        playerMap: Map<string, PlayerHitGroup>;
        totalCount: number;
      }
    >();

    for (const item of items) {
      const code = item.room.code;
      let roomGroup = roomMap.get(code);
      if (!roomGroup) {
        roomGroup = {
          roomCode: code,
          roomName: item.room.name,
          playerMap: new Map(),
          totalCount: 0,
        };
        roomMap.set(code, roomGroup);
      }

      let playerGroup = roomGroup.playerMap.get(item.player.id);
      if (!playerGroup) {
        playerGroup = {
          playerId: item.player.id,
          playerName: item.player.name,
          photoUrl: item.player.photoUrl,
          items: [],
        };
        roomGroup.playerMap.set(item.player.id, playerGroup);
      }

      playerGroup.items.push(item);
      roomGroup.totalCount += 1;
    }

    const list: RoomHitGroup[] = Array.from(roomMap.values()).map((r) => ({
      roomCode: r.roomCode,
      roomName: r.roomName,
      totalCount: r.totalCount,
      playerGroups: Array.from(r.playerMap.values()).sort((a, b) =>
        a.playerName.localeCompare(b.playerName, undefined, { sensitivity: 'base' }),
      ),
    }));

    list.sort((a, b) => {
      if (currentRoomCode) {
        if (a.roomCode === currentRoomCode && b.roomCode !== currentRoomCode) return -1;
        if (b.roomCode === currentRoomCode && a.roomCode !== currentRoomCode) return 1;
      }
      return a.roomName.localeCompare(b.roomName, undefined, { sensitivity: 'base' });
    });

    return list;
  }, [items, currentRoomCode]);

  const handleAction = async (
    item: PossibleHitWithContext,
    action: 'claim' | 'dismiss',
    fn: (entry: PossibleHitWithContext) => Promise<void>,
  ) => {
    setActionError(null);
    setBusyState({ key: `${item.room.code}:${item.hit.id}`, action });
    try {
      await fn(item);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update that possible hit.');
    } finally {
      setBusyState(null);
    }
  };

  return (
    <section
      aria-label="Possible Hits across managed groups"
      className="rounded-2xl bg-canvas/75 border border-line p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
            Possible Hits
          </h3>
          {items.length > 0 && (
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gold text-gold-ink text-[11px] font-bold font-tabular inline-flex items-center justify-center">
              {items.length}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={scanning || managedRoomCodes.length === 0}
          onClick={() => {
            setActionError(null);
            void onRunScan().catch((err) => {
              setActionError(err instanceof Error ? err.message : 'Weekly scan failed.');
            });
          }}
          className="min-h-[32px] px-2.5 py-1 rounded-xl bg-surface border border-gold/45 text-[11px] font-semibold text-gold-bright hover:border-gold hover:bg-surface-muted disabled:opacity-55 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          {scanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{scanning ? 'Scanning web...' : 'Run Weekly Scan'}</span>
        </button>
      </div>

      {lastScanResult && (
        <p
          role="status"
          className="text-[11px] text-pine-ink bg-pine-soft/80 border border-pine-line rounded-xl px-3 py-1.5"
        >
          Scanned {lastScanResult.distinctPredictions}{' '}
          {lastScanResult.distinctPredictions === 1 ? 'prediction' : 'predictions'} ·{' '}
          {lastScanResult.matchesFound}{' '}
          {lastScanResult.matchesFound === 1 ? 'possible match' : 'possible matches'}
        </p>
      )}

      {actionError && (
        <p
          role="alert"
          className="text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3 py-2"
        >
          {actionError}
        </p>
      )}

      {loading && items.length === 0 ? (
        <div className="py-3 flex items-center gap-2 text-xs text-ink-subtle">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-gold shrink-0" aria-hidden="true" />
          <span>Checking possible hits across your groups...</span>
        </div>
      ) : groupedByRoom.length === 0 ? (
        <p className="text-xs text-ink-subtle leading-relaxed">
          No pending possible hits right now. Weekly news scans highlight unreviewed matches here
          without auto-marking cards.
        </p>
      ) : (
        <div className="space-y-3">
          {groupedByRoom.map((roomGroup) => (
            <div
              key={roomGroup.roomCode}
              className="rounded-xl bg-surface/85 border border-line overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-line/80 bg-surface-muted/40 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-gold-bright truncate">
                  {roomGroup.roomName}
                </p>
                <span className="text-[11px] font-tabular text-ink-subtle shrink-0">
                  {roomGroup.totalCount}{' '}
                  {roomGroup.totalCount === 1 ? 'possible hit' : 'possible hits'}
                </span>
              </div>

              <div className="divide-y divide-line/80">
                {roomGroup.playerGroups.map((playerGroup) => (
                  <div key={playerGroup.playerId} className="p-3 space-y-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayerAvatar
                        name={playerGroup.playerName}
                        photoUrl={playerGroup.photoUrl}
                        size="xs"
                      />
                      <p className="text-xs font-semibold text-ink truncate">
                        {playerGroup.playerName}
                      </p>
                    </div>

                    <ul className="space-y-2">
                      {playerGroup.items.map((item) => {
                        const itemKey = `${item.room.code}:${item.hit.id}`;
                        const isBusy = busyState?.key === itemKey;
                        const busyAction = isBusy ? busyState.action : null;
                        const safeUrl = normalizeExternalSourceUrl(item.hit.sourceUrl);
                        const checkedLabel = formatHitDate(item.hit.checkedAt);
                        const sqNum = String(item.squareIndex + 1).padStart(2, '0');

                        return (
                          <li
                            key={itemKey}
                            className="rounded-xl bg-canvas/85 border border-line px-3 py-2.5 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-ink leading-snug">
                                <span className="font-mono text-[11px] text-gold-bright mr-1.5">
                                  #{sqNum}
                                </span>
                                {item.hit.predictionText}
                              </p>
                              {checkedLabel && (
                                <span className="text-[10px] font-tabular text-ink-subtle shrink-0 mt-0.5">
                                  {checkedLabel}
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] text-ink-muted leading-snug space-y-1">
                              <p>{item.hit.headline}</p>
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-gold-bright hover:underline break-all"
                                >
                                  <span>{item.hit.sourceTitle || 'Verify source'}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                </a>
                              )}
                            </div>

                            <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={Boolean(busyState)}
                                onClick={() => void handleAction(item, 'claim', onClaimForPlayer)}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-gold text-gold-ink text-[11px] font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                {busyAction === 'claim' ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Check className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>Claim for {playerGroup.playerName}</span>
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(busyState)}
                                onClick={() => void handleAction(item, 'dismiss', onDismissHit)}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-surface-muted border border-line text-[11px] font-medium text-ink-muted hover:text-rose-accent hover:border-rose-line disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                {busyAction === 'dismiss' ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <X className="w-3 h-3" aria-hidden="true" />
                                )}
                                <span>Dismiss</span>
                              </button>

                              <button
                                type="button"
                                disabled={Boolean(busyState)}
                                onClick={() => onInspectBoard(item)}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-medium text-gold-bright hover:bg-gold-soft/40 disabled:opacity-60 transition-colors inline-flex items-center gap-1 whitespace-nowrap ml-auto"
                              >
                                <Eye className="w-3 h-3" aria-hidden="true" />
                                <span>Inspect Board</span>
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
