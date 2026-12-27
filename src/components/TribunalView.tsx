import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Gavel,
  Loader2,
  Scale,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  LIMITS,
  type Dispute,
  type DisputeMessage,
  type DisputeVoteChoice,
  type Player,
  type Room,
} from '../types/bingo';
import {
  adminOverrideDispute,
  castDisputeVote,
  deleteDisputeMessage,
  forceSquareReplacement,
  postDisputeMessage,
  resolveDisputeByVote,
  resolveEscalatedDispute,
  subscribeDisputeMessages,
} from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  computeTribunalQuorum,
  fireSquareConfetti,
  formatDeadlineRemaining,
  formatRelativeTime,
  getDisputeKindLabel,
  getDisputeOutcomeLabel,
  getDisputeVoteLabels,
  getGuessStatus,
  playStampChime,
  tallyDisputeVotes,
} from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';

interface TribunalViewProps {
  room: Room;
  currentPlayer: Player;
  approvedPlayers: Player[];
  disputes: Dispute[];
  loading: boolean;
  error: string | null;
  coordinatorUnlocked: boolean;
  selectedDisputeId: string | null;
  onSelectDispute: (disputeId: string | null) => void;
  onCelebrate: (message: string) => void;
}

export function TribunalView({
  room,
  currentPlayer,
  approvedPlayers,
  disputes,
  loading,
  error,
  coordinatorUnlocked,
  selectedDisputeId,
  onSelectDispute,
  onCelebrate,
}: TribunalViewProps) {
  const [showResolved, setShowResolved] = useState(false);

  const selectedDispute = useMemo(
    () => (selectedDisputeId ? disputes.find((d) => d.id === selectedDisputeId) ?? null : null),
    [disputes, selectedDisputeId],
  );

  // If the selected dispute was removed or missing once loaded, return to the list.
  useEffect(() => {
    if (selectedDisputeId && !loading && !selectedDispute) {
      onSelectDispute(null);
    }
  }, [selectedDisputeId, loading, selectedDispute, onSelectDispute]);

  const activeDisputes = useMemo(
    () =>
      disputes
        .filter((d) => d.status !== 'resolved')
        .sort((a, b) => {
          // Surface escalated 50/50 ties first
          if (a.status !== b.status) {
            return a.status === 'awaiting_captain' ? -1 : 1;
          }
          const aMs = a.createdAt ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
          const bMs = b.createdAt ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
          return bMs - aMs;
        }),
    [disputes],
  );

  const resolvedDisputes = useMemo(
    () =>
      disputes
        .filter((d) => d.status === 'resolved')
        .sort((a, b) => {
          const aMs = a.resolvedAt
            ? a.resolvedAt.toMillis()
            : a.createdAt
              ? a.createdAt.toMillis()
              : 0;
          const bMs = b.resolvedAt
            ? b.resolvedAt.toMillis()
            : b.createdAt
              ? b.createdAt.toMillis()
              : 0;
          return bMs - aMs;
        }),
    [disputes],
  );

  if (selectedDispute) {
    return (
      <DisputeDetailView
        room={room}
        dispute={selectedDispute}
        currentPlayer={currentPlayer}
        approvedPlayers={approvedPlayers}
        coordinatorUnlocked={coordinatorUnlocked}
        onBack={() => onSelectDispute(null)}
        onCelebrate={onCelebrate}
      />
    );
  }

  return (
    <section aria-label="Disputes Tribunal" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-line">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-ink-subtle truncate mb-1">{room.name}</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance flex items-center gap-2.5">
            <Gavel className="w-6 h-6 text-gold shrink-0" aria-hidden="true" />
            <span>Disputes Tribunal</span>
          </h1>
          <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-snug">
            Vote on challenged squares and captain referrals. Flag any revealed square on the Group
            Wall to open a case.
          </p>
        </div>
        {!loading && (
          <p className="text-xs text-ink-subtle font-tabular shrink-0">
            {activeDisputes.length} open · {resolvedDisputes.length} resolved
          </p>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-4 py-3"
        >
          {error}
        </p>
      )}

      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-6 h-6 text-gold animate-spin mb-3" aria-hidden="true" />
          <p className="text-sm text-ink-muted">Loading tribunal cases...</p>
        </div>
      ) : activeDisputes.length === 0 && resolvedDisputes.length === 0 ? (
        <div className="rounded-3xl bg-surface/85 border border-line px-6 py-14 text-center space-y-2.5">
          <Scale className="w-8 h-8 text-gold/70 mx-auto" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-ink">All peaceful in here</h2>
          <p className="text-sm text-ink-muted max-w-sm mx-auto leading-relaxed">
            No disputes have been raised yet. If a prediction looks dodgy or already happened, tap
            the flag icon on the Group Wall to bring it to the Tribunal.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Open & Escalated */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-subtle font-tabular">
              Open Cases ({activeDisputes.length})
            </h2>
            {activeDisputes.length === 0 ? (
              <p className="text-sm text-ink-subtle rounded-2xl bg-surface/65 border border-line px-4 py-4">
                No open disputes right now.
              </p>
            ) : (
              <ul className="space-y-3">
                {activeDisputes.map((dispute) => (
                  <DisputeSummaryCard
                    key={dispute.id}
                    dispute={dispute}
                    currentPlayerId={currentPlayer.id}
                    eligibleVoterCount={approvedPlayers.length}
                    roomQuorum={room.tribunalQuorum}
                    onOpen={() => onSelectDispute(dispute.id)}
                  />
                ))}
              </ul>
            )}
          </div>

          {/* Resolved (collapsed by default) */}
          {resolvedDisputes.length > 0 && (
            <div className="pt-2 border-t border-line/70 space-y-3">
              <button
                type="button"
                aria-expanded={showResolved}
                onClick={() => setShowResolved((prev) => !prev)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-surface/65 border border-line hover:border-line-strong text-left flex items-center justify-between gap-3 transition-colors"
              >
                <span className="text-sm font-semibold text-ink-muted font-tabular">
                  Resolved Cases ({resolvedDisputes.length})
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-ink-subtle transition-transform ${
                    showResolved ? 'rotate-180 text-gold-bright' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {showResolved && (
                <ul className="space-y-3">
                  {resolvedDisputes.map((dispute) => (
                    <DisputeSummaryCard
                      key={dispute.id}
                      dispute={dispute}
                      currentPlayerId={currentPlayer.id}
                      eligibleVoterCount={approvedPlayers.length}
                      roomQuorum={room.tribunalQuorum}
                      onOpen={() => onSelectDispute(dispute.id)}
                    />
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function DisputeSummaryCard({
  dispute,
  currentPlayerId,
  eligibleVoterCount,
  roomQuorum,
  onOpen,
}: {
  dispute: Dispute;
  currentPlayerId: string;
  eligibleVoterCount: number;
  roomQuorum?: number | null;
  onOpen: () => void;
}) {
  const { keepCount, removeCount, totalVotes } = tallyDisputeVotes(dispute.votes);
  const quorum = computeTribunalQuorum(eligibleVoterCount, dispute.quorumVotes ?? roomQuorum);
  const quorumMet = totalVotes >= quorum;
  const deadline = formatDeadlineRemaining(dispute.deadlineAt, Date.now());
  const voteLabels = getDisputeVoteLabels(dispute.kind);
  const myVote = dispute.votes[currentPlayerId];
  const isEscalated = dispute.status === 'awaiting_captain';
  const isResolved = dispute.status === 'resolved';
  const createdMs = dispute.createdAt ? dispute.createdAt.toMillis() : null;

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`w-full text-left rounded-2xl border p-4 sm:p-5 transition-colors space-y-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
          isEscalated
            ? 'bg-amber-bg/45 border-amber-line hover:border-gold'
            : isResolved
              ? 'bg-surface/65 border-line hover:border-line-strong'
              : 'bg-surface/95 border-line-strong hover:border-gold/70'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {isEscalated ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-bg border border-amber-line text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap">
                <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>50/50 · Escalated to Admin</span>
              </span>
            ) : isResolved ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-muted border border-line-strong text-[11px] font-semibold text-ink-muted leading-none whitespace-nowrap">
                <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{getDisputeOutcomeLabel(dispute.outcome)}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold-soft/75 border border-gold/55 text-[11px] font-semibold text-gold-bright leading-none whitespace-nowrap">
                <Gavel className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Open</span>
              </span>
            )}
            <span className="px-2 py-0.5 rounded-md bg-canvas border border-line text-[11px] font-medium text-ink-muted leading-none whitespace-nowrap">
              {getDisputeKindLabel(dispute.kind)}
            </span>
            {!isResolved && deadline && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium leading-none whitespace-nowrap font-tabular ${
                  deadline.expired
                    ? 'bg-rose-bg border-rose-line text-rose-accent'
                    : 'bg-canvas border-line text-ink-muted'
                }`}
              >
                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{deadline.label}</span>
              </span>
            )}
          </div>
          <span className="text-[11px] text-ink-subtle whitespace-nowrap">
            {formatRelativeTime(createdMs)}
          </span>
        </div>

        <div className="min-w-0 space-y-1">
          <p className="text-xs text-ink-subtle truncate">
            {dispute.source === 'captain_referral'
              ? 'Admin referral on '
              : `Raised by ${dispute.raisedByName} on `}
            <span className="font-semibold text-ink">{dispute.targetPlayerName}</span>
            {' · Square '}
            {String(dispute.squareIndex + 1).padStart(2, '0')}
          </p>
          <p className="text-sm sm:text-base font-semibold text-ink leading-snug line-clamp-2 break-words">
            &ldquo;{dispute.predictionText}&rdquo;
          </p>
          <p className="text-xs text-ink-muted line-clamp-1 break-words">{dispute.reason}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-tabular">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ink-muted font-medium">
              {keepCount} {voteLabels.keep} · {removeCount} {voteLabels.remove}
            </span>
            {!isResolved && (
              <span
                className={`text-[11px] font-medium ${
                  quorumMet ? 'text-pine-ink' : 'text-ink-subtle'
                }`}
              >
                {quorumMet
                  ? `Quorum met (${totalVotes}/${quorum})`
                  : `${totalVotes}/${quorum} for quorum`}
              </span>
            )}
          </div>
          {!isResolved && (
            <span
              className={
                myVote
                  ? 'text-pine-ink font-medium inline-flex items-center gap-1'
                  : 'text-gold-bright font-semibold'
              }
            >
              {myVote ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Voted {voteLabels[myVote]}</span>
                </>
              ) : (
                <span>Tap to vote &amp; discuss →</span>
              )}
            </span>
          )}
        </div>
      </button>
    </li>
  );
}

export function DisputeDetailView({
  room,
  dispute,
  currentPlayer,
  approvedPlayers,
  coordinatorUnlocked,
  onBack,
  onCelebrate,
  backLabel = 'All Disputes',
}: {
  room: Room;
  dispute: Dispute;
  currentPlayer: Player;
  approvedPlayers: Player[];
  coordinatorUnlocked: boolean;
  onBack: () => void;
  onCelebrate: (message: string) => void;
  backLabel?: string;
}) {
  const [voting, setVoting] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [confirmResolveOpen, setConfirmResolveOpen] = useState(false);
  const [overridePanelOpen, setOverridePanelOpen] = useState(false);
  const [overrideNote, setOverrideNote] = useState('');
  const [confirmForceReplaceOpen, setConfirmForceReplaceOpen] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [messages, setMessages] = useState<DisputeMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [chatText, setChatText] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setMessagesLoading(true);
    setMessagesError(null);
    return subscribeDisputeMessages(
      room.code,
      dispute.id,
      (items) => {
        setMessages(items);
        setMessagesLoading(false);
      },
      (err) => {
        setMessagesError(formatFirestoreUserMessage(err));
        setMessagesLoading(false);
      },
    );
  }, [room.code, dispute.id]);

  useEffect(() => {
    if (messages.length > prevMsgCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length]);

  useEffect(() => {
    setConfirmResolveOpen(false);
    setOverridePanelOpen(false);
    setOverrideNote('');
    setResolveError(null);
    setVoteError(null);
  }, [dispute.id, dispute.status]);

  const avatarByPlayerId = useMemo(() => {
    const map = new Map<string, string | null>();
    map.set(currentPlayer.id, currentPlayer.photoUrl);
    for (const p of approvedPlayers) {
      map.set(p.id, p.photoUrl);
    }
    return map;
  }, [approvedPlayers, currentPlayer.id, currentPlayer.photoUrl]);

  const voteLabels = getDisputeVoteLabels(dispute.kind);
  const { keepCount, removeCount, totalVotes } = tallyDisputeVotes(dispute.votes);
  const quorum = computeTribunalQuorum(
    approvedPlayers.length,
    dispute.quorumVotes ?? room.tribunalQuorum,
  );
  const quorumMet = totalVotes >= quorum;
  const deadlineInfo = formatDeadlineRemaining(dispute.deadlineAt, nowMs);
  const myVote = dispute.votes[currentPlayer.id] ?? null;
  const keepPercent = totalVotes > 0 ? Math.round((keepCount / totalVotes) * 100) : 50;
  const canVote = dispute.status === 'open' && currentPlayer.status === 'approved';
  const isTie = keepCount === removeCount;

  const previewOutcomeText = useMemo(() => {
    if (dispute.source === 'captain_referral') {
      if (keepCount > removeCount) {
        return `Majority voted Grant (${keepCount}–${removeCount}). This will automatically grant the Bingo.`;
      }
      if (isTie) {
        return `50/50 split (${keepCount}–${removeCount}). Admin referrals grant the Bingo on a tie.`;
      }
      return `Majority voted Reject (${keepCount}–${removeCount}). This will reject the claim and send the square back to open.`;
    }
    if (isTie) {
      return `50/50 split (${keepCount}–${removeCount}). Closing now will escalate this dispute to the Admin Panel for your final tie-breaker.`;
    }
    if (keepCount > removeCount) {
      return `Majority voted ${voteLabels.keep} (${keepCount}–${removeCount}). Dispute dismissed — square stays intact.`;
    }
    if (dispute.kind === 'granted_bingo_challenge') {
      return `Majority voted ${voteLabels.remove} (${keepCount}–${removeCount}). This will remove the granted Bingo claim.`;
    }
    return `Majority voted ${voteLabels.remove} (${keepCount}–${removeCount}). This will unlock the board and clear the square for replacement.`;
  }, [dispute.source, dispute.kind, keepCount, removeCount, isTie, voteLabels]);

  const handleVote = async (choice: DisputeVoteChoice) => {
    if (!canVote || voting || myVote === choice) return;
    setVoting(true);
    setVoteError(null);
    try {
      await castDisputeVote(room.code, dispute.id, currentPlayer.id, choice);
    } catch (err) {
      setVoteError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err),
      );
    } finally {
      setVoting(false);
    }
  };

  const handleResolveByVote = async () => {
    if (resolving || !coordinatorUnlocked || dispute.status !== 'open') return;
    setResolving(true);
    setResolveError(null);
    try {
      const result = await resolveDisputeByVote(room.code, dispute, currentPlayer.name);
      setConfirmResolveOpen(false);
      if (result.status === 'awaiting_captain') {
        onCelebrate('50/50 tie — escalated to Admin Panel for final call.');
      } else if (result.outcome === 'granted') {
        fireSquareConfetti();
        playStampChime(false);
        onCelebrate(`Tribunal granted ${dispute.targetPlayerName}'s Bingo!`);
      } else {
        onCelebrate(`Tribunal resolved: ${getDisputeOutcomeLabel(result.outcome)}.`);
      }
    } catch (err) {
      setResolveError(formatFirestoreUserMessage(err));
    } finally {
      setResolving(false);
    }
  };

  const handleCaptainTieBreak = async (decision: 'keep' | 'remove') => {
    if (resolving || !coordinatorUnlocked || dispute.status !== 'awaiting_captain') return;
    setResolving(true);
    setResolveError(null);
    try {
      const outcome = await resolveEscalatedDispute(
        room.code,
        dispute,
        decision,
        currentPlayer.name,
      );
      onCelebrate(`Tie-breaker complete: ${getDisputeOutcomeLabel(outcome)}.`);
    } catch (err) {
      setResolveError(formatFirestoreUserMessage(err));
    } finally {
      setResolving(false);
    }
  };

  const handleAdminOverride = async (decision: 'keep' | 'remove') => {
    if (resolving || !coordinatorUnlocked || dispute.status !== 'open') return;
    setResolving(true);
    setResolveError(null);
    try {
      const outcome = await adminOverrideDispute(
        room.code,
        dispute,
        decision,
        currentPlayer.name,
        overrideNote.trim() || undefined,
      );
      setOverridePanelOpen(false);
      setOverrideNote('');
      if (outcome === 'granted') {
        fireSquareConfetti();
        playStampChime(false);
      }
      onCelebrate(`Admin ruling: ${getDisputeOutcomeLabel(outcome)}.`);
    } catch (err) {
      setResolveError(formatFirestoreUserMessage(err));
    } finally {
      setResolving(false);
    }
  };

  const targetPlayerObj = useMemo(
    () => approvedPlayers.find((p) => p.id === dispute.targetPlayerId) ?? null,
    [approvedPlayers, dispute.targetPlayerId],
  );
  const targetSquareStatus = targetPlayerObj
    ? getGuessStatus(targetPlayerObj.guesses[dispute.squareIndex])
    : null;
  const canForceReplaceFromResolved =
    coordinatorUnlocked &&
    dispute.source === 'player_dispute' &&
    dispute.status === 'resolved' &&
    targetPlayerObj !== null &&
    targetSquareStatus !== null &&
    targetSquareStatus !== 'replacement_required' &&
    targetSquareStatus !== 'replacement_pending';

  const handleForceReplaceFromResolved = async () => {
    if (!targetPlayerObj || resolving) return;
    setResolving(true);
    setResolveError(null);
    try {
      await forceSquareReplacement(
        room.code,
        targetPlayerObj,
        dispute.squareIndex,
        `Removed by Group Admin / Disputes Tribunal — please submit a replacement ${room.seasonYear ?? 2027} prediction.`,
      );
      setConfirmForceReplaceOpen(false);
      onCelebrate(
        `Square cleared — ${targetPlayerObj.name} must submit a replacement prediction.`,
      );
    } catch (err) {
      setResolveError(formatFirestoreUserMessage(err));
    } finally {
      setResolving(false);
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = chatText.trim();
    if (!cleaned || sending) return;
    setSending(true);
    setMessagesError(null);
    try {
      await postDisputeMessage(room.code, dispute.id, {
        authorName: currentPlayer.name,
        authorAvatar: currentPlayer.photoUrl,
        playerId: currentPlayer.id,
        text: cleaned,
      });
      setChatText('');
      window.setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
    } catch (err) {
      setMessagesError(formatFirestoreUserMessage(err));
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (deletingId) return;
    setDeletingId(messageId);
    setMessagesError(null);
    try {
      await deleteDisputeMessage(room.code, dispute.id, messageId);
    } catch (err) {
      setMessagesError(formatFirestoreUserMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const removeTieBreakLabel =
    dispute.kind === 'granted_bingo_challenge'
      ? 'Remove Bingo Claim'
      : 'Delete & Force Replacement';

  return (
    <section aria-label="Dispute details" className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[38px] -ml-1.5 px-2 inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-gold-bright transition-colors rounded-lg"
      >
        <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{backLabel}</span>
      </button>

      {/* Header card */}
      <div className="rounded-3xl bg-surface/95 border border-line-strong p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-gold-soft/75 border border-gold/55 text-[11px] font-semibold text-gold-bright leading-none whitespace-nowrap">
            <Gavel className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{getDisputeKindLabel(dispute.kind)}</span>
          </span>
          <span className="px-2.5 py-1 rounded-md bg-canvas border border-line text-[11px] font-medium text-ink-muted leading-none whitespace-nowrap">
            {dispute.source === 'captain_referral' ? 'Admin Referral' : 'Player Dispute'}
          </span>
          {dispute.status === 'open' && deadlineInfo && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold leading-none whitespace-nowrap font-tabular ${
                deadlineInfo.expired
                  ? 'bg-rose-bg border-rose-line text-rose-accent'
                  : 'bg-canvas border-line-strong text-ink-muted'
              }`}
            >
              <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{deadlineInfo.label}</span>
            </span>
          )}
          {dispute.status === 'awaiting_captain' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-bg border border-amber-line text-[11px] font-semibold text-amber-ink leading-none whitespace-nowrap">
              <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Awaiting Admin Tie-Breaker</span>
            </span>
          )}
          {dispute.status === 'resolved' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-pine-soft/75 border border-pine-line text-[11px] font-semibold text-pine-ink leading-none whitespace-nowrap">
              <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{getDisputeOutcomeLabel(dispute.outcome)}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <PlayerAvatar
            name={dispute.raisedByName}
            photoUrl={
              (dispute.raisedByPlayerId ? avatarByPlayerId.get(dispute.raisedByPlayerId) : null) ??
              dispute.raisedByAvatar
            }
            size="sm"
          />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm text-ink-muted">
              Raised by <span className="font-semibold text-ink">{dispute.raisedByName}</span>
            </p>
            <p className="text-[11px] text-ink-subtle">
              Target: <span className="font-medium text-ink-muted">{dispute.targetPlayerName}</span>{' '}
              · Square {String(dispute.squareIndex + 1).padStart(2, '0')} ·{' '}
              {formatRelativeTime(dispute.createdAt ? dispute.createdAt.toMillis() : null, nowMs)}
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-canvas/85 border border-line px-4 py-3 space-y-1.5">
          <p className="text-base sm:text-lg font-semibold text-ink leading-snug break-words">
            &ldquo;{dispute.predictionText}&rdquo;
          </p>
          <p className="text-xs sm:text-sm text-ink-muted leading-relaxed break-words">
            <span className="font-semibold text-ink-subtle">Reason: </span>
            {dispute.reason}
          </p>
        </div>

        {(dispute.status === 'resolved' || dispute.status === 'awaiting_captain') &&
          dispute.resolutionNote && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm leading-snug ${
                dispute.status === 'awaiting_captain'
                  ? 'bg-amber-bg/75 border-amber-line text-amber-ink'
                  : 'bg-pine-soft/45 border-pine-line text-pine-ink'
              }`}
            >
              {dispute.resolutionNote}
            </div>
          )}
      </div>

      {/* Vote System */}
      <div className="rounded-3xl bg-surface/95 border border-line p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-ink">Group Vote</h2>
            {dispute.status === 'open' && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold font-tabular ${
                  quorumMet
                    ? 'bg-pine-soft/80 border-pine-line text-pine-ink'
                    : deadlineInfo?.expired
                      ? 'bg-amber-bg border-amber-line text-amber-ink'
                      : 'bg-canvas border-line text-ink-subtle'
                }`}
              >
                {quorumMet ? (
                  <>
                    <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Quorum reached ({totalVotes}/{quorum})</span>
                  </>
                ) : deadlineInfo?.expired ? (
                  <span>Deadline passed ({totalVotes}/{quorum})</span>
                ) : (
                  <span>{totalVotes}/{quorum} votes for quorum</span>
                )}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm font-semibold text-ink-muted font-tabular">
            {keepCount} {voteLabels.keep} · {removeCount} {voteLabels.remove}
          </p>
        </div>

        {/* Live tally bar */}
        <div
          aria-hidden="true"
          className="h-2.5 w-full rounded-full bg-canvas border border-line overflow-hidden flex"
        >
          {totalVotes === 0 ? (
            <div className="w-full bg-surface-muted" />
          ) : (
            <>
              <div
                style={{ width: `${keepPercent}%` }}
                className="h-full bg-gold transition-all duration-300"
              />
              <div
                style={{ width: `${100 - keepPercent}%` }}
                className="h-full bg-rose-accent/80 transition-all duration-300"
              />
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!canVote || voting}
            onClick={() => void handleVote('keep')}
            className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed ${
              myVote === 'keep'
                ? 'bg-gold text-gold-ink border-gold'
                : 'bg-canvas border-line-strong text-ink hover:border-gold/70 hover:text-gold-bright'
            }`}
          >
            {myVote === 'keep' && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
            <span>{voteLabels.keep}</span>
            <span className="font-tabular opacity-80">({keepCount})</span>
          </button>

          <button
            type="button"
            disabled={!canVote || voting}
            onClick={() => void handleVote('remove')}
            className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed ${
              myVote === 'remove'
                ? 'bg-rose-accent text-canvas border-rose-accent'
                : 'bg-canvas border-line-strong text-ink hover:border-rose-line hover:text-rose-accent'
            }`}
          >
            {myVote === 'remove' && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
            <span>{voteLabels.remove}</span>
            <span className="font-tabular opacity-80">({removeCount})</span>
          </button>
        </div>

        <p className="text-xs text-ink-subtle leading-snug">
          {quorumMet
            ? `Quorum reached (${totalVotes}/${quorum}) — ready to close without waiting on everyone. `
            : `Needs ${quorum} ${quorum === 1 ? 'vote' : 'votes'} for quorum (${totalVotes}/${quorum} cast) — no need to wait for 100% turnout. `}
          {dispute.source === 'captain_referral'
            ? 'Majority decides; a 50/50 split grants the claim.'
            : 'Majority decides; a 50/50 split escalates to the Group Admin.'}
          {currentPlayer.status !== 'approved' &&
            ' (Only approved players can cast a vote.)'}
        </p>

        {voteError && (
          <p
            role="alert"
            className="text-xs sm:text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
          >
            {voteError}
          </p>
        )}

        {/* Admin / Co-admin Resolution & Override Controls */}
        {coordinatorUnlocked && dispute.status === 'open' && (
          <div className="pt-4 border-t border-line space-y-2.5">
            {confirmResolveOpen ? (
              <div
                role="alert"
                className="rounded-xl bg-amber-bg/70 border border-amber-line p-3.5 space-y-3"
              >
                <p className="text-xs sm:text-sm text-amber-ink leading-snug">
                  {previewOutcomeText}
                </p>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => setConfirmResolveOpen(false)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => void handleResolveByVote()}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {resolving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>Confirm &amp; Close</span>
                  </button>
                </div>
              </div>
            ) : overridePanelOpen ? (
              <div
                role="alert"
                className="rounded-xl bg-surface-muted/85 border border-line-strong p-3.5 space-y-3"
              >
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-semibold text-ink flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
                    <span>Close &amp; Rule Now (Admin Override)</span>
                  </p>
                  <p className="text-xs text-ink-subtle leading-snug">
                    Resolve this case immediately without waiting for more votes.
                  </p>
                </div>
                <input
                  type="text"
                  maxLength={LIMITS.DISPUTE_RESOLUTION_NOTE_MAX - 60}
                  value={overrideNote}
                  onChange={(e) => setOverrideNote(e.target.value)}
                  placeholder="Optional short ruling note..."
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-canvas border border-line-strong text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => void handleAdminOverride('keep')}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                  >
                    {resolving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>Rule: {voteLabels.keep}</span>
                  </button>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => void handleAdminOverride('remove')}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-rose-bg border border-rose-line text-rose-accent text-xs font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                  >
                    {resolving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>Rule: {voteLabels.remove}</span>
                  </button>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => {
                      setOverridePanelOpen(false);
                      setOverrideNote('');
                    }}
                    className="px-3 py-1 rounded-lg text-xs text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResolveOpen(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-surface-muted border border-gold/55 text-gold-bright text-xs sm:text-sm font-semibold hover:bg-gold hover:text-gold-ink transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{quorumMet ? 'Close by Vote (Quorum Met)' : 'Close by Vote'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOverridePanelOpen(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-canvas border border-line-strong text-ink text-xs sm:text-sm font-semibold hover:border-gold/60 hover:text-gold-bright transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Close &amp; Rule Now</span>
                </button>
              </div>
            )}
          </div>
        )}

        {coordinatorUnlocked && dispute.status === 'awaiting_captain' && (
          <div className="pt-4 border-t border-line space-y-3">
            <p className="text-xs sm:text-sm font-semibold text-amber-ink flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Admin Final Tie-Breaker</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={resolving}
                onClick={() => void handleCaptainTieBreak('keep')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {resolving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Keep As Is</span>
              </button>
              <button
                type="button"
                disabled={resolving}
                onClick={() => void handleCaptainTieBreak('remove')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-bg border border-rose-line text-rose-accent text-xs sm:text-sm font-semibold hover:bg-rose-accent hover:text-canvas disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {resolving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>{removeTieBreakLabel}</span>
              </button>
            </div>
          </div>
        )}

        {canForceReplaceFromResolved && (
          <div className="pt-4 border-t border-line space-y-3">
            {confirmForceReplaceOpen ? (
              <div
                role="alert"
                className="rounded-xl bg-rose-bg/75 border border-rose-line p-3.5 space-y-3"
              >
                <p className="text-xs sm:text-sm text-rose-accent leading-snug">
                  Clear {dispute.targetPlayerName}&apos;s square{' '}
                  {String(dispute.squareIndex + 1).padStart(2, '0')} and require a replacement? The
                  rest of their board stays locked.
                </p>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => setConfirmForceReplaceOpen(false)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() => void handleForceReplaceFromResolved()}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-rose-accent text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {resolving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>Confirm Delete &amp; Replace</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmForceReplaceOpen(true)}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-rose-bg/85 border border-rose-line text-rose-accent text-xs sm:text-sm font-semibold hover:bg-rose-accent hover:text-canvas transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Delete &amp; Force Replacement</span>
              </button>
            )}
          </div>
        )}

        {resolveError && (
          <p
            role="alert"
            className="text-xs sm:text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
          >
            {resolveError}
          </p>
        )}
      </div>

      {/* Dedicated Mini-Chat */}
      <div className="rounded-3xl bg-surface/95 border border-line p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink">Tribunal Discussion</h2>
          <span className="text-xs text-ink-subtle font-tabular">
            {messages.length} {messages.length === 1 ? 'note' : 'notes'}
          </span>
        </div>

        {messagesError && (
          <p
            role="alert"
            className="text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3 py-2"
          >
            {messagesError}
          </p>
        )}

        <div className="max-h-80 overflow-y-auto space-y-3 pr-1">
          {messagesLoading ? (
            <div className="py-6 flex items-center justify-center text-xs text-ink-subtle gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-gold" aria-hidden="true" />
              <span>Loading discussion...</span>
            </div>
          ) : messages.length === 0 ? (
            <p className="text-xs sm:text-sm text-ink-subtle py-4 text-center">
              No comments yet — make your case below.
            </p>
          ) : (
            messages.map((msg) => {
              const isOwn = msg.playerId === currentPlayer.id;
              const canDelete = isOwn || coordinatorUnlocked;
              const avatar =
                (msg.playerId ? avatarByPlayerId.get(msg.playerId) : null) ?? msg.authorAvatar;
              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 ${isOwn ? 'flex-row-reverse' : ''}`}
                >
                  <PlayerAvatar name={msg.authorName} photoUrl={avatar} size="xs" />
                  <div
                    className={`max-w-[82%] min-w-0 rounded-2xl px-3.5 py-2 border ${
                      isOwn
                        ? 'bg-gold-soft/40 border-gold/45 text-ink'
                        : 'bg-canvas/85 border-line text-ink'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-[11px] font-semibold text-ink-muted truncate">
                        {msg.authorName}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] text-ink-subtle">
                          {formatRelativeTime(msg.createdAt ? msg.createdAt.toMillis() : null, nowMs)}
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            disabled={deletingId === msg.id}
                            onClick={() => void handleDeleteMessage(msg.id)}
                            aria-label="Delete comment"
                            className="text-ink-subtle hover:text-rose-accent disabled:opacity-40"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs sm:text-sm leading-snug break-words">{msg.text}</p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={(e) => void handleSendMessage(e)} className="flex items-center gap-2 pt-2 border-t border-line">
          <input
            type="text"
            maxLength={LIMITS.MESSAGE_TEXT_MAX}
            value={chatText}
            onChange={(e) => setChatText(e.target.value.slice(0, LIMITS.MESSAGE_TEXT_MAX))}
            placeholder="Add your thoughts to this dispute..."
            aria-label="Message in dispute thread"
            className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-canvas border border-line-strong text-xs sm:text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
          />
          <button
            type="submit"
            disabled={sending || !chatText.trim()}
            aria-label="Send message"
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </section>
  );
}
