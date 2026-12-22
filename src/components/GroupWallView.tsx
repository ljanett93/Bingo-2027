import { useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Copy, Crown, Lock, Users } from 'lucide-react';
import type { Player, Room } from '../types/bingo';
import {
  buildInviteUrl,
  copyToClipboard,
  countCrossedOff,
  countPendingSquares,
  countWritten,
  getBoardGridClass,
  getGuessStatus,
  getLastSquareSpanClass,
  getMiniStripWidthClass,
  getPlayerBoardStatus,
  getProgressGridColsClass,
  normalizeGuessesForCount,
  normalizeSquareCount,
  sortPlayersForLeaderboard,
} from '../lib/utils';
import { BingoSquare } from './BingoSquare';
import { PlayerAvatar } from './PlayerAvatar';
import { RejectedBoardStamp } from './RejectedBoardStamp';
import { RoomCodeBadge } from './RoomCodeBadge';

interface GroupWallViewProps {
  room: Room;
  approvedPlayers: Player[];
  loading: boolean;
  currentPlayerId: string | null;
  currentPlayerPending: boolean;
}

export function GroupWallView({
  room,
  approvedPlayers,
  loading,
  currentPlayerId,
  currentPlayerPending,
}: GroupWallViewProps) {
  const ranked = useMemo(
    () => sortPlayersForLeaderboard(approvedPlayers),
    [approvedPlayers],
  );

  const squareCount = normalizeSquareCount(room.squareCount);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedInvite, setCopiedInvite] = useState(false);

  const allExpanded =
    ranked.length > 0 && ranked.every((p) => Boolean(expandedIds[p.id]));

  const togglePlayer = (playerId: string) => {
    setExpandedIds((prev) => ({ ...prev, [playerId]: !prev[playerId] }));
  };

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      ranked.forEach((p) => {
        next[p.id] = true;
      });
      setExpandedIds(next);
    }
  };

  const handleCopyInvite = async () => {
    const ok = await copyToClipboard(buildInviteUrl(room.code));
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2200);
    }
  };

  const totalBingos = ranked.reduce((sum, p) => sum + countCrossedOff(p.guesses), 0);
  const topScore = ranked.length > 0 ? countCrossedOff(ranked[0].guesses) : 0;

  let previousScore = -1;
  let previousRank = 1;
  const rows = ranked.map((player, index) => {
    const normalizedGuesses = normalizeGuessesForCount(player.guesses, squareCount);
    const score = countCrossedOff(normalizedGuesses);
    const rank = score === previousScore ? previousRank : index + 1;
    previousScore = score;
    previousRank = rank;
    return {
      player,
      normalizedGuesses,
      score,
      pending: countPendingSquares(normalizedGuesses),
      rank,
      written: countWritten(normalizedGuesses),
    };
  });

  return (
    <section aria-label="Group wall and leaderboard">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 mb-6 border-b border-line">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-ink-subtle truncate mb-1">
            {room.name}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance">
            Group Wall
          </h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <RoomCodeBadge roomCode={room.code} size="md" />
            <p className="text-xs sm:text-sm text-ink-muted font-tabular">
              {ranked.length} {ranked.length === 1 ? 'approved player' : 'approved players'} ·{' '}
              {totalBingos} {totalBingos === 1 ? 'bingo hit' : 'bingos hit'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {ranked.length > 0 && (
            <button
              type="button"
              onClick={toggleAll}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium text-ink-muted hover:text-gold-bright hover:bg-surface-muted transition-colors whitespace-nowrap"
            >
              {allExpanded ? 'Collapse all' : 'Peek all boards'}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyInvite}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-surface/90 border border-line-strong text-ink text-xs sm:text-sm font-medium hover:bg-surface-muted hover:border-gold/50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedInvite ? (
              <>
                <Check className="w-4 h-4 text-gold-bright shrink-0" aria-hidden="true" />
                <span>Invite Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                <span>Copy Invite Link</span>
              </>
            )}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading leaderboard">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-20 rounded-2xl bg-surface/80 border border-line animate-pulse"
            />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-surface/90 backdrop-blur-sm border border-line rounded-3xl px-6 py-14 text-center">
          <div className="w-11 h-11 rounded-full bg-surface-muted text-gold-bright flex items-center justify-center mx-auto mb-4">
            <Users className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-xl font-semibold text-ink mb-2">No approved boards yet</h2>
          <p className="text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
            {currentPlayerPending
              ? 'Once the Group Captain approves your request, approved boards will appear here ranked by bingos.'
              : 'Share the invite link and approve requests in the Group Captain panel to fill the wall.'}
          </p>
        </div>
      ) : (
        <div className="bg-surface/92 backdrop-blur-sm border border-line rounded-2xl divide-y divide-line overflow-hidden">
          {rows.map(({ player, normalizedGuesses, score, pending, rank, written }) => {
            const isExpanded = Boolean(expandedIds[player.id]);
            const isYou = player.id === currentPlayerId;
            const isLeader = rank === 1 && topScore > 0;
            const boardStatus = getPlayerBoardStatus(player);
            const isLocked = player.boardLocked || room.locked;
            const flagCount = player.factCheckFlags?.length ?? 0;
            const panelId = `player-board-${player.id}`;

            return (
              <div key={player.id}>
                <button
                  type="button"
                  onClick={() => togglePlayer(player.id)}
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  className="w-full min-h-[74px] px-4 sm:px-6 py-3.5 text-left flex items-center justify-between gap-3 sm:gap-4 hover:bg-surface-elevated/80 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
                >
                  <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
                    {/* Rank */}
                    <div className="w-6 shrink-0 flex items-center justify-center">
                      {isLeader ? (
                        <Crown
                          className="w-5 h-5 text-gold-bright"
                          aria-label="Rank 1 leader"
                        />
                      ) : (
                        <span className="font-mono text-sm font-medium text-ink-subtle font-tabular">
                          {rank}
                        </span>
                      )}
                    </div>

                    {/* Circular avatar */}
                    <PlayerAvatar
                      name={player.name}
                      photoUrl={player.photoUrl}
                      size="md"
                    />

                    {/* Name, lock status & written count */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="text-sm sm:text-base font-semibold text-ink truncate">
                          {player.name}
                          {isYou && (
                            <span className="font-normal text-gold-bright"> (You)</span>
                          )}
                        </p>
                        {boardStatus === 'rejected' ? (
                          <RejectedBoardStamp size="sm" />
                        ) : isLocked ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[11px] font-semibold text-gold-bright leading-none whitespace-nowrap shrink-0">
                            <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span>Locked</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-surface-muted border border-line-strong text-[11px] font-medium text-ink-subtle leading-none whitespace-nowrap shrink-0">
                            Draft
                          </span>
                        )}
                        {flagCount > 0 && (
                          <span
                            title={`${flagCount} ${flagCount === 1 ? 'prediction' : 'predictions'} flagged as possibly already happened`}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap shrink-0"
                          >
                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span>{flagCount} flagged</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-subtle font-tabular mt-0.5 truncate">
                        {written}/{squareCount} written
                        {pending > 0 && (
                          <span className="text-amber-ink"> · {pending} pending</span>
                        )}{' '}
                        · {isExpanded ? 'Hide board' : 'Tap to peek'}
                      </p>
                    </div>
                  </div>

                  {/* Mini square strip + score + chevron */}
                  <div className="flex items-center gap-3 sm:gap-5 shrink-0">
                    <div
                      className={`hidden sm:grid ${getProgressGridColsClass(squareCount)} gap-1 ${getMiniStripWidthClass(squareCount)}`}
                      aria-hidden="true"
                    >
                      {normalizedGuesses.map((g) => {
                        const sqStatus = getGuessStatus(g);
                        return (
                          <span
                            key={g.id}
                            className={`h-2 rounded-xs ${
                              sqStatus === 'confirmed'
                                ? 'bg-gold'
                                : sqStatus === 'pending'
                                  ? 'bg-amber-line'
                                  : g.text.trim().length > 0
                                    ? 'bg-line-strong'
                                    : 'bg-line'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <span
                      className={`font-mono text-xs sm:text-sm font-semibold font-tabular min-w-[4.5rem] sm:min-w-[5rem] text-right whitespace-nowrap ${
                        score === squareCount || isLeader
                          ? 'text-gold-bright'
                          : score > 0
                            ? 'text-ink'
                            : 'text-ink-subtle'
                      }`}
                    >
                      {score}/{squareCount} hit
                    </span>

                    <ChevronDown
                      className={`w-4 h-4 text-ink-subtle transition-transform duration-150 shrink-0 ${
                        isExpanded ? 'rotate-180 text-gold-bright' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {isExpanded && (
                  <div
                    id={panelId}
                    className="px-4 sm:px-6 pb-5 pt-1 bg-canvas/65 border-t border-line/80"
                  >
                    <div className={`pt-4 grid ${getBoardGridClass(squareCount)} gap-2.5 sm:gap-3.5`}>
                      {normalizedGuesses.map((guess, idx) => (
                        <BingoSquare
                          key={guess.id}
                          index={idx}
                          guess={guess}
                          readOnly
                          compact
                          className={getLastSquareSpanClass(idx, squareCount)}
                          factCheckFlag={player.factCheckFlags?.find(
                            (f) => f.squareId === guess.id,
                          )}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
