import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Flag,
  Loader2,
  MessageSquare,
  Paperclip,
  Reply,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  LIMITS,
  type BanterDraftQuote,
  type BanterMessage,
  type Dispute,
  type Player,
  type Room,
} from '../types/bingo';
import {
  deleteBanterMessage,
  postBanterMessage,
} from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildQuoteSnippet,
  formatRelativeTime,
  getGuessStatus,
  getRoomWallRevealState,
} from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';

interface BanterViewProps {
  room: Room;
  currentPlayer: Player;
  approvedPlayers: Player[];
  messages: BanterMessage[];
  loading: boolean;
  error: string | null;
  disputes: Dispute[];
  disputesLoading: boolean;
  disputesError: string | null;
  selectedDisputeId: string | null;
  onSelectDispute: (disputeId: string | null) => void;
  coordinatorUnlocked: boolean;
  draftQuote: BanterDraftQuote | null;
  onSetDraftQuote: (quote: BanterDraftQuote) => void;
  onClearDraftQuote: () => void;
  onCelebrate: (message: string) => void;
}

const DISPUTE_STARTERS = [
  'Questioning this claim — proof?',
  'Already happened?',
  'Not quite yet!',
  'Bold call!',
] as const;

export function BanterView({
  room,
  currentPlayer,
  approvedPlayers,
  messages,
  loading,
  error,
  disputes: _disputes,
  disputesLoading: _disputesLoading,
  disputesError: _disputesError,
  selectedDisputeId: _selectedDisputeId,
  onSelectDispute: _onSelectDispute,
  coordinatorUnlocked,
  draftQuote,
  onSetDraftQuote,
  onClearDraftQuote,
  onCelebrate: _onCelebrate,
}: BanterViewProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPlayerId, setPickerPlayerId] = useState<string>('all');
  const [replyTarget, setReplyTarget] = useState<BanterMessage | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef<number>(messages.length);

  // Refresh relative timestamps every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Focus composer when arriving from a Group Wall claim question or clicking Reply
  useEffect(() => {
    if (draftQuote || replyTarget) {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    }
  }, [draftQuote, replyTarget]);

  // Smoothly scroll to latest message when new messages arrive
  useEffect(() => {
    if (messages.length > prevCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
    prevCountRef.current = messages.length;
  }, [messages.length]);

  const avatarByPlayerId = useMemo(() => {
    const map = new Map<string, string | null>();
    map.set(currentPlayer.id, currentPlayer.photoUrl);
    for (const p of approvedPlayers) {
      map.set(p.id, p.photoUrl);
    }
    return map;
  }, [approvedPlayers, currentPlayer.id, currentPlayer.photoUrl]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await postBanterMessage(room.code, {
        type: draftQuote && !replyTarget ? 'dispute' : 'chat',
        authorName: currentPlayer.name,
        authorAvatar: currentPlayer.photoUrl,
        playerId: currentPlayer.id,
        text: cleaned,
        quoteText: draftQuote ? draftQuote.quoteText : null,
        replyToId: replyTarget ? replyTarget.id : null,
        replyToAuthor: replyTarget ? replyTarget.authorName : null,
      });
      setText('');
      if (draftQuote) {
        onClearDraftQuote();
      }
      if (replyTarget) {
        setReplyTarget(null);
      }
      window.setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 80);
    } catch (err) {
      setSendError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err),
      );
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (messageId: string) => {
    if (deletingId) return;
    setDeletingId(messageId);
    setSendError(null);
    try {
      await deleteBanterMessage(room.code, messageId);
      setConfirmDeleteId(null);
    } catch (err) {
      setSendError(formatFirestoreUserMessage(err));
    } finally {
      setDeletingId(null);
    }
  };


  const { wallRevealed } = useMemo(
    () => getRoomWallRevealState(room, approvedPlayers),
    [room, approvedPlayers],
  );

  const attachablePlayers = useMemo(() => {
    if (wallRevealed) {
      return approvedPlayers.filter((p) => p.guesses.some((g) => g.text.trim().length > 0));
    }
    if (currentPlayer.guesses.some((g) => g.text.trim().length > 0)) {
      return [currentPlayer];
    }
    return [];
  }, [wallRevealed, approvedPlayers, currentPlayer]);

  const attachableSquares = useMemo(() => {
    const sourcePlayers =
      pickerPlayerId === 'all'
        ? attachablePlayers
        : attachablePlayers.filter((p) => p.id === pickerPlayerId);
    const items: Array<{
      key: string;
      playerId: string;
      playerName: string;
      squareNumber: string;
      predictionText: string;
      isConfirmed: boolean;
    }> = [];
    for (const p of sourcePlayers) {
      p.guesses.forEach((g, idx) => {
        const clean = g.text.trim();
        if (!clean) return;
        items.push({
          key: `${p.id}:${g.id}`,
          playerId: p.id,
          playerName: p.name,
          squareNumber: String(idx + 1).padStart(2, '0'),
          predictionText: clean,
          isConfirmed: getGuessStatus(g) === 'confirmed',
        });
      });
    }
    return items;
  }, [attachablePlayers, pickerPlayerId]);

  const { topLevelMessages, repliesByParentId } = useMemo(() => {
    const idSet = new Set(messages.map((m) => m.id));
    const repliesMap = new Map<string, BanterMessage[]>();
    const roots: BanterMessage[] = [];
    for (const msg of messages) {
      const parentId = msg.replyToId;
      if (parentId && idSet.has(parentId) && msg.type !== 'system') {
        const list = repliesMap.get(parentId) ?? [];
        list.push(msg);
        repliesMap.set(parentId, list);
      } else {
        roots.push(msg);
      }
    }
    return { topLevelMessages: roots, repliesByParentId: repliesMap };
  }, [messages]);

  const remainingChars = LIMITS.MESSAGE_TEXT_MAX - text.length;
  const showCharCounter = text.length >= 210;

  return (
    <section
      aria-label="Banter"
      className="flex flex-col min-h-[calc(100vh-12rem)]"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 mb-4 border-b border-line">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-ink-subtle truncate mb-1">
            {room.name}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance">
            Banter
          </h1>
          <p className="text-xs sm:text-sm text-ink-muted mt-1">
            Open chat &amp; claim discussion — never freezes scoring
          </p>
        </div>
      </div>

      {/* Feed */}
      <div className="flex-1 flex flex-col gap-3 pb-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-bg border border-rose-line px-4 py-3 text-sm text-rose-accent"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading banter feed">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-14 rounded-2xl bg-surface/80 border border-line animate-pulse"
              />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="my-auto bg-surface/85 backdrop-blur-sm border border-line rounded-3xl px-6 py-14 text-center">
            <div className="w-11 h-11 rounded-full bg-surface-muted text-gold-bright flex items-center justify-center mx-auto mb-4">
              <MessageSquare className="w-5 h-5" aria-hidden="true" />
            </div>
            <p className="text-sm sm:text-base font-medium text-ink max-w-sm mx-auto leading-relaxed">
              No banter yet. First Bingo or hot take drops here!
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3" aria-live="polite">
            {topLevelMessages.map((msg) => {
              const createdMs = msg.createdAt ? msg.createdAt.toMillis() : null;
              const relTime = formatRelativeTime(createdMs, nowMs);
              const isMine =
                msg.type !== 'system' &&
                Boolean(msg.playerId) &&
                msg.playerId === currentPlayer.id;
              const resolvedAvatar =
                (msg.playerId && avatarByPlayerId.has(msg.playerId)
                  ? avatarByPlayerId.get(msg.playerId)
                  : null) ?? msg.authorAvatar;
              const isConfirmingDelete = confirmDeleteId === msg.id;
              const isDeletingThis = deletingId === msg.id;
              const threadReplies = repliesByParentId.get(msg.id) ?? [];

              if (msg.type === 'system') {
                const isBingoHit = msg.text.startsWith('🎉');
                const isRejectedBoard = msg.text.startsWith('↩');
                const systemStyle = isBingoHit
                  ? 'bg-pine-soft/85 border-pine-line text-pine-ink'
                  : isRejectedBoard
                    ? 'bg-rose-bg/75 border-rose-line/80 text-rose-accent'
                    : 'bg-surface/80 border-line-strong/80 text-ink-muted';

                return (
                  <li key={msg.id} className="flex flex-col items-center my-1">
                    <div
                      className={`max-w-[92%] sm:max-w-[80%] rounded-full border px-3.5 py-1.5 text-xs font-medium flex items-center gap-2 ${systemStyle}`}
                    >
                      <span className="leading-snug break-words text-center">{msg.text}</span>
                      <span className="font-mono text-[10px] opacity-70 whitespace-nowrap shrink-0">
                        {relTime}
                      </span>
                      {coordinatorUnlocked && (
                        <button
                          type="button"
                          onClick={() =>
                            isConfirmingDelete
                              ? void handleDelete(msg.id)
                              : setConfirmDeleteId(msg.id)
                          }
                          disabled={isDeletingThis}
                          aria-label={
                            isConfirmingDelete
                              ? 'Confirm delete notification'
                              : 'Delete notification'
                          }
                          title={isConfirmingDelete ? 'Tap again to delete' : 'Delete message'}
                          className={`p-0.5 rounded transition-colors shrink-0 ${
                            isConfirmingDelete
                              ? 'text-rose-accent font-semibold text-[10px] px-1'
                              : 'text-current opacity-45 hover:opacity-100 hover:text-rose-accent'
                          }`}
                        >
                          {isDeletingThis ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : isConfirmingDelete ? (
                            'Delete?'
                          ) : (
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
                  </li>
                );
              }

              const isDispute = msg.type === 'dispute';

              return (
                <li key={msg.id} className="flex flex-col gap-1.5">
                  <div
                    className={`flex items-end gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isMine && (
                      <div className="shrink-0 mb-0.5">
                        <PlayerAvatar
                          name={msg.authorName}
                          photoUrl={resolvedAvatar}
                          size="sm"
                        />
                      </div>
                    )}

                    <div
                      className={`max-w-[84%] sm:max-w-[72%] rounded-2xl border px-3.5 py-2.5 ${
                        isMine
                          ? 'bg-gold-soft/85 border-gold/55 rounded-br-md'
                          : isDispute
                            ? 'bg-surface/95 border-amber-line/75 rounded-bl-md'
                            : 'bg-surface/95 border-line rounded-bl-md'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2.5 mb-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-xs font-semibold truncate ${
                              isMine ? 'text-gold-bright' : 'text-ink'
                            }`}
                          >
                            {isMine ? 'You' : msg.authorName}
                          </span>
                          {isDispute && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-bg border border-amber-line/70 text-[10px] font-semibold text-amber-ink leading-none whitespace-nowrap shrink-0">
                              <Flag className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>Questioned</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-[10px] text-ink-subtle whitespace-nowrap">
                            {relTime}
                          </span>
                          {coordinatorUnlocked && (
                            isConfirmingDelete ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(msg.id)}
                                  disabled={isDeletingThis}
                                  className="px-1.5 py-0.5 rounded bg-rose-bg border border-rose-line text-[10px] font-semibold text-rose-accent hover:bg-rose-accent hover:text-canvas transition-colors"
                                >
                                  {isDeletingThis ? '...' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  aria-label="Cancel delete"
                                  className="p-0.5 rounded text-ink-subtle hover:text-ink"
                                >
                                  <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(msg.id)}
                                aria-label="Delete message"
                                title="Delete message"
                                className="p-0.5 rounded text-ink-subtle/70 hover:text-rose-accent transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      {msg.quoteText && (
                        <div className="mb-1.5 pl-2.5 pr-2 py-1.5 rounded-r-lg border-l-2 border-gold/80 bg-canvas/55 text-[11px] sm:text-xs text-ink-muted leading-snug break-words">
                          &ldquo;{msg.quoteText}&rdquo;
                        </div>
                      )}

                      <p className="text-sm text-ink leading-snug break-words whitespace-pre-wrap">
                        {msg.text}
                      </p>

                      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-ink-subtle">
                        <button
                          type="button"
                          onClick={() => {
                            onClearDraftQuote();
                            setReplyTarget(msg);
                          }}
                          className="inline-flex items-center gap-1 font-medium hover:text-gold-bright transition-colors"
                        >
                          <Reply className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>
                            {threadReplies.length > 0
                              ? `Reply (${threadReplies.length})`
                              : 'Reply'}
                          </span>
                        </button>
                        {isDispute && (
                          <span className="text-[10px] text-ink-subtle/80">
                            Open discussion · Scoring stays live
                          </span>
                        )}
                      </div>
                    </div>

                    {isMine && (
                      <div className="shrink-0 mb-0.5">
                        <PlayerAvatar
                          name={currentPlayer.name}
                          photoUrl={currentPlayer.photoUrl}
                          size="sm"
                        />
                      </div>
                    )}
                  </div>

                  {/* Nested reply thread */}
                  {threadReplies.length > 0 && (
                    <ul
                      aria-label={`Replies to ${msg.authorName}`}
                      className={`flex flex-col gap-1.5 ${
                        isMine
                          ? 'mr-9 pr-3 border-r-2 border-gold/35 items-end'
                          : 'ml-9 pl-3 border-l-2 border-line-strong items-start'
                      }`}
                    >
                      {threadReplies.map((reply) => {
                        const rCreatedMs = reply.createdAt ? reply.createdAt.toMillis() : null;
                        const rRelTime = formatRelativeTime(rCreatedMs, nowMs);
                        const rIsMine =
                          Boolean(reply.playerId) && reply.playerId === currentPlayer.id;
                        const rAvatar =
                          (reply.playerId && avatarByPlayerId.has(reply.playerId)
                            ? avatarByPlayerId.get(reply.playerId)
                            : null) ?? reply.authorAvatar;
                        const rConfirmDelete = confirmDeleteId === reply.id;
                        const rDeleting = deletingId === reply.id;

                        return (
                          <li
                            key={reply.id}
                            className={`max-w-[92%] sm:max-w-[78%] rounded-xl border px-3 py-2 flex items-start gap-2 ${
                              rIsMine
                                ? 'bg-gold-soft/55 border-gold/40'
                                : 'bg-surface/80 border-line'
                            }`}
                          >
                            <div className="shrink-0 mt-0.5">
                              <PlayerAvatar
                                name={reply.authorName}
                                photoUrl={rAvatar}
                                size="xs"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className={`text-[11px] font-semibold truncate ${rIsMine ? 'text-gold-bright' : 'text-ink'}`}>
                                  {rIsMine ? 'You' : reply.authorName}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="font-mono text-[10px] text-ink-subtle whitespace-nowrap">
                                    {rRelTime}
                                  </span>
                                  {coordinatorUnlocked && (
                                    rConfirmDelete ? (
                                      <button
                                        type="button"
                                        disabled={rDeleting}
                                        onClick={() => void handleDelete(reply.id)}
                                        className="px-1 py-0.5 rounded bg-rose-bg border border-rose-line text-[9px] font-semibold text-rose-accent"
                                      >
                                        {rDeleting ? '...' : 'Delete'}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(reply.id)}
                                        aria-label="Delete reply"
                                        className="p-0.5 text-ink-subtle/70 hover:text-rose-accent"
                                      >
                                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                                      </button>
                                    )
                                  )}
                                </div>
                              </div>
                              <p className="text-xs sm:text-sm text-ink leading-snug break-words whitespace-pre-wrap mt-0.5">
                                {reply.text}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Sticky bottom composer */}
      <div className="sticky bottom-0 z-20 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 pt-3 pb-4 bg-canvas/92 backdrop-blur-md border-t border-line/80">
        <div className="max-w-5xl mx-auto">
          {replyTarget && (
            <div className="mb-2.5 rounded-xl bg-surface-muted/85 border border-line-strong px-3 py-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-gold-bright">
                  <Reply className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Replying to {replyTarget.authorName}</span>
                </p>
                <p className="text-xs text-ink-muted truncate mt-0.5">
                  {replyTarget.quoteText ? `“${replyTarget.quoteText}” — ` : ''}
                  {replyTarget.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
                className="p-1 -m-1 rounded-lg text-ink-subtle hover:text-ink transition-colors shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {draftQuote && !replyTarget && (
            <div className="mb-2.5 rounded-xl bg-amber-bg/85 border border-amber-line/80 px-3 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-ink mb-0.5">
                    <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {draftQuote.isConfirmed
                        ? 'Questioning Bingo claim'
                        : 'Questioning prediction'}
                    </span>
                  </p>
                  <p className="text-xs text-ink-muted leading-snug break-words">
                    &ldquo;{draftQuote.quoteText}&rdquo;
                  </p>
                  <p className="text-[10px] text-amber-ink/80 mt-0.5">
                    Open group discussion only — scoring never freezes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClearDraftQuote}
                  aria-label="Remove quoted prediction"
                  className="p-1 -m-1 rounded-lg text-ink-subtle hover:text-ink transition-colors shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {DISPUTE_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => {
                      setText(starter);
                      inputRef.current?.focus();
                    }}
                    className="px-2 py-1 rounded-lg bg-canvas/70 border border-amber-line/60 text-[11px] font-medium text-amber-ink hover:border-gold hover:text-gold-bright transition-colors whitespace-nowrap"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          {sendError && (
            <p
              role="alert"
              className="mb-2 text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-lg px-3 py-1.5"
            >
              {sendError}
            </p>
          )}

          {pickerOpen && (
            <div className="mb-2.5 rounded-2xl bg-surface border border-line-strong p-3 space-y-2.5 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-gold shrink-0" aria-hidden="true" />
                  <span>Attach a square to discuss</span>
                </p>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  aria-label="Close square picker"
                  className="p-1 -m-1 rounded-lg text-ink-subtle hover:text-ink"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              {attachablePlayers.length === 0 ? (
                <p className="text-xs text-ink-subtle py-1">
                  {wallRevealed
                    ? 'No filled predictions to attach yet.'
                    : 'Other players’ squares unlock once boards are revealed.'}
                </p>
              ) : (
                <>
                  {attachablePlayers.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setPickerPlayerId('all')}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors ${
                          pickerPlayerId === 'all'
                            ? 'bg-gold text-gold-ink border-gold'
                            : 'bg-canvas border-line text-ink-muted hover:text-ink'
                        }`}
                      >
                        Everyone
                      </button>
                      {attachablePlayers.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPickerPlayerId(p.id)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors ${
                            pickerPlayerId === p.id
                              ? 'bg-gold text-gold-ink border-gold'
                              : 'bg-canvas border-line text-ink-muted hover:text-ink'
                          }`}
                        >
                          {p.id === currentPlayer.id ? 'You' : p.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <ul className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                    {attachableSquares.map((sq) => (
                      <li key={sq.key}>
                        <button
                          type="button"
                          onClick={() => {
                            onSetDraftQuote({
                              playerName: sq.playerName,
                              predictionText: sq.predictionText,
                              quoteText: buildQuoteSnippet(sq.playerName, sq.predictionText),
                              isConfirmed: sq.isConfirmed,
                            });
                            setPickerOpen(false);
                            window.setTimeout(() => inputRef.current?.focus(), 40);
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-canvas/85 border border-line hover:border-gold/70 text-left transition-colors"
                        >
                          <p className="text-[10px] font-semibold text-ink-subtle truncate">
                            {sq.playerName} · Square {sq.squareNumber}
                            {sq.isConfirmed ? ' · Bingo' : ''}
                          </p>
                          <p className="text-xs text-ink leading-snug line-clamp-2 break-words mt-0.5">
                            &ldquo;{sq.predictionText}&rdquo;
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          <form onSubmit={handleSend} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPickerOpen((prev) => !prev)}
              aria-label="Attach a player's square"
              aria-expanded={pickerOpen}
              title="Attach a square to discuss"
              className={`min-h-[46px] min-w-[46px] rounded-xl border transition-colors inline-flex items-center justify-center shrink-0 ${
                pickerOpen || draftQuote
                  ? 'bg-gold-soft border-gold/70 text-gold-bright'
                  : 'bg-surface border-line-strong text-ink-muted hover:text-gold-bright hover:border-gold/55'
              }`}
            >
              <Paperclip className="w-4 h-4" aria-hidden="true" />
            </button>
            <label htmlFor="banter-message-input" className="sr-only">
              Write a banter message
            </label>
            <input
              ref={inputRef}
              id="banter-message-input"
              type="text"
              maxLength={LIMITS.MESSAGE_TEXT_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                replyTarget
                  ? `Reply to ${replyTarget.authorName}...`
                  : draftQuote
                    ? 'Question this claim or share your take...'
                    : 'Drop some banter or question a claim...'
              }
              className="flex-1 min-w-0 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
            />
            <button
              type="submit"
              disabled={sending || text.trim().length === 0}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-4 h-4" aria-hidden="true" />
              )}
              <span>Send</span>
            </button>
          </form>

          {showCharCounter && (
            <p
              className={`mt-1 text-right font-mono text-[10px] font-tabular ${
                remainingChars <= 15 ? 'text-rose-accent' : 'text-ink-subtle'
              }`}
            >
              {remainingChars} left
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
