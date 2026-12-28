import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Crown,
  Loader2,
  Lock,
  Medal,
  RotateCcw,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Player, Room } from '../types/bingo';
import { approvePlayerBoard, unconfirmPlayerBoardApproval } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  copyToClipboard,
  countCrossedOff,
  countPendingSquares,
  countWritten,
  formatFinishAt,
  getBoardGridClass,
  getGuessStatus,
  getLastSquareSpanClass,
  getMiniStripWidthClass,
  getPlayerBoardStage,
  getProgressGridColsClass,
  getRoomWallRevealState,
  hasFinishAtPassed,
  isActiveViceCaptain,
  isCoordinatorPlayer,
  normalizeGuessesForCount,
  normalizeSeasonYear,
  normalizeSquareCount,
  resolveOriginalCaptainId,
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
  coordinatorUnlocked?: boolean;
  onCelebrate?: (message: string) => void;
  onDisputeSquare?: (target: {
    playerName: string;
    predictionText: string;
    isConfirmed: boolean;
  }) => void;
  onFlagDispute?: (target: {
    targetPlayerId: string;
    targetPlayerName: string;
    squareIndex: number;
    squareId: string;
    predictionText: string;
    isConfirmed: boolean;
  }) => void;
  onReviewPlayerBoard?: (playerId: string) => void;
}

function formatOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function formatBingoCount(count: number): string {
  return count === 1 ? '1 Bingo' : `${count} Bingos`;
}

function formatLeaderNames(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

export function GroupWallView({
  room,
  approvedPlayers,
  loading,
  currentPlayerId,
  currentPlayerPending,
  coordinatorUnlocked = false,
  onCelebrate,
  onDisputeSquare,
  onFlagDispute,
  onReviewPlayerBoard,
}: GroupWallViewProps) {
  const squareCount = normalizeSquareCount(room.squareCount);
  const seasonYear = normalizeSeasonYear(room.seasonYear);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [boardActionBusyId, setBoardActionBusyId] = useState<string | null>(null);
  const [boardActionError, setBoardActionError] = useState<string | null>(null);

  const rows = useMemo(() => {
    const prepared = approvedPlayers
      .map((player) => {
        const normalizedGuesses = normalizeGuessesForCount(player.guesses, squareCount);
        return {
          player,
          normalizedGuesses,
          score: countCrossedOff(normalizedGuesses),
          pending: countPendingSquares(normalizedGuesses),
          written: countWritten(normalizedGuesses),
        };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.written !== a.written) return b.written - a.written;
        return a.player.name.localeCompare(b.player.name, undefined, { sensitivity: 'base' });
      });

    const scoreCounts = new Map<number, number>();
    for (const item of prepared) {
      scoreCounts.set(item.score, (scoreCounts.get(item.score) ?? 0) + 1);
    }

    let previousScore = -1;
    let previousRank = 1;
    return prepared.map((item, index) => {
      const rank = item.score === previousScore ? previousRank : index + 1;
      previousScore = item.score;
      previousRank = rank;
      const isTied = (scoreCounts.get(item.score) ?? 0) > 1;
      return {
        ...item,
        rank,
        isTied,
      };
    });
  }, [approvedPlayers, squareCount]);

  const isCaptainOrActiveVice = useMemo(() => {
    if (coordinatorUnlocked) return true;
    if (!currentPlayerId) return false;
    if (isActiveViceCaptain(room, currentPlayerId)) return true;
    const originalCaptainId = resolveOriginalCaptainId(room, approvedPlayers);
    if (originalCaptainId && currentPlayerId === originalCaptainId) return true;
    return approvedPlayers.some((p) => p.id === currentPlayerId && isCoordinatorPlayer(p));
  }, [coordinatorUnlocked, currentPlayerId, room, approvedPlayers]);

  const wallReveal = useMemo(
    () => getRoomWallRevealState(room, approvedPlayers),
    [room, approvedPlayers],
  );
  const { totalApprovedPlayers, approvedCount, submittedCount, wallRevealed } = wallReveal;

  const isAdminInspectableBoard = (player: Player): boolean => {
    const stage = getPlayerBoardStage(player, squareCount).stage;
    return stage === 'submitted' || stage === 'approved' || stage === 'rejected';
  };

  const canInspectRow = (player: Player): boolean => {
    if (wallRevealed) return true;
    if (player.id === currentPlayerId) return true;
    if (isCaptainOrActiveVice && isAdminInspectableBoard(player)) {
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (wallRevealed) return;
    setExpandedIds((prev) => {
      const next: Record<string, boolean> = {};
      for (const r of rows) {
        if (!prev[r.player.id]) continue;
        const isSelf = r.player.id === currentPlayerId;
        const canCaptainView = isCaptainOrActiveVice && isAdminInspectableBoard(r.player);
        if (isSelf || canCaptainView) {
          next[r.player.id] = true;
        }
      }
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [wallRevealed, currentPlayerId, isCaptainOrActiveVice, rows, squareCount]);

  const inspectableRows = rows.filter((r) => canInspectRow(r.player));
  const allExpanded =
    inspectableRows.length > 0 && inspectableRows.every((r) => Boolean(expandedIds[r.player.id]));

  const togglePlayer = (player: Player) => {
    if (!canInspectRow(player)) return;
    setExpandedIds((prev) => ({ ...prev, [player.id]: !prev[player.id] }));
  };

  const toggleAll = () => {
    if (inspectableRows.length === 0) return;
    if (allExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      inspectableRows.forEach((r) => {
        next[r.player.id] = true;
      });
      setExpandedIds(next);
    }
  };

  const handleBoardApprovalToggle = async (player: Player, approve: boolean) => {
    setBoardActionBusyId(player.id);
    setBoardActionError(null);
    try {
      if (approve) {
        await approvePlayerBoard(room.code, player.id, player.name, player.guesses);
        onCelebrate?.(`Approved ${player.name}'s board!`);
      } else {
        await unconfirmPlayerBoardApproval(room.code, player.id, player.name);
        onCelebrate?.(`Moved ${player.name}'s board back to Awaiting review.`);
      }
    } catch (err) {
      setBoardActionError(formatFirestoreUserMessage(err));
    } finally {
      setBoardActionBusyId(null);
    }
  };

  const handleCopyInvite = async () => {
    const ok = await copyToClipboard(buildInviteUrl(room.code));
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2200);
    }
  };

  const totalBingos = rows.reduce((sum, r) => sum + r.score, 0);
  const topScore = rows.length > 0 ? rows[0].score : 0;
  const leaders = topScore > 0 ? rows.filter((r) => r.score === topScore) : [];
  const leaderNames = formatLeaderNames(leaders.map((l) => l.player.name));
  const formattedFinish = formatFinishAt(room.finishAt, seasonYear);
  const finishPassed = hasFinishAtPassed(room.finishAt, seasonYear);
  const isOfficialFinal = Boolean(room.gameFinalised);

  return (
    <section aria-label="Group wall and leaderboard">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 mb-5 border-b border-line">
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
              {rows.length} {rows.length === 1 ? 'approved player' : 'approved players'} ·{' '}
              {totalBingos} {totalBingos === 1 ? 'bingo hit' : 'bingos hit'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {rows.length > 0 &&
            (wallRevealed || (isCaptainOrActiveVice && inspectableRows.length > 0) ? (
              <button
                type="button"
                onClick={toggleAll}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium text-ink-muted hover:text-gold-bright hover:bg-surface-muted transition-colors whitespace-nowrap"
              >
                {allExpanded
                  ? 'Collapse all'
                  : wallRevealed
                    ? 'Peek all boards'
                    : 'Expand submitted'}
              </button>
            ) : (
              <span
                aria-disabled="true"
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-surface-muted/60 border border-line text-ink-subtle text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap select-none"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Unlocks when everyone is approved</span>
              </span>
            ))}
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

      {/* Top Leader / Official 2027 Champion Banner */}
      {!loading && rows.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className={`mb-5 rounded-2xl border px-4 py-3.5 sm:px-5 sm:py-4 flex items-center gap-3.5 transition-colors ${
            isOfficialFinal && leaders.length > 0
              ? 'bg-gradient-to-r from-gold-soft via-surface-elevated to-gold-soft border-gold/80 shadow-md'
              : leaders.length > 0
                ? 'bg-surface/95 border-gold/55'
                : 'bg-surface/85 border-line'
          }`}
        >
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              isOfficialFinal && leaders.length > 0
                ? 'bg-gold text-gold-ink border-gold-bright/80'
                : leaders.length > 0
                  ? 'bg-gold-soft text-gold-bright border-gold/55'
                  : 'bg-surface-muted text-ink-subtle border-line-strong'
            }`}
            aria-hidden="true"
          >
            {isOfficialFinal && leaders.length > 0 ? (
              <Trophy className="w-5 h-5" />
            ) : leaders.length > 0 ? (
              <Crown className="w-5 h-5" />
            ) : (
              <Trophy className="w-5 h-5 opacity-75" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            {isOfficialFinal ? (
              leaders.length > 0 ? (
                <>
                  <p className="text-sm sm:text-base font-bold text-gold-bright leading-snug break-words">
                    {leaders.length > 1
                      ? `🏆 ${seasonYear} Co-Champions: ${leaderNames} (${formatBingoCount(topScore)})`
                      : `🏆 ${seasonYear} Champion: ${leaderNames} (${formatBingoCount(topScore)})`}
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5 font-tabular">
                    Official final standings · Agreed finish: {formattedFinish}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm sm:text-base font-semibold text-ink leading-snug">
                    No bingos hit — {seasonYear} wrapped up level
                  </p>
                  <p className="text-xs text-ink-subtle mt-0.5 font-tabular">
                    Official final · Agreed finish: {formattedFinish}
                  </p>
                </>
              )
            ) : leaders.length === 0 ? (
              <>
                <p className="text-sm sm:text-base font-semibold text-ink leading-snug">
                  {finishPassed
                    ? 'No bingos yet — awaiting Admin confirmation to close'
                    : 'No bingos yet — game is live'}
                </p>
                <p className="text-xs text-ink-subtle mt-0.5 font-tabular">
                  Agreed finish: {formattedFinish} · 1 granted bingo = 1 point
                </p>
              </>
            ) : leaders.length > 1 ? (
              <>
                <p className="text-sm sm:text-base font-bold text-ink leading-snug break-words font-tabular">
                  <span className="text-gold-bright">Tied for 1st:</span> {leaderNames} ·{' '}
                  <span className="text-gold-bright">{formatBingoCount(topScore)}</span>
                </p>
                <p className="text-xs text-ink-muted mt-0.5 font-tabular">
                  Agreed finish: {formattedFinish}
                  {finishPassed ? ' · Awaiting Admin confirmation to crown winner' : ''}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm sm:text-base font-bold text-ink leading-snug break-words font-tabular">
                  <span className="text-gold-bright">Current Leader:</span> {leaderNames} ·{' '}
                  <span className="text-gold-bright">{formatBingoCount(topScore)}</span>
                </p>
                <p className="text-xs text-ink-muted mt-0.5 font-tabular">
                  Agreed finish: {formattedFinish}
                  {finishPassed ? ' · Awaiting Admin confirmation to crown winner' : ''}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Sealed Group Wall banner (Captain / active Vice Captain see inspection notice instead) */}
      {!loading && rows.length > 0 && !wallRevealed && (
        isCaptainOrActiveVice ? (
          <div
            role="status"
            className="mb-5 rounded-2xl bg-surface/90 border border-gold/45 px-4 py-3 sm:px-5 sm:py-3.5 flex items-start sm:items-center gap-3 text-xs sm:text-sm text-ink-muted"
          >
            <UserCheck className="w-4 h-4 text-gold-bright shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <p className="leading-snug font-tabular">
              <span className="font-semibold text-ink">
                Admin view · {approvedCount}/{totalApprovedPlayers} approved ({submittedCount} submitted)
              </span>{' '}
              — tap any submitted or approved card to inspect. Other players stay sealed until every card is approved.
            </p>
          </div>
        ) : (
          <div
            role="status"
            className="mb-5 rounded-2xl bg-surface/90 border border-line-strong px-4 py-3 sm:px-5 sm:py-3.5 flex items-start sm:items-center gap-3 text-xs sm:text-sm text-ink-muted"
          >
            <Lock className="w-4 h-4 text-gold-bright shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <p className="leading-snug font-tabular">
              <span className="font-semibold text-ink">
                Predictions sealed until everyone is approved ({approvedCount}/{totalApprovedPlayers}{' '}
                approved)
              </span>{' '}
              — you can still view your own predictions anytime.
            </p>
          </div>
        )
      )}

      {boardActionError && (
        <p
          role="alert"
          className="mb-4 text-xs sm:text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
        >
          {boardActionError}
        </p>
      )}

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
              ? 'Once the Group Admin approves your request, approved boards will appear here ranked by bingos.'
              : 'Share the invite link and approve requests in the Group Admin panel to fill the wall.'}
          </p>
        </div>
      ) : (
        <div className="bg-surface/92 backdrop-blur-sm border border-line rounded-2xl divide-y divide-line overflow-hidden">
          {rows.map(({ player, normalizedGuesses, score, pending, rank, isTied, written }) => {
            const isExpanded = Boolean(expandedIds[player.id]);
            const isYou = player.id === currentPlayerId;
            const stageInfo = getPlayerBoardStage(player, squareCount);
            const isSubmittedApprovedOrRejected =
              stageInfo.stage === 'submitted' ||
              stageInfo.stage === 'approved' ||
              stageInfo.stage === 'rejected';
            const canCaptainInspect = isCaptainOrActiveVice && isSubmittedApprovedOrRejected;
            const isSealedRow = !wallRevealed && !isYou && !canCaptainInspect;
            const hasAnyHits = topScore > 0;
            const isFirst = hasAnyHits && rank === 1;
            const isSecond = hasAnyHits && rank === 2 && score > 0;
            const isThird = hasAnyHits && rank === 3 && score > 0;
            const rankLabel = `${isTied ? '=' : ''}${formatOrdinal(rank)}`;
            const flagCount = player.factCheckFlags?.length ?? 0;
            const panelId = `player-board-${player.id}`;
            const isActionBusy = boardActionBusyId === player.id;

            return (
              <div key={player.id}>
                <button
                  type="button"
                  disabled={isSealedRow}
                  onClick={() => togglePlayer(player)}
                  aria-expanded={isSealedRow ? undefined : isExpanded}
                  aria-controls={isSealedRow ? undefined : panelId}
                  className={`w-full min-h-[78px] px-3.5 sm:px-6 py-3.5 text-left flex items-center justify-between gap-2.5 sm:gap-4 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold ${
                    isSealedRow
                      ? 'cursor-default opacity-95'
                      : isFirst
                        ? 'bg-gold-soft/35 hover:bg-gold-soft/55'
                        : 'hover:bg-surface-elevated/80'
                  }`}
                >
                  <div className="flex items-center gap-2.5 sm:gap-4 min-w-0 flex-1">
                    {/* Rank badge */}
                    <div className="w-11 sm:w-12 shrink-0 flex items-center justify-center">
                      {isFirst ? (
                        <span
                          aria-label={isTied ? 'Tied for 1st place' : '1st place'}
                          className="inline-flex flex-col items-center justify-center w-11 py-1 rounded-xl bg-gold-soft border border-gold/75 text-gold-bright leading-none gap-0.5"
                        >
                          <Crown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="font-mono text-[10px] font-bold font-tabular">
                            {rankLabel}
                          </span>
                        </span>
                      ) : isSecond ? (
                        <span
                          aria-label={isTied ? 'Tied for 2nd place' : '2nd place'}
                          className="inline-flex flex-col items-center justify-center w-11 py-1 rounded-xl bg-surface-muted border border-slate-300/50 text-slate-200 leading-none gap-0.5"
                        >
                          <Medal className="w-3.5 h-3.5 shrink-0 text-slate-200" aria-hidden="true" />
                          <span className="font-mono text-[10px] font-bold font-tabular">
                            {rankLabel}
                          </span>
                        </span>
                      ) : isThird ? (
                        <span
                          aria-label={isTied ? 'Tied for 3rd place' : '3rd place'}
                          className="inline-flex flex-col items-center justify-center w-11 py-1 rounded-xl bg-amber-bg/70 border border-amber-600/65 text-amber-300 leading-none gap-0.5"
                        >
                          <Medal className="w-3.5 h-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                          <span className="font-mono text-[10px] font-bold font-tabular">
                            {rankLabel}
                          </span>
                        </span>
                      ) : hasAnyHits ? (
                        <span
                          aria-label={
                            isTied
                              ? `Tied for ${formatOrdinal(rank)} place`
                              : `${formatOrdinal(rank)} place`
                          }
                          className="font-mono text-xs font-semibold text-ink-subtle font-tabular"
                        >
                          {rankLabel}
                        </span>
                      ) : (
                        <span
                          aria-label="No bingos hit yet"
                          className="font-mono text-sm font-medium text-ink-subtle/70"
                        >
                          —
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
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                        <p className="text-sm sm:text-base font-semibold text-ink truncate max-w-full">
                          {player.name}
                          {isYou && (
                            <span className="font-normal text-gold-bright"> (You)</span>
                          )}
                        </p>
                        {isActiveViceCaptain(room, player.id) && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-pine-soft/75 border border-pine-line text-[11px] font-semibold text-pine-ink leading-none whitespace-nowrap shrink-0">
                            <UserCheck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span>Co-admin</span>
                          </span>
                        )}
                        {stageInfo.stage === 'rejected' ? (
                          <RejectedBoardStamp size="sm" />
                        ) : stageInfo.stage === 'approved' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/55 text-[11px] font-semibold text-gold-bright leading-none whitespace-nowrap shrink-0">
                            <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span>{stageInfo.label}</span>
                          </span>
                        ) : stageInfo.stage === 'submitted' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap shrink-0">
                            <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            <span>{stageInfo.label}</span>
                          </span>
                        ) : stageInfo.stage === 'ready_to_submit' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-pine-soft/80 border border-pine-line text-[11px] font-semibold text-pine-ink leading-none whitespace-nowrap shrink-0">
                            <span>{stageInfo.label}</span>
                          </span>
                        ) : stageInfo.stage === 'draft' ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-surface-muted border border-line-strong text-[11px] font-medium text-ink-muted leading-none whitespace-nowrap shrink-0 font-tabular">
                            {stageInfo.label}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-surface-muted/60 border border-line text-[11px] font-medium text-ink-subtle leading-none whitespace-nowrap shrink-0">
                            {stageInfo.label}
                          </span>
                        )}
                        {!isSealedRow && flagCount > 0 && (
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
                        {!isSealedRow && pending > 0 && (
                          <span className="text-amber-ink"> · {pending} pending</span>
                        )}
                        {!isSealedRow && (
                          <>
                            {' '}
                            ·{' '}
                            {isExpanded
                              ? 'Hide board'
                              : canCaptainInspect && stageInfo.stage === 'submitted'
                                ? 'Tap to review'
                                : 'Tap to peek'}
                          </>
                        )}
                      </p>
                      {isSealedRow && !isCaptainOrActiveVice && (
                        <p className="text-[11px] text-ink-subtle/90 font-tabular mt-1 leading-snug">
                          🔒 Predictions sealed until everyone is approved ({approvedCount}/
                          {totalApprovedPlayers} approved)
                        </p>
                      )}
                      {isSealedRow && isCaptainOrActiveVice && (
                        <p className="text-[11px] text-ink-subtle/80 font-tabular mt-1 leading-snug">
                          Not submitted yet — unlocks once they tap Submit
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Mini square strip + Bingo score + chevron */}
                  <div className="flex items-center gap-2.5 sm:gap-5 shrink-0">
                    <div
                      className={`hidden md:grid ${getProgressGridColsClass(squareCount)} gap-1 ${getMiniStripWidthClass(squareCount)}`}
                      aria-hidden="true"
                    >
                      {normalizedGuesses.map((g) => {
                        const sqStatus = getGuessStatus(g);
                        return (
                          <span
                            key={g.id}
                            className={`h-2 rounded-xs ${
                              isSealedRow
                                ? g.text.trim().length > 0
                                  ? 'bg-line-strong'
                                  : 'bg-line'
                                : sqStatus === 'confirmed'
                                  ? 'bg-gold'
                                  : sqStatus === 'replacement_required'
                                    ? 'bg-amber-400'
                                    : sqStatus === 'pending' || sqStatus === 'replacement_pending'
                                      ? 'bg-amber-line'
                                      : g.text.trim().length > 0
                                        ? 'bg-line-strong'
                                        : 'bg-line'
                            }`}
                          />
                        );
                      })}
                    </div>

                    <div className="text-right min-w-[4.6rem] sm:min-w-[5.25rem]">
                      <p
                        className={`text-sm sm:text-base font-bold font-tabular leading-tight whitespace-nowrap ${
                          score === squareCount || isFirst
                            ? 'text-gold-bright'
                            : score > 0
                              ? 'text-ink'
                              : 'text-ink-subtle'
                        }`}
                      >
                        {formatBingoCount(score)}
                      </p>
                      <p className="font-mono text-[11px] text-ink-subtle font-tabular leading-tight mt-0.5 whitespace-nowrap">
                        {score}/{squareCount} hit
                      </p>
                    </div>

                    {isSealedRow ? (
                      <Lock
                        className="w-4 h-4 text-ink-subtle/70 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        className={`w-4 h-4 text-ink-subtle transition-transform duration-150 shrink-0 ${
                          isExpanded ? 'rotate-180 text-gold-bright' : ''
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </button>

                {isExpanded && !isSealedRow && (
                  <div
                    id={panelId}
                    className="px-4 sm:px-6 pb-5 pt-2 bg-canvas/65 border-t border-line/80"
                  >
                    {isCaptainOrActiveVice && isSubmittedApprovedOrRejected && (
                      <div className="mt-2 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface/85 border border-line px-3.5 py-2.5">
                        <p className="text-xs font-medium text-ink-muted">
                          {stageInfo.stage === 'approved' ? (
                            <span className="text-gold-bright font-semibold">
                              Approved by Group Admin
                            </span>
                          ) : stageInfo.stage === 'rejected' ? (
                            <span className="text-rose-accent font-semibold">
                              Rejected · Tap Review squares to amend
                            </span>
                          ) : (
                            <span className="text-amber-ink font-semibold">
                              Submitted · Awaiting review
                            </span>
                          )}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {onReviewPlayerBoard && (
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => onReviewPlayerBoard(player.id)}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-surface-muted border border-line-strong text-ink text-xs font-semibold hover:border-gold/60 hover:text-gold-bright disabled:opacity-55 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <span>Review squares</span>
                            </button>
                          )}
                          {stageInfo.stage === 'approved' ? (
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => void handleBoardApprovalToggle(player, false)}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-surface-muted border border-amber-line text-amber-ink text-xs font-semibold hover:bg-amber-bg disabled:opacity-55 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              {isActionBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>Unconfirm Approval</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => void handleBoardApprovalToggle(player, true)}
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-55 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              {isActionBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                              ) : (
                                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>Approve Board</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    <div className={`${isCaptainOrActiveVice && isSubmittedApprovedOrRejected ? 'pt-1' : 'pt-3'} grid ${getBoardGridClass(squareCount)} gap-2.5 sm:gap-3.5`}>
                      {normalizedGuesses.map((guess, idx) => (
                        <BingoSquare
                          key={guess.id}
                          index={idx}
                          guess={guess}
                          readOnly
                          compact
                          seasonYear={seasonYear}
                          className={getLastSquareSpanClass(idx, squareCount)}
                          factCheckFlag={player.factCheckFlags?.find(
                            (f) => f.squareId === guess.id,
                          )}
                          onBanter={
                            wallRevealed && onDisputeSquare && guess.text.trim().length > 0
                              ? () =>
                                  onDisputeSquare({
                                    playerName: player.name,
                                    predictionText: guess.text.trim(),
                                    isConfirmed: getGuessStatus(guess) === 'confirmed',
                                  })
                              : undefined
                          }
                          onFlagDispute={
                            wallRevealed && onFlagDispute && guess.text.trim().length > 0
                              ? () =>
                                  onFlagDispute({
                                    targetPlayerId: player.id,
                                    targetPlayerName: player.name,
                                    squareIndex: idx,
                                    squareId: guess.id,
                                    predictionText: guess.text.trim(),
                                    isConfirmed: getGuessStatus(guess) === 'confirmed',
                                  })
                              : undefined
                          }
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
