import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Copy,
  Lightbulb,
  Loader2,
  Lock,
  Pencil,
  Save,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  LIMITS,
  type FactCheckFlag,
  type Guess,
  type LiveSquareWarning,
  type Player,
  type ProfileDraft,
  type RecentGroup,
  type Room,
} from '../types/bingo';
import {
  approveSquareReplacement,
  askAdminAboutFlaggedSquare,
  confirmBingoSquare,
  removePlayer,
  replyToQueriedSquare,
  resubmitRejectedSquare,
  returnSquareToOpen,
  savePlayerFactCheckFlags,
  submitPlayerBoard,
  submitSquareClaim,
  submitSquareReplacement,
  type PossibleHitWithContext,
  updatePlayerGuesses,
  withdrawSquareClaim,
} from '../lib/bingoService';
import { checkSinglePredictionLive, runAutomatedSubmissionCheck } from '../lib/factCheck';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  clearLocalDraft,
  copyToClipboard,
  countCrossedOff,
  countPendingSquares,
  countReplacementPending,
  countReplacementRequired,
  countWritten,
  findSelfDuplicateAgainstIndex,
  findSelfDuplicateMap,
  fireFullCardConfetti,
  fireSquareConfetti,
  getBoardGridClass,
  getGuessReviewStatus,
  getGuessStatus,
  getLastSquareSpanClass,
  getPlayerBoardStage,
  getPlayerBoardStatus,
  getProgressGridColsClass,
  hasSelectiveRejectedSquares,
  isCoordinatorPlayer,
  isValidEmail,
  normalizeGuessesForCount,
  normalizeSeasonYear,
  normalizeSquareCount,
  playStampChime,
  readLocalDraft,
  summarizeBoardReview,
  type SelfDuplicateConflict,
  type UnseenBingoSummary,
  writeLocalDraft,
} from '../lib/utils';
import { BingoSquare } from './BingoSquare';
import { CopyFromGroupModal } from './CopyFromGroupModal';
import { FactCheckWarningModal } from './FactCheckWarningModal';
import { IdeasDrawer } from './IdeasDrawer';
import { NewBingoTag } from './NewBingoTag';
import { PlayerAvatar } from './PlayerAvatar';
import { PossibleBingoBanner } from './PossibleBingoBanner';
import { ProfilePhotoPicker } from './ProfilePhotoPicker';
import { RejectedBoardStamp } from './RejectedBoardStamp';
import { SquareClaimModal } from './SquareClaimModal';

export type BoardWelcomeMode = 'none' | 'created' | 'joined';

interface BoardViewProps {
  room: Room;
  player: Player;
  peerPredictions?: string[];
  recentGroups: RecentGroup[];
  welcomeMode: BoardWelcomeMode;
  restoredNotice: string | null;
  coordinatorUnlocked: boolean;
  onDismissRestored: () => void;
  onDismissWelcome: () => void;
  onOpenProfile: () => void;
  onOpenCoordinator: () => void;
  onWithdrawn: () => void;
  onRestoreCoordinator: () => Promise<void>;
  onUpdateProfileAndReapply: (draft: ProfileDraft) => Promise<void>;
  onCelebrate: (message: string) => void;
  onGoHome: () => void;
  unseenBingo?: UnseenBingoSummary | null;
  onDismissUnseenBingo?: () => void;
  possibleHits?: PossibleHitWithContext[];
  onClaimPossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
  onSnoozePossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
  onDismissPossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
}

export function BoardView({
  room,
  player,
  peerPredictions = [],
  recentGroups,
  welcomeMode,
  restoredNotice,
  coordinatorUnlocked,
  onDismissRestored,
  onDismissWelcome,
  onOpenProfile,
  onOpenCoordinator,
  onWithdrawn,
  onRestoreCoordinator,
  onUpdateProfileAndReapply,
  onCelebrate,
  onGoHome,
  unseenBingo = null,
  onDismissUnseenBingo,
  possibleHits = [],
  onClaimPossibleHit,
  onSnoozePossibleHit,
  onDismissPossibleHit,
}: BoardViewProps) {
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [checkingFacts, setCheckingFacts] = useState(false);
  const [factCheckFlags, setFactCheckFlags] = useState<FactCheckFlag[]>([]);
  const [liveWarnings, setLiveWarnings] = useState<Record<string, LiveSquareWarning>>({});
  const [flashingWarningIds, setFlashingWarningIds] = useState<Record<string, boolean>>({});
  const [factWarningOpen, setFactWarningOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submittingBoard, setSubmittingBoard] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [claimSquareIndex, setClaimSquareIndex] = useState<number | null>(null);
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [replacementDrafts, setReplacementDrafts] = useState<Record<number, string>>({});
  const [replacementBusyIndex, setReplacementBusyIndex] = useState<number | null>(null);
  const squareCount = normalizeSquareCount(room.squareCount);
  const seasonYear = normalizeSeasonYear(room.seasonYear);
  const boardStatus = getPlayerBoardStatus(player);
  const isBoardRejected = boardStatus === 'rejected';
  const selectiveReject = isBoardRejected && hasSelectiveRejectedSquares(player);
  const isBoardFrozen = player.boardLocked || room.locked;
  const baseServerGuesses = normalizeGuessesForCount(player.guesses, squareCount);
  const reviewSummary = selectiveReject ? summarizeBoardReview(baseServerGuesses) : null;
  const serverTextsKey = baseServerGuesses.map((g) => g.text).join('\u0000');

  const [ideasOpen, setIdeasOpen] = useState(false);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [draftTexts, setDraftTexts] = useState<string[]>(() => {
    const serverTexts = baseServerGuesses.map((g) => g.text);
    if (isBoardFrozen) return serverTexts;
    const saved = readLocalDraft(room.code, player.id, squareCount);
    return saved ?? serverTexts;
  });
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved'>(() => {
    if (isBoardFrozen) return 'idle';
    const saved = readLocalDraft(room.code, player.id, squareCount);
    if (!saved) return 'idle';
    const serverTexts = baseServerGuesses.map((g) => g.text);
    const hasDiff = serverTexts.some((srv, idx) => (saved[idx] ?? '').trim() !== srv.trim());
    return hasDiff ? 'saving' : 'saved';
  });
  const [justStampedIndex, setJustStampedIndex] = useState<number | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Rejected re-apply inline form state
  const [editingReapply, setEditingReapply] = useState(false);
  const [reapplyName, setReapplyName] = useState(player.name);
  const [reapplyEmail, setReapplyEmail] = useState(player.email);
  const [reapplyPhoto, setReapplyPhoto] = useState<string | null>(player.photoUrl);
  const [processingReapplyPhoto, setProcessingReapplyPhoto] = useState(false);
  const [reapplyPhotoError, setReapplyPhotoError] = useState<string | null>(null);
  const [reapplying, setReapplying] = useState(false);

  // Direct Admin query reply modal state
  const [replySquareIndex, setReplySquareIndex] = useState<number | null>(null);
  const [replyTextDraft, setReplyTextDraft] = useState('');
  const [replyNoteDraft, setReplyNoteDraft] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

  // Soft automated-check "Ask Admin" escape hatch modal state
  const [askAdminSquareIndex, setAskAdminSquareIndex] = useState<number | null>(null);
  const [askAdminNoteDraft, setAskAdminNoteDraft] = useState('');
  const [askAdminSubmitting, setAskAdminSubmitting] = useState(false);
  const [askAdminError, setAskAdminError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const prevPlayerIdRef = useRef(player.id);
  const prevRoomCodeRef = useRef(room.code);
  const prevBoardStatusRef = useRef(boardStatus);
  const prevServerTextsRef = useRef<string[]>(baseServerGuesses.map((g) => g.text));
  const draftTextsRef = useRef<string[]>(draftTexts);
  const baseServerGuessesRef = useRef<Guess[]>(baseServerGuesses);
  const isBoardFrozenRef = useRef<boolean>(isBoardFrozen);
  const roomCodeRef = useRef<string>(room.code);
  const playerIdRef = useRef<string>(player.id);
  const debounceTimerRef = useRef<number | null>(null);
  const lastSavedKeyRef = useRef<string>(baseServerGuesses.map((g) => g.text.trim()).join('\u0000'));
  const savingInFlightRef = useRef<boolean>(false);
  const lastClaimButtonRef = useRef<HTMLElement | null>(null);
  const peerPredictionsRef = useRef<string[]>(peerPredictions);
  const lastCheckedTextBySquareRef = useRef<Record<string, string>>({});
  const flashWarningTimerRef = useRef<number | null>(null);
  const replacementDraftsRef = useRef<Record<number, string>>(replacementDrafts);

  draftTextsRef.current = draftTexts;
  baseServerGuessesRef.current = baseServerGuesses;
  isBoardFrozenRef.current = isBoardFrozen;
  roomCodeRef.current = room.code;
  playerIdRef.current = player.id;
  peerPredictionsRef.current = peerPredictions;
  replacementDraftsRef.current = replacementDrafts;

  const isCoordinator = isCoordinatorPlayer(player);
  const canDirectConfirm = isCoordinator || coordinatorUnlocked;
  const isAdminBoardAutoApproved =
    isCoordinator ||
    Boolean(room.creatorUserId && player.userId && player.userId === room.creatorUserId);
  const otherSavedGroups = recentGroups.filter(
    (g) => g.roomCode !== room.code && Boolean(g.playerId),
  );

  const selectiveRejectRef = useRef<boolean>(selectiveReject);
  selectiveRejectRef.current = selectiveReject;

  const buildSanitizedGuessesFrom = useCallback((serverGuesses: Guess[], texts: string[]): Guess[] => {
    return serverGuesses.map((g, i) => {
      const rvStatus = getGuessReviewStatus(g);
      if (selectiveRejectRef.current && (rvStatus === 'approved' || rvStatus === 'tribunal')) {
        return g;
      }
      const text = (texts[i] ?? g.text).trim().slice(0, LIMITS.GUESS_TEXT_MAX);
      const cleared = text.length === 0;
      if (!cleared) {
        return { ...g, text };
      }
      return {
        ...g,
        text,
        crossedOff: false,
        crossedDate: null,
        status: 'open',
        claimedAt: null,
        confirmedAt: null,
        proofNote: null,
        captainNote: null,
      };
    });
  }, []);

  const clearPendingDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const flushDraftToFirestore = useCallback(async () => {
    clearPendingDebounce();
    if (isBoardFrozenRef.current) return;
    if (savingInFlightRef.current) return;

    const targetRoomCode = roomCodeRef.current;
    const targetPlayerId = playerIdRef.current;
    const currentTexts = draftTextsRef.current;
    const serverGuesses = baseServerGuessesRef.current;
    const nextGuesses = buildSanitizedGuessesFrom(serverGuesses, currentTexts);
    const nextKey = nextGuesses.map((g) => g.text).join('\u0000');
    const serverKey = serverGuesses.map((g) => g.text.trim()).join('\u0000');

    if (nextKey === serverKey && nextKey === lastSavedKeyRef.current) {
      if (isMountedRef.current) {
        setAutoSaveStatus((prev) => (prev === 'saving' ? 'saved' : prev));
      }
      return;
    }
    if (nextKey === lastSavedKeyRef.current) {
      if (isMountedRef.current) {
        setAutoSaveStatus('saved');
      }
      return;
    }

    savingInFlightRef.current = true;
    if (isMountedRef.current) {
      setSavingDraft(true);
      setAutoSaveStatus('saving');
    }

    try {
      await updatePlayerGuesses(targetRoomCode, targetPlayerId, nextGuesses);
      lastSavedKeyRef.current = nextKey;
      prevServerTextsRef.current = nextGuesses.map((g) => g.text);
      if (isMountedRef.current) {
        const currentKey = draftTextsRef.current
          .map((t) => t.trim().slice(0, LIMITS.GUESS_TEXT_MAX))
          .join('\u0000');
        setAutoSaveStatus(currentKey === nextKey ? 'saved' : 'saving');
        setError(null);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setAutoSaveStatus('idle');
        setError(formatFirestoreUserMessage(err));
      }
    } finally {
      savingInFlightRef.current = false;
      if (isMountedRef.current) {
        setSavingDraft(false);
      }
      // If user kept typing while the write was in flight, schedule one more flush
      if (!isBoardFrozenRef.current) {
        const latestKey = draftTextsRef.current
          .map((t) => t.trim().slice(0, LIMITS.GUESS_TEXT_MAX))
          .join('\u0000');
        if (latestKey !== lastSavedKeyRef.current && debounceTimerRef.current === null) {
          debounceTimerRef.current = window.setTimeout(() => {
            void flushDraftToFirestore();
          }, 800);
        }
      }
    }
  }, [buildSanitizedGuessesFrom, clearPendingDebounce]);

  const scheduleDraftAutoSave = useCallback(
    (nextTexts: string[]) => {
      if (isBoardFrozenRef.current) return;
      writeLocalDraft(roomCodeRef.current, playerIdRef.current, nextTexts);
      setAutoSaveStatus('saving');
      clearPendingDebounce();
      debounceTimerRef.current = window.setTimeout(() => {
        void flushDraftToFirestore();
      }, 800);
    },
    [clearPendingDebounce, flushDraftToFirestore],
  );

  // Track mount lifecycle and flush pending changes on unmount / tab switch / page hide
  useEffect(() => {
    isMountedRef.current = true;
    const handleVisibilityOrUnload = () => {
      if (document.visibilityState === 'hidden') {
        void flushDraftToFirestore();
      }
    };
    const handleBeforeUnload = () => {
      void flushDraftToFirestore();
    };
    document.addEventListener('visibilitychange', handleVisibilityOrUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      isMountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibilityOrUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      void flushDraftToFirestore();
    };
  }, [flushDraftToFirestore]);

  useEffect(() => {
    setConfirmWithdraw(false);
    if (!editingReapply) {
      setReapplyName(player.name);
      setReapplyEmail(player.email);
      setReapplyPhoto(player.photoUrl);
    }
  }, [player.id, player.status, player.name, player.email, player.photoUrl, editingReapply]);

  useEffect(() => {
    const serverTexts = serverTextsKey.split('\u0000');
    const serverTrimmedKey = serverTexts.map((t) => t.trim()).join('\u0000');
    const switchedIdentity =
      prevPlayerIdRef.current !== player.id || prevRoomCodeRef.current !== room.code;
    const justRejectedByCaptain =
      prevBoardStatusRef.current !== 'rejected' && boardStatus === 'rejected';
    const prevServer = prevServerTextsRef.current;

    if (isBoardFrozen) {
      clearPendingDebounce();
      clearLocalDraft(room.code, player.id);
      setDraftTexts(serverTexts);
      lastSavedKeyRef.current = serverTrimmedKey;
      setAutoSaveStatus('idle');
      setConfirmSubmitOpen(false);
      setFactWarningOpen(false);
      setFactCheckFlags([]);
      const hasAnyReplacementRequired = baseServerGuesses.some(
        (g) => getGuessStatus(g) === 'replacement_required',
      );
      if (!hasAnyReplacementRequired) {
        setLiveWarnings({});
        setFlashingWarningIds({});
        lastCheckedTextBySquareRef.current = {};
      }
      setSubmitError(null);
    } else if (justRejectedByCaptain) {
      clearPendingDebounce();
      clearLocalDraft(room.code, player.id);
      setDraftTexts(serverTexts);
      lastSavedKeyRef.current = serverTrimmedKey;
      setAutoSaveStatus('idle');
    } else if (switchedIdentity) {
      clearPendingDebounce();
      const savedLocal = readLocalDraft(room.code, player.id, squareCount);
      const initialTexts = savedLocal ?? serverTexts;
      setDraftTexts(initialTexts);
      lastSavedKeyRef.current = serverTrimmedKey;
      const differsFromServer = serverTexts.some(
        (srv, idx) => (initialTexts[idx] ?? '').trim() !== srv.trim(),
      );
      if (differsFromServer) {
        setAutoSaveStatus('saving');
        debounceTimerRef.current = window.setTimeout(() => {
          void flushDraftToFirestore();
        }, 800);
      } else {
        setAutoSaveStatus('idle');
      }
      setConfirmSubmitOpen(false);
      setFactWarningOpen(false);
      setFactCheckFlags([]);
      setLiveWarnings({});
      setFlashingWarningIds({});
      setReplacementDrafts({});
      lastCheckedTextBySquareRef.current = {};
      setSubmitError(null);
    } else {
      setDraftTexts((curr) => {
        const next = serverTexts.map((srv, idx) => {
          const prev = prevServer[idx] ?? '';
          const local = curr[idx] ?? '';
          // Adopt remote updates only for squares the user hasn't modified locally
          return srv !== prev && local === prev ? srv : local;
        });
        if (next.length !== curr.length) {
          writeLocalDraft(room.code, player.id, next);
        }
        return next;
      });
      if (serverTrimmedKey === draftTextsRef.current.map((t) => t.trim()).join('\u0000')) {
        lastSavedKeyRef.current = serverTrimmedKey;
      }
    }

    prevPlayerIdRef.current = player.id;
    prevRoomCodeRef.current = room.code;
    prevBoardStatusRef.current = boardStatus;
    prevServerTextsRef.current = serverTexts;
  }, [
    room.code,
    player.id,
    boardStatus,
    isBoardFrozen,
    serverTextsKey,
    squareCount,
    clearPendingDebounce,
    flushDraftToFirestore,
  ]);

  // If mounted with recovered local draft edits that differ from Firestore, sync them up shortly
  useEffect(() => {
    if (isBoardFrozen) return;
    const localKey = draftTexts.map((t) => t.trim()).join('\u0000');
    const serverKey = baseServerGuesses.map((g) => g.text.trim()).join('\u0000');
    if (localKey !== serverKey && debounceTimerRef.current === null && !savingInFlightRef.current) {
      setAutoSaveStatus('saving');
      debounceTimerRef.current = window.setTimeout(() => {
        void flushDraftToFirestore();
      }, 800);
    }
    // Run once on initial mount to recover unsynced local drafts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!confirmSubmitOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingBoard) {
        e.preventDefault();
        setConfirmSubmitOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmSubmitOpen, submittingBoard]);

  const flashSquares = useCallback((squareIds: string[]) => {
    const validIds = squareIds.filter(Boolean);
    if (validIds.length === 0) return;
    setFlashingWarningIds((prev) => {
      const next = { ...prev };
      validIds.forEach((id) => {
        next[id] = true;
      });
      return next;
    });
    if (flashWarningTimerRef.current !== null) {
      window.clearTimeout(flashWarningTimerRef.current);
    }
    flashWarningTimerRef.current = window.setTimeout(() => {
      setFlashingWarningIds({});
      flashWarningTimerRef.current = null;
    }, 1250);
  }, []);

  const runLiveCheckForSquare = useCallback(
    async (index: number, rawText: string) => {
      const square = baseServerGuessesRef.current[index];
      if (!square) return;
      const isReplacement = getGuessStatus(square) === 'replacement_required';
      if (isBoardFrozenRef.current && !isReplacement) return;
      const squareId = square.id;
      const cleaned = rawText.trim().slice(0, LIMITS.GUESS_TEXT_MAX);

      // Instant client-side self-duplicate check (zero API cost, runs even for short strings like "Hello")
      const allBoardTexts = baseServerGuessesRef.current.map((g, idx) => {
        if (idx === index) return cleaned;
        if (getGuessStatus(g) === 'replacement_required') {
          return (replacementDraftsRef.current[idx] ?? g.text).trim();
        }
        if (isBoardFrozenRef.current) return g.text.trim();
        return (draftTextsRef.current[idx] ?? g.text).trim();
      });
      const selfConflict = findSelfDuplicateAgainstIndex(index, cleaned, allBoardTexts);
      if (selfConflict) {
        const otherSquare = baseServerGuessesRef.current[selfConflict.otherIndex];
        flashSquares([squareId, otherSquare?.id ?? '']);
      }

      if (cleaned.length < 10) {
        lastCheckedTextBySquareRef.current[squareId] = cleaned;
        setLiveWarnings((prev) => {
          if (!(squareId in prev)) return prev;
          const next = { ...prev };
          delete next[squareId];
          return next;
        });
        return;
      }

      // Skip API call if this exact text was already checked for this square
      if (lastCheckedTextBySquareRef.current[squareId] === cleaned) return;
      lastCheckedTextBySquareRef.current[squareId] = cleaned;

      const warning = await checkSinglePredictionLive({
        text: cleaned,
        roomCode: roomCodeRef.current,
        peerPredictions: peerPredictionsRef.current,
      });

      if (!isMountedRef.current) return;
      // Ignore stale responses if the player changed the text while checking
      const activeText = isReplacement
        ? (replacementDraftsRef.current[index] ?? '').trim()
        : (draftTextsRef.current[index] ?? '').trim();
      if (activeText !== cleaned) return;

      const hasWarning = warning.possiblyAlreadyHappened || warning.similarToTeammate;
      setLiveWarnings((prev) => {
        if (!hasWarning) {
          if (!(squareId in prev)) return prev;
          const next = { ...prev };
          delete next[squareId];
          return next;
        }
        return { ...prev, [squareId]: warning };
      });

      if (hasWarning) {
        flashSquares([squareId]);
      }
    },
    [flashSquares],
  );

  useEffect(() => {
    return () => {
      if (flashWarningTimerRef.current !== null) {
        window.clearTimeout(flashWarningTimerRef.current);
      }
    };
  }, []);

  const handleDraftChange = useCallback(
    (index: number, nextText: string) => {
      if (isBoardFrozen) return;
      const targetSquare = baseServerGuessesRef.current[index];
      if (selectiveRejectRef.current && targetSquare) {
        const rvStatus = getGuessReviewStatus(targetSquare);
        if (rvStatus === 'approved' || rvStatus === 'tribunal') return;
      }
      const clamped = nextText.slice(0, LIMITS.GUESS_TEXT_MAX);
      const next = draftTextsRef.current.map((t, i) => (i === index ? clamped : t));
      draftTextsRef.current = next;
      setDraftTexts(next);
      scheduleDraftAutoSave(next);
      const square = baseServerGuessesRef.current[index];
      const trimmed = clamped.trim();
      if (square && trimmed !== (lastCheckedTextBySquareRef.current[square.id] ?? '')) {
        if (trimmed.length < 10) {
          lastCheckedTextBySquareRef.current[square.id] = '';
          setLiveWarnings((prev) => {
            if (!(square.id in prev)) return prev;
            const copy = { ...prev };
            delete copy[square.id];
            return copy;
          });
        }
      }
    },
    [isBoardFrozen, scheduleDraftAutoSave],
  );

  const flashSaved = useCallback((label: string) => {
    setSaveNote(label);
    window.setTimeout(() => {
      setSaveNote((prev) => (prev === label ? null : prev));
    }, 2200);
  }, []);

  const handleReplacementDraftChange = useCallback((index: number, nextText: string) => {
    const clamped = nextText.slice(0, LIMITS.GUESS_TEXT_MAX);
    setReplacementDrafts((prev) => {
      const next = { ...prev, [index]: clamped };
      replacementDraftsRef.current = next;
      return next;
    });
    const square = baseServerGuessesRef.current[index];
    const trimmed = clamped.trim();
    if (square && trimmed !== (lastCheckedTextBySquareRef.current[square.id] ?? '') && trimmed.length < 10) {
      lastCheckedTextBySquareRef.current[square.id] = '';
      setLiveWarnings((prev) => {
        if (!(square.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[square.id];
        return copy;
      });
    }
  }, []);

  const handleSubmitReplacement = useCallback(
    async (index: number, nextText: string) => {
      const cleaned = nextText.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
      if (!cleaned) return;
      const square = baseServerGuessesRef.current[index];
      const allBoardTexts = baseServerGuessesRef.current.map((g, idx) => {
        if (idx === index) return cleaned;
        if (getGuessStatus(g) === 'replacement_required') {
          return (replacementDraftsRef.current[idx] ?? g.text).trim();
        }
        return g.text.trim();
      });
      const selfConflict = findSelfDuplicateAgainstIndex(index, cleaned, allBoardTexts);
      if (selfConflict) {
        const otherSquare = baseServerGuessesRef.current[selfConflict.otherIndex];
        flashSquares([square?.id ?? '', otherSquare?.id ?? '']);
        setError('Fix duplicate predictions on your board before submitting.');
        return;
      }

      setReplacementBusyIndex(index);
      setError(null);
      try {
        await submitSquareReplacement(roomCodeRef.current, player, index, cleaned);
        setReplacementDrafts((prev) => {
          if (!(index in prev)) return prev;
          const copy = { ...prev };
          delete copy[index];
          replacementDraftsRef.current = copy;
          return copy;
        });
        if (square) {
          delete lastCheckedTextBySquareRef.current[square.id];
          setLiveWarnings((prev) => {
            if (!(square.id in prev)) return prev;
            const copy = { ...prev };
            delete copy[square.id];
            return copy;
          });
        }
        flashSaved('Replacement sent for approval');
      } catch (err) {
        const message =
          err instanceof Error && !err.message.startsWith('{')
            ? err.message
            : formatFirestoreUserMessage(err);
        setError(message);
      } finally {
        setReplacementBusyIndex((curr) => (curr === index ? null : curr));
      }
    },
    [player, flashSaved, flashSquares],
  );

  const handleApproveReplacement = useCallback(
    async (index: number) => {
      if (!canDirectConfirm) return;
      setReplacementBusyIndex(index);
      setError(null);
      try {
        await approveSquareReplacement(roomCodeRef.current, player, index);
        flashSaved('Replacement approved');
      } catch (err) {
        setError(formatFirestoreUserMessage(err));
      } finally {
        setReplacementBusyIndex((curr) => (curr === index ? null : curr));
      }
    },
    [canDirectConfirm, player, flashSaved],
  );

  const handleWithdraw = async () => {
    setError(null);
    setWithdrawing(true);
    try {
      await removePlayer(room.code, player.id);
      setConfirmWithdraw(false);
      onWithdrawn();
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setWithdrawing(false);
    }
  };

  const handleRestore = async () => {
    setError(null);
    setRestoring(true);
    try {
      await onRestoreCoordinator();
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setRestoring(false);
    }
  };

  const handleReapplySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = reapplyName.trim();
    const trimmedEmail = reapplyEmail.trim();
    if (!trimmedName) {
      setError('Enter your name.');
      return;
    }
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      setError('Enter a valid email address, or leave it blank.');
      return;
    }
    setReapplying(true);
    try {
      await onUpdateProfileAndReapply({
        name: trimmedName,
        email: trimmedEmail,
        photoUrl: reapplyPhoto,
      });
      setEditingReapply(false);
    } catch (err) {
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err),
      );
    } finally {
      setReapplying(false);
    }
  };

  if (player.status === 'rejected') {
    const canSelfRestore = coordinatorUnlocked || isCoordinator;

    return (
      <section className="max-w-lg mx-auto pt-4 sm:pt-8">
        <div className="bg-surface/95 backdrop-blur-sm border border-line rounded-3xl p-6 sm:p-8 animate-sheet-up">
          <div className="inline-flex items-center gap-2 text-sm font-medium text-rose-accent mb-3">
            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Request declined</span>
          </div>
          <h2 className="text-2xl font-bold text-ink headline-balance mb-2">
            Your request wasn&apos;t approved
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed mb-5">
            The Group Admin for <strong className="font-semibold text-ink">{room.name}</strong>{' '}
            declined this request. You&apos;re not locked out — you can update your details and
            re-apply, or ask the Group Admin to approve you.
          </p>

          {!editingReapply && (
            <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-canvas/85 border border-line mb-5">
              <PlayerAvatar name={player.name} photoUrl={player.photoUrl} size="md" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">{player.name}</p>
                <p className="text-xs text-ink-subtle truncate">
                  {player.email || 'No email added'}
                </p>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mb-5 text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
            >
              {error}
            </p>
          )}

          {editingReapply ? (
            <form onSubmit={handleReapplySubmit} className="space-y-4" noValidate>
              <ProfilePhotoPicker
                name={reapplyName}
                photoUrl={reapplyPhoto}
                processing={processingReapplyPhoto}
                error={reapplyPhotoError}
                onProcessingChange={setProcessingReapplyPhoto}
                onChange={setReapplyPhoto}
                onError={setReapplyPhotoError}
              />
              <div>
                <label
                  htmlFor="reapply-name"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Your Name
                </label>
                <input
                  id="reapply-name"
                  type="text"
                  required
                  autoFocus
                  maxLength={LIMITS.PLAYER_NAME_MAX}
                  value={reapplyName}
                  onChange={(e) => setReapplyName(e.target.value)}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold"
                />
              </div>
              <div>
                <label
                  htmlFor="reapply-email"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Email (optional — to save your return link)
                </label>
                <input
                  id="reapply-email"
                  type="email"
                  maxLength={LIMITS.PLAYER_EMAIL_MAX}
                  value={reapplyEmail}
                  onChange={(e) => setReapplyEmail(e.target.value)}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={reapplying || processingReapplyPhoto}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {reapplying && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{reapplying ? 'Submitting...' : 'Save & Re-apply'}</span>
                </button>
                <button
                  type="button"
                  disabled={reapplying}
                  onClick={() => {
                    setReapplyName(player.name);
                    setReapplyEmail(player.email);
                    setReapplyPhoto(player.photoUrl);
                    setReapplyPhotoError(null);
                    setError(null);
                    setEditingReapply(false);
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-medium hover:border-gold/50 transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              {canSelfRestore && (
                <button
                  type="button"
                  disabled={restoring || withdrawing}
                  onClick={handleRestore}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {restoring ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {restoring ? 'Restoring...' : 'Restore My Group Admin Access'}
                  </span>
                </button>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={restoring || withdrawing}
                  onClick={() => {
                    setReapplyName(player.name);
                    setReapplyEmail(player.email);
                    setReapplyPhoto(player.photoUrl);
                    setError(null);
                    setEditingReapply(true);
                  }}
                  className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                    canSelfRestore
                      ? 'bg-surface-muted border border-line-strong text-ink hover:border-gold/60'
                      : 'bg-gold text-gold-ink hover:bg-gold-hover'
                  }`}
                >
                  <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Edit &amp; Re-apply</span>
                </button>
                <button
                  type="button"
                  onClick={onGoHome}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-medium hover:border-gold/50 transition-colors whitespace-nowrap"
                >
                  Back to Home
                </button>
              </div>

              {!isCoordinator && (
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  {confirmWithdraw ? (
                    <div className="w-full rounded-xl bg-rose-bg/80 border border-rose-line px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-rose-accent">
                        Remove this declined request?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={withdrawing}
                          onClick={() => setConfirmWithdraw(false)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-ink-muted hover:text-ink"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={withdrawing}
                          onClick={handleWithdraw}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-accent text-canvas text-xs font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center gap-1"
                        >
                          {withdrawing && (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          )}
                          <span>Confirm</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmWithdraw(true)}
                      className="text-xs font-medium text-ink-subtle hover:text-rose-accent transition-colors"
                    >
                      Withdraw request
                    </button>
                  )}
                </div>
              )}

              {!coordinatorUnlocked && (
                <p className="pt-3 border-t border-line text-xs text-ink-subtle">
                  Are you the Group Admin?{' '}
                  <button
                    type="button"
                    onClick={onOpenCoordinator}
                    className="text-gold-bright font-medium hover:underline"
                  >
                    Unlock with your 4-digit PIN
                  </button>
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  const displayGuesses: Guess[] = isBoardFrozen
    ? baseServerGuesses.map((g, i) => {
        if (getGuessStatus(g) === 'replacement_required' && i in replacementDrafts) {
          return { ...g, text: replacementDrafts[i] ?? g.text };
        }
        return g;
      })
    : baseServerGuesses.map((g, i) => {
        const sqStatus = getGuessStatus(g);
        if (sqStatus === 'replacement_required') {
          return { ...g, text: replacementDrafts[i] ?? g.text };
        }
        const rvStatus = getGuessReviewStatus(g);
        if (selectiveReject && (rvStatus === 'approved' || rvStatus === 'tribunal')) {
          return g;
        }
        const text = draftTexts[i] ?? g.text;
        const cleared = text.trim().length === 0;
        if (!cleared) {
          return { ...g, text };
        }
        return {
          ...g,
          text,
          crossedOff: false,
          crossedDate: null,
          status: 'open',
          claimedAt: null,
          confirmedAt: null,
          proofNote: null,
          captainNote: null,
        };
      });

  const buildSanitizedGuesses = (): Guess[] =>
    baseServerGuesses.map((g, i) => {
      const rvStatus = getGuessReviewStatus(g);
      if (selectiveReject && (rvStatus === 'approved' || rvStatus === 'tribunal')) {
        return g;
      }
      const text = (draftTexts[i] ?? g.text).trim().slice(0, LIMITS.GUESS_TEXT_MAX);
      const cleared = text.length === 0;
      if (!cleared) {
        return { ...g, text };
      }
      return {
        ...g,
        text,
        crossedOff: false,
        crossedDate: null,
        status: 'open',
        claimedAt: null,
        confirmedAt: null,
        proofNote: null,
        captainNote: null,
      };
    });

  const hasUnsavedChanges =
    !isBoardFrozen &&
    baseServerGuesses.some((g, i) => (draftTexts[i] ?? '').trim() !== g.text.trim());
  const crossedCount = countCrossedOff(displayGuesses);
  const pendingClaimCount = countPendingSquares(displayGuesses);
  const replacementRequiredCount = countReplacementRequired(baseServerGuesses);
  const replacementPendingCount = countReplacementPending(baseServerGuesses);
  const writtenCount = countWritten(displayGuesses);
  const allSquaresFilled = writtenCount === squareCount;
  const remainingCount = Math.max(0, squareCount - writtenCount);

  const selfDuplicateMap: Record<number, SelfDuplicateConflict> = (() => {
    const texts = displayGuesses.map((g) => g.text);
    if (!isBoardFrozen) {
      return findSelfDuplicateMap(texts);
    }
    if (replacementRequiredCount === 0) {
      return {};
    }
    // On locked boards, only flag duplicates involving a replacement_required square
    const conflicts: Record<number, SelfDuplicateConflict> = {};
    for (let i = 0; i < displayGuesses.length; i += 1) {
      if (getGuessStatus(displayGuesses[i]) !== 'replacement_required') continue;
      const match = findSelfDuplicateAgainstIndex(i, texts[i] ?? '', texts);
      if (!match) continue;
      conflicts[i] = match;
      if (!(match.otherIndex in conflicts)) {
        conflicts[match.otherIndex] = {
          otherIndex: i,
          otherSquareNumber: String(i + 1).padStart(2, '0'),
        };
      }
    }
    return conflicts;
  })();
  const hasSelfDuplicates = Object.keys(selfDuplicateMap).length > 0;
  const inviteUrl = buildInviteUrl(room.code);

  const handleSaveDraft = async () => {
    if (isBoardFrozen || savingDraft || submittingBoard || checkingFacts) return;
    await flushDraftToFirestore();
  };

  const activeSoftFlags: FactCheckFlag[] = !isBoardFrozen
    ? factCheckFlags.length > 0
      ? factCheckFlags
      : player.factCheckFlags ?? []
    : [];

  const handleOpenSubmitConfirm = async () => {
    if (isBoardFrozen || !allSquaresFilled || savingDraft || submittingBoard || checkingFacts) return;
    const nextGuesses = buildSanitizedGuesses();
    const blankIndices = nextGuesses
      .map((g, i) => (g.text.length === 0 ? i : -1))
      .filter((i) => i >= 0);
    if (blankIndices.length > 0) {
      flashSquares(blankIndices.map((idx) => baseServerGuesses[idx]?.id ?? ''));
      setError('Fill in all blank squares before submitting.');
      return;
    }
    setError(null);
    setSubmitError(null);
    setCheckingFacts(true);
    try {
      const checkResult = await runAutomatedSubmissionCheck(nextGuesses.map((g) => g.text));
      if (checkResult.hardErrors.length > 0) {
        flashSquares(checkResult.hardErrors.map((f) => f.squareId));
        setError(checkResult.hardErrors[0].reason);
        return;
      }
      if (checkResult.flags.length > 0) {
        // Soft rejection: NEVER lock the board; keep all text intact and flag only affected squares.
        clearPendingDebounce();
        setFactCheckFlags(checkResult.flags);
        setFactWarningOpen(false);
        flashSquares(checkResult.flags.map((f) => f.squareId));
        try {
          await savePlayerFactCheckFlags(
            room.code,
            player.id,
            checkResult.flags,
            nextGuesses,
            squareCount,
          );
          const synced = nextGuesses.map((g) => g.text);
          prevServerTextsRef.current = synced;
          lastSavedKeyRef.current = synced.map((t) => t.trim()).join('\u0000');
        } catch {
          // Keep soft flags locally even if draft sync fails momentarily
        }
        onCelebrate(
          `${checkResult.flags.length} ${checkResult.flags.length === 1 ? 'square' : 'squares'} marked Needs tweak — edit, submit anyway, or ask Admin.`,
        );
      } else {
        setFactCheckFlags([]);
        if ((player.factCheckFlags?.length ?? 0) > 0) {
          void savePlayerFactCheckFlags(room.code, player.id, [], nextGuesses, squareCount).catch(
            () => undefined,
          );
        }
        setConfirmSubmitOpen(true);
      }
    } finally {
      setCheckingFacts(false);
    }
  };

  const handleConfirmSubmit = async (flagsToSave: FactCheckFlag[] = []) => {
    if (isBoardFrozen || submittingBoard) return;
    const nextGuesses = buildSanitizedGuesses();
    if (nextGuesses.some((g) => g.text.length === 0)) {
      setSubmitError(`Fill in all ${squareCount} predictions before submitting your board.`);
      return;
    }
    setSubmittingBoard(true);
    setSubmitError(null);
    setError(null);
    try {
      clearPendingDebounce();
      await submitPlayerBoard(
        room.code,
        player.id,
        nextGuesses,
        flagsToSave,
        squareCount,
        player.name,
        {
          autoApprove: true,
          promoteStatusApproved: isAdminBoardAutoApproved,
        },
      );
      clearLocalDraft(room.code, player.id);
      const synced = nextGuesses.map((g) => g.text);
      prevServerTextsRef.current = synced;
      lastSavedKeyRef.current = synced.map((t) => t.trim()).join('\u0000');
      setDraftTexts(synced);
      setAutoSaveStatus('idle');
      setConfirmSubmitOpen(false);
      setFactWarningOpen(false);
      setFactCheckFlags([]);
      if (flagsToSave.length > 0) {
        flashSaved('Live · Flagged!');
        onCelebrate(
          `You're Live · Flagged! (${flagsToSave.length} ${flagsToSave.length === 1 ? 'square' : 'squares'} noted for Banter & Admin)`,
        );
      } else {
        flashSaved('Board checked & live!');
      }
    } catch (err) {
      const message =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err);
      setSubmitError(message);
      setError(message);
    } finally {
      setSubmittingBoard(false);
    }
  };

  const handleEditResubmitFlagged = async (index: number, nextText: string) => {
    const cleaned = nextText.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    if (!cleaned || isBoardFrozen) return;
    const square = baseServerGuesses[index];
    if (!square) return;
    const nextTexts = draftTextsRef.current.map((t, i) => (i === index ? cleaned : t));
    draftTextsRef.current = nextTexts;
    setDraftTexts(nextTexts);
    const nextGuesses = baseServerGuesses.map((g, i) =>
      i === index ? { ...g, text: cleaned } : { ...g, text: (nextTexts[i] ?? g.text).trim() },
    );
    const nextFlags = activeSoftFlags.filter((f) => f.squareId !== square.id);
    setSavingIndex(index);
    setError(null);
    try {
      clearPendingDebounce();
      setFactCheckFlags(nextFlags);
      await savePlayerFactCheckFlags(room.code, player.id, nextFlags, nextGuesses, squareCount);
      prevServerTextsRef.current = nextGuesses.map((g) => g.text);
      lastSavedKeyRef.current = nextGuesses.map((g) => g.text.trim()).join('\u0000');
      flashSaved(nextFlags.length === 0 ? 'Saved — ready to submit!' : 'Square updated!');
      onCelebrate(`Updated square ${String(index + 1).padStart(2, '0')}!`);
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setSavingIndex((prev) => (prev === index ? null : prev));
    }
  };

  const handleAskAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (askAdminSquareIndex === null || askAdminSubmitting) return;
    const square = displayGuesses[askAdminSquareIndex];
    const flag = square ? activeSoftFlags.find((f) => f.squareId === square.id) : undefined;
    if (!square || !flag) return;
    setAskAdminSubmitting(true);
    setAskAdminError(null);
    try {
      const nextGuesses = buildSanitizedGuesses();
      const updatedFlag: FactCheckFlag = {
        ...flag,
        text: (nextGuesses[askAdminSquareIndex]?.text || flag.text).slice(0, LIMITS.GUESS_TEXT_MAX),
      };
      await askAdminAboutFlaggedSquare(
        room.code,
        player,
        askAdminSquareIndex,
        updatedFlag,
        askAdminNoteDraft,
        nextGuesses,
      );
      setAskAdminSquareIndex(null);
      setAskAdminNoteDraft('');
      flashSaved('Sent note to Admin!');
      onCelebrate(
        `Asked Admin to review square ${String(askAdminSquareIndex + 1).padStart(2, '0')}!`,
      );
    } catch (err) {
      setAskAdminError(formatFirestoreUserMessage(err));
    } finally {
      setAskAdminSubmitting(false);
    }
  };

  const handleSquareAction = (index: number, buttonEl: HTMLElement | null) => {
    if (!isBoardFrozen) return;
    const baseGuesses = player.guesses;
    const current = baseGuesses[index];
    if (!current) return;
    const status = getGuessStatus(current);

    if (status === 'replacement_required' || status === 'replacement_pending') {
      return;
    }

    if (status === 'open') {
      if (current.text.trim().length === 0) return;
      lastClaimButtonRef.current = buttonEl;
      setClaimError(null);
      setError(null);
      setClaimSquareIndex(index);
      return;
    }

    if (!canDirectConfirm) {
      setClaimError(null);
      setError(null);
      setClaimSquareIndex(index);
      return;
    }

    // Group Captain fast direct confirm pending / undo confirmed path on locked boards
    if (status === 'confirmed') {
      void (async () => {
        setSavingIndex(index);
        setError(null);
        try {
          await returnSquareToOpen(room.code, { ...player, guesses: baseGuesses }, index, undefined, {
            skipBanter: true,
          });
          flashSaved('Marked back to unhit');
          onCelebrate(`Unmarked square ${String(index + 1).padStart(2, '0')} — back to unhit.`);
        } catch (err) {
          setError(formatFirestoreUserMessage(err));
        } finally {
          setSavingIndex((prev) => (prev === index ? null : prev));
        }
      })();
      return;
    }

    if (current.text.trim().length === 0) return;
    void (async () => {
      setSavingIndex(index);
      setError(null);
      try {
        const next = await confirmBingoSquare(room.code, { ...player, guesses: baseGuesses }, index);
        const nextTotal = countCrossedOff(next);
        const isFullCard = nextTotal === squareCount;
        setJustStampedIndex(index);
        window.setTimeout(() => {
          setJustStampedIndex((prev) => (prev === index ? null : prev));
        }, 450);
        fireSquareConfetti(buttonEl);
        if (isFullCard) {
          window.setTimeout(() => fireFullCardConfetti(), 160);
        }
        playStampChime(isFullCard);
        onCelebrate(
          isFullCard
            ? `Full card! ${player.name} hit all ${squareCount} bingos!`
            : `Bingo confirmed! (${nextTotal}/${squareCount} hit)`,
        );
      } catch (err) {
        setError(formatFirestoreUserMessage(err));
      } finally {
        setSavingIndex((prev) => (prev === index ? null : prev));
      }
    })();
  };

  const handleSubmitClaim = async (index: number, proofNote: string) => {
    setClaimSubmitting(true);
    setClaimError(null);
    setError(null);
    try {
      const next = await confirmBingoSquare(room.code, player, index, proofNote);
      const anchorEl = lastClaimButtonRef.current;
      lastClaimButtonRef.current = null;
      setClaimSquareIndex(null);
      const nextTotal = countCrossedOff(next);
      const isFullCard = nextTotal === squareCount;
      setJustStampedIndex(index);
      window.setTimeout(() => {
        setJustStampedIndex((prev) => (prev === index ? null : prev));
      }, 450);
      fireSquareConfetti(anchorEl);
      if (isFullCard) {
        window.setTimeout(() => fireFullCardConfetti(), 160);
      }
      playStampChime(isFullCard);
      onCelebrate(
        isFullCard
          ? `Full card! ${player.name} hit all ${squareCount} bingos!`
          : `Bingo! (${nextTotal}/${squareCount} hit)`,
      );
      void submitSquareClaim;
    } catch (err) {
      const message =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err);
      setClaimError(message);
    } finally {
      setClaimSubmitting(false);
    }
  };

  const handleWithdrawClaim = async (index: number) => {
    setClaimSubmitting(true);
    setClaimError(null);
    setError(null);
    const targetGuess = player.guesses[index];
    const isConfirmedSquare = targetGuess ? getGuessStatus(targetGuess) === 'confirmed' : false;
    try {
      if (isConfirmedSquare) {
        await returnSquareToOpen(room.code, player, index, undefined, { skipBanter: true });
        setClaimSquareIndex(null);
        flashSaved('Marked back to unhit');
        onCelebrate(`Unmarked square ${String(index + 1).padStart(2, '0')} — back to unhit.`);
      } else {
        await withdrawSquareClaim(room.code, player, index);
        setClaimSquareIndex(null);
        flashSaved('Claim withdrawn');
      }
    } catch (err) {
      const message =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err);
      setClaimError(message);
    } finally {
      setClaimSubmitting(false);
    }
  };

  const handleResubmitRejectedSquare = async (index: number, nextText: string) => {
    setSavingIndex(index);
    setError(null);
    try {
      await resubmitRejectedSquare(room.code, player, index, nextText);
      flashSaved('Square resubmitted!');
      onCelebrate(`Updated & resubmitted square ${String(index + 1).padStart(2, '0')}!`);
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setSavingIndex((prev) => (prev === index ? null : prev));
    }
  };

  const handleUseIdea = (idea: string): number | null => {
    if (isBoardFrozen) return null;
    const current = draftTextsRef.current;
    const targetIdx = current.findIndex((t) => !t.trim());
    if (targetIdx === -1) return null;
    const clamped = idea.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
    const next = current.map((t, i) => (i === targetIdx ? clamped : t));
    draftTextsRef.current = next;
    setDraftTexts(next);
    scheduleDraftAutoSave(next);
    void runLiveCheckForSquare(targetIdx, clamped);
    return targetIdx;
  };

  const handleCopyFromGroup = (selectedTexts: string[], overwriteFilled: boolean) => {
    if (isBoardFrozen || selectedTexts.length === 0) return;
    let copiedCount = 0;
    const next = [...draftTextsRef.current];
    const usedSlots = new Set<number>();
    for (const raw of selectedTexts) {
      const cleaned = raw.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
      if (!cleaned) continue;
      // Fill empty slots first
      let targetIdx = next.findIndex((t, i) => !usedSlots.has(i) && !t.trim());
      if (targetIdx === -1 && overwriteFilled) {
        targetIdx = next.findIndex((_, i) => !usedSlots.has(i));
      }
      if (targetIdx === -1) break;
      next[targetIdx] = cleaned;
      usedSlots.add(targetIdx);
      copiedCount += 1;
    }
    if (copiedCount > 0) {
      draftTextsRef.current = next;
      setDraftTexts(next);
      scheduleDraftAutoSave(next);
      usedSlots.forEach((slotIdx) => {
        void runLiveCheckForSquare(slotIdx, next[slotIdx] ?? '');
      });
      flashSaved(
        `Copied ${copiedCount} ${copiedCount === 1 ? 'prediction' : 'predictions'}`,
      );
    }
  };

  const handleCopyInviteLink = async () => {
    const ok = await copyToClipboard(inviteUrl);
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2400);
    }
  };

  return (
    <section aria-label={`Your ${seasonYear} Bells Bingo board`}>
      {/* Coordinator auto-restored notice */}
      {restoredNotice && (
        <div
          role="status"
          className="mb-5 rounded-xl bg-pine-soft border border-pine-line px-4 py-3 text-pine-ink text-sm flex items-start justify-between gap-3 animate-sheet-up"
        >
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">{restoredNotice}</p>
          </div>
          <button
            type="button"
            onClick={onDismissRestored}
            aria-label="Dismiss notice"
            className="text-pine-ink/80 hover:text-pine-ink shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Compact invite-link strip shown once immediately after creating a new group */}
      {welcomeMode === 'created' && (
        <div
          role="region"
          aria-label="Share your new group invite link"
          className="mb-4 rounded-2xl bg-surface/95 backdrop-blur-sm border border-gold/50 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5 animate-sheet-up"
        >
          <p className="text-xs sm:text-sm text-ink-muted min-w-0 truncate">
            Group created — share the invite link for{' '}
            <strong className="font-semibold text-gold-bright">{room.code}</strong>
          </p>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedInvite ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Invite Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Copy Invite Link</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onDismissWelcome}
              aria-label="Dismiss invite link banner"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle amber approval gate banner with edit & withdraw controls */}
      {player.status === 'pending' && (
        <div
          role="status"
          className="mb-4 rounded-xl bg-amber-bg/95 border border-amber-line px-4 py-3 text-amber-ink text-sm space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">
              Your legacy join request is still marked pending — you can fill in and submit your
              board anytime, or ask your Admin to refresh your status.
            </p>
          </div>
          <div className="pl-6 flex flex-wrap items-center gap-x-4 gap-y-2">
            {(coordinatorUnlocked || isCoordinator) && (
              <button
                type="button"
                disabled={restoring}
                onClick={handleRestore}
                className="text-xs font-semibold text-gold-bright hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                {restoring && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                <span>Approve as Group Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenProfile}
              className="text-xs font-semibold text-amber-ink underline underline-offset-2 hover:text-ink whitespace-nowrap"
            >
              Edit details
            </button>
            {!isCoordinator &&
              (confirmWithdraw ? (
                <span className="inline-flex items-center gap-2 text-xs">
                  <span className="text-amber-ink/90">Withdraw request?</span>
                  <button
                    type="button"
                    disabled={withdrawing}
                    onClick={() => setConfirmWithdraw(false)}
                    className="font-medium text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={withdrawing}
                    onClick={handleWithdraw}
                    className="font-semibold text-rose-accent hover:underline inline-flex items-center gap-1"
                  >
                    {withdrawing && (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    )}
                    <span>Confirm</span>
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmWithdraw(true)}
                  className="text-xs font-medium text-amber-ink/85 hover:text-rose-accent transition-colors whitespace-nowrap"
                >
                  Withdraw request
                </button>
              ))}
          </div>
        </div>
      )}

      {possibleHits.length > 0 &&
        onClaimPossibleHit &&
        onSnoozePossibleHit &&
        onDismissPossibleHit && (
          <div className="mb-4">
            <PossibleBingoBanner
              items={possibleHits}
              showGroupName={false}
              onClaim={onClaimPossibleHit}
              onSnooze={onSnoozePossibleHit}
              onDismiss={onDismissPossibleHit}
            />
          </div>
        )}

      {/* Decluttered board heading: player name + status pill + subtle one-line metadata */}
      <div className="mb-4 sm:mb-5">
        {unseenBingo && (
          <div className="mb-2">
            <NewBingoTag summary={unseenBingo} onDismiss={onDismissUnseenBingo} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance truncate">
            {player.name}
          </h1>
          {isBoardRejected ? (
            <RejectedBoardStamp size="md" />
          ) : (() => {
            const boardStage = getPlayerBoardStage(player, squareCount);
            if (boardStage.stage === 'approved') {
              if (boardStage.label === 'Live · Flagged') {
                return (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-bg border border-amber-400/75 text-xs font-semibold text-amber-ink leading-snug whitespace-nowrap shrink-0">
                    <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400" aria-hidden="true" />
                    <span>{boardStage.label}</span>
                  </span>
                );
              }
              return (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-gold-soft border border-gold/65 text-xs font-semibold text-gold-bright leading-snug whitespace-nowrap shrink-0">
                  <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{boardStage.label}</span>
                </span>
              );
            }
            if (boardStage.stage === 'submitted') {
              return (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-bg border border-amber-line text-xs font-semibold text-amber-ink leading-snug whitespace-nowrap shrink-0">
                  <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{boardStage.label}</span>
                </span>
              );
            }
            if (boardStage.stage === 'ready_to_submit') {
              return (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-pine-soft/80 border border-pine-line text-xs font-semibold text-pine-ink leading-snug whitespace-nowrap shrink-0">
                  <span>{boardStage.label}</span>
                </span>
              );
            }
            return (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-surface-muted border border-line-strong text-xs font-medium text-ink-muted leading-snug whitespace-nowrap shrink-0 font-tabular">
                {boardStage.label}
              </span>
            );
          })()}
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-ink-subtle font-tabular">
          <span className="truncate">{room.name}</span>
          {isCoordinator && <span className="text-gold-bright">· Group Admin</span>}
          <span aria-hidden="true">·</span>
          <span
            className={
              crossedCount === squareCount
                ? 'text-gold-bright font-semibold'
                : 'text-ink-muted font-medium'
            }
          >
            {crossedCount}/{squareCount} hit
          </span>
          <span aria-hidden="true">·</span>
          <span>{writtenCount}/{squareCount} written</span>
          {pendingClaimCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-ink font-medium">{pendingClaimCount} pending</span>
            </>
          )}
          {replacementRequiredCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400 font-semibold">
                {replacementRequiredCount} needs replacement
              </span>
            </>
          )}
          {replacementPendingCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-ink font-medium">
                {replacementPendingCount} replacement pending
              </span>
            </>
          )}
          {!player.boardLocked && room.locked && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-rose-accent">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Locked by Group Admin</span>
              </span>
            </>
          )}
          {saveNote ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-gold-bright font-medium" role="status">
                {saveNote}
              </span>
            </>
          ) : !isBoardFrozen && autoSaveStatus === 'saving' ? (
            <>
              <span aria-hidden="true">·</span>
              <span
                className="inline-flex items-center gap-1 text-amber-ink font-medium"
                role="status"
                aria-live="polite"
              >
                <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                <span>Saving...</span>
              </span>
            </>
          ) : !isBoardFrozen && autoSaveStatus === 'saved' ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-pine-ink font-medium" role="status" aria-live="polite">
                Saved ✓
              </span>
            </>
          ) : null}
        </p>
      </div>

      {/* Rejected board callout banner */}
      {isBoardRejected && (
        <div
          role="alert"
          className="mb-6 rounded-2xl bg-rose-bg/95 border border-rose-line px-4 py-3.5 sm:px-5 sm:py-4 space-y-2 animate-sheet-up"
        >
          <div className="flex items-start gap-2.5">
            <Ban className="w-5 h-5 text-rose-accent shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-rose-accent leading-snug">
                {selectiveReject && reviewSummary
                  ? `${reviewSummary.rejected} square${reviewSummary.rejected === 1 ? '' : 's'} need${reviewSummary.rejected === 1 ? 's' : ''} a quick tweak`
                  : 'Try again, buddy! Your board was sent back.'}
              </h2>
              {selectiveReject && reviewSummary && (
                <p className="text-xs font-medium text-ink-muted font-tabular">
                  {reviewSummary.progressLabel}
                </p>
              )}
              {player.rejectionReason && (
                <p className="text-sm text-ink leading-relaxed break-words">
                  {player.rejectionReason}
                </p>
              )}
              <p className="text-xs text-ink-muted leading-snug pt-0.5">
                {room.locked
                  ? 'Your predictions are still saved. Ask your Group Admin to turn off Lock Predictions so you can edit and re-submit.'
                  : selectiveReject
                    ? 'Your approved squares stay locked in — only tweak the flagged square(s) below and tap Submit Board again.'
                    : 'All your predictions are still saved below — tweak what needs fixing and hit Submit Board again.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Soft automated-check banner (non-blocking — board stays editable and unlocked) */}
      {!isBoardFrozen && !isBoardRejected && activeSoftFlags.length > 0 && (
        <div
          role="status"
          className="mb-5 rounded-2xl bg-amber-bg/90 border border-amber-400/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs sm:text-sm text-amber-ink leading-snug">
              <span className="font-semibold">
                {activeSoftFlags.length} {activeSoftFlags.length === 1 ? 'square' : 'squares'} marked Needs tweak.
              </span>{' '}
              Nothing is locked — edit inline, submit anyway as{' '}
              <span className="font-semibold">Live · Flagged</span>, or ask your Admin.
            </p>
          </div>
          <button
            type="button"
            disabled={submittingBoard || !allSquaresFilled}
            onClick={() => void handleConfirmSubmit(activeSoftFlags)}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-surface border border-amber-line text-amber-ink text-xs font-semibold hover:bg-amber-bg hover:border-gold disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            {submittingBoard ? 'Going live...' : 'Submit Anyway'}
          </button>
        </div>
      )}

      {/* Forced square replacement callout banner */}
      {replacementRequiredCount > 0 && (
        <div
          role="alert"
          className="mb-6 rounded-2xl bg-amber-bg/90 border border-amber-400/75 px-4 py-3.5 sm:px-5 sm:py-4 animate-sheet-up"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-amber-ink leading-snug">
                {replacementRequiredCount === 1
                  ? '1 square needs a replacement prediction'
                  : `${replacementRequiredCount} squares need replacement predictions`}
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                Tap the highlighted square below to write a new {seasonYear} prediction and submit it for
                Group Admin approval. All of your other squares stay locked and untouched.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic-segment progress indicator */}
      <div
        className={`grid ${getProgressGridColsClass(squareCount)} gap-1.5 mb-6`}
        aria-hidden="true"
      >
        {displayGuesses.map((g) => {
          const sqStatus = getGuessStatus(g);
          return (
            <div
              key={g.id}
              className={`h-1.5 rounded-full transition-colors ${
                sqStatus === 'confirmed'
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

      {crossedCount === squareCount && (
        <div
          role="status"
          className="mb-6 rounded-xl bg-gold-soft border border-gold/65 px-4 py-3 text-gold-bright text-sm font-medium"
        >
          Full card! Every single one of your {seasonYear} predictions came true. Slàinte mhath!
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mb-6 text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-4 py-3"
        >
          {error}
        </p>
      )}

      {!isBoardFrozen && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIdeasOpen(true)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-surface/90 border border-line-strong text-ink text-xs sm:text-sm font-medium hover:border-gold/65 hover:text-gold-bright transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-gold"
          >
            <Lightbulb className="w-4 h-4 text-gold-bright shrink-0" aria-hidden="true" />
            <span>Need ideas?</span>
          </button>
          {otherSavedGroups.length > 0 && (
            <button
              type="button"
              onClick={() => setCopyModalOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-surface/90 border border-line-strong text-ink text-xs sm:text-sm font-medium hover:border-gold/65 hover:text-gold-bright transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-gold"
            >
              <Copy className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
              <span>Copy from another group</span>
            </button>
          )}
        </div>
      )}

      {/* Responsive grid scaled for 3–10 squares */}
      <div className={`grid ${getBoardGridClass(squareCount)} gap-3 sm:gap-5`}>
        {displayGuesses.map((guess, idx) => {
          const sqStatus = getGuessStatus(guess);
          const sqReviewStatus = getGuessReviewStatus(guess);
          const isReplacementSq = sqStatus === 'replacement_required';
          const sqReviewLocked =
            selectiveReject && (sqReviewStatus === 'approved' || sqReviewStatus === 'tribunal');
          const showLiveCheck = (!isBoardFrozen && !sqReviewLocked) || isReplacementSq;
          const squareFlag =
            player.boardLocked && !isReplacementSq
              ? player.factCheckFlags?.find((f) => f.squareId === guess.id)
              : undefined;
          const squareSoftFlag =
            !isBoardFrozen && !isReplacementSq
              ? activeSoftFlags.find((f) => f.squareId === guess.id)
              : undefined;
          return (
            <BingoSquare
              key={guess.id}
              index={idx}
              guess={guess}
              locked={isBoardFrozen}
              reviewLocked={sqReviewLocked}
              boardRejected={isBoardRejected}
              saving={
                savingIndex === idx ||
                replacementBusyIndex === idx ||
                submittingBoard ||
                checkingFacts
              }
              justStamped={justStampedIndex === idx}
              canDirectConfirm={canDirectConfirm}
              factCheckFlag={squareFlag}
              softFlag={squareSoftFlag}
              liveWarning={showLiveCheck ? liveWarnings[guess.id] : undefined}
              selfDuplicate={selfDuplicateMap[idx] ?? null}
              warningFlashing={Boolean(flashingWarningIds[guess.id])}
              className={getLastSquareSpanClass(idx, squareCount)}
              onDraftChange={isBoardFrozen || sqReviewLocked ? undefined : handleDraftChange}
              onReplacementDraftChange={isReplacementSq ? handleReplacementDraftChange : undefined}
              onSubmitReplacement={
                isReplacementSq && player.status !== 'rejected'
                  ? handleSubmitReplacement
                  : undefined
              }
              onApproveReplacement={
                sqStatus === 'replacement_pending' && canDirectConfirm
                  ? handleApproveReplacement
                  : undefined
              }
              onCommitEdit={
                showLiveCheck
                  ? (sqIdx, text) => void runLiveCheckForSquare(sqIdx, text)
                  : undefined
              }
              onToggleBingo={handleSquareAction}
              onReplyToQuery={
                sqReviewStatus === 'queried' && player.status !== 'rejected'
                  ? (sqIdx) => {
                      setReplySquareIndex(sqIdx);
                      setReplyTextDraft(displayGuesses[sqIdx]?.text ?? '');
                      setReplyNoteDraft('');
                      setReplyError(null);
                    }
                  : undefined
              }
              onResubmitRejectedSquare={
                sqReviewStatus === 'rejected' && player.status !== 'rejected'
                  ? handleResubmitRejectedSquare
                  : undefined
              }
              onEditResubmitFlagged={squareSoftFlag ? handleEditResubmitFlagged : undefined}
              onSubmitFlaggedAnyway={
                squareSoftFlag && allSquaresFilled
                  ? () => void handleConfirmSubmit(activeSoftFlags)
                  : undefined
              }
              onAskAdminFlagged={
                squareSoftFlag
                  ? (sqIdx) => {
                      setAskAdminSquareIndex(sqIdx);
                      setAskAdminNoteDraft('');
                      setAskAdminError(null);
                    }
                  : undefined
              }
              seasonYear={seasonYear}
            />
          );
        })}
      </div>

      {/* Save Draft & Submit Board actions (hidden once locked in or frozen by coordinator) */}
      {!isBoardFrozen && (
        <div className="mt-6 pt-5 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <p className="text-xs sm:text-sm font-tabular leading-snug">
            {hasSelfDuplicates && activeSoftFlags.length === 0 ? (
              <span className="text-amber-ink font-medium">
                Heads up: two squares match — you can tweak one or submit and review.
              </span>
            ) : activeSoftFlags.length > 0 ? (
              <span className="text-amber-ink font-medium">
                {activeSoftFlags.length} {activeSoftFlags.length === 1 ? 'square' : 'squares'} flagged · Edit inline, Submit Anyway, or Ask Admin
              </span>
            ) : autoSaveStatus === 'saving' || savingDraft ? (
              <span className="inline-flex items-center gap-1.5 text-amber-ink font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span>Saving...</span>
                <span className="text-ink-subtle font-normal">
                  {allSquaresFilled
                    ? ' · Ready to submit'
                    : ` · ${remainingCount} more to submit`}
                </span>
              </span>
            ) : allSquaresFilled ? (
              <span className="text-gold-bright font-medium">
                Saved ✓ · Ready to submit and lock in
              </span>
            ) : writtenCount > 0 ? (
              <span className="text-ink-subtle">
                <span className="text-pine-ink font-medium">Saved ✓</span> · Fill in{' '}
                {remainingCount} more {remainingCount === 1 ? 'square' : 'squares'} to submit
              </span>
            ) : (
              <span className="text-ink-subtle">
                Fill in all {squareCount} squares, then submit to lock them in for {seasonYear}.
              </span>
            )}
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={savingDraft || submittingBoard || checkingFacts || !hasUnsavedChanges}
              onClick={() => void handleSaveDraft()}
              className={`min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-45 ${
                hasUnsavedChanges
                  ? 'bg-surface-muted border border-gold/60 text-ink hover:border-gold'
                  : 'bg-surface-muted border border-line-strong text-ink-muted'
              }`}
            >
              {savingDraft ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save
                    className={`w-4 h-4 shrink-0 ${
                      hasUnsavedChanges ? 'text-gold-bright' : 'text-ink-subtle'
                    }`}
                    aria-hidden="true"
                  />
                  <span>Save Draft</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={
                !allSquaresFilled ||
                savingDraft ||
                submittingBoard ||
                checkingFacts
              }
              title={
                allSquaresFilled
                  ? `Run quick check and go live with your ${squareCount} predictions for ${seasonYear}`
                  : `Fill in ${remainingCount} more ${remainingCount === 1 ? 'square' : 'squares'} to submit`
              }
              onClick={() => void handleOpenSubmitConfirm()}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {checkingFacts ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Checking predictions...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Submit Board</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      <p className={`${isBoardFrozen ? 'mt-6' : 'mt-4'} text-xs sm:text-sm text-ink-subtle`}>
        {player.boardLocked
          ? canDirectConfirm
            ? `Your ${squareCount} predictions are live for ${seasonYear}. Tap "It Happened!" on any open square to confirm a bingo.`
            : `Your ${squareCount} predictions passed the automated check and are live for ${seasonYear}. Tap "It Happened!" on any open square as events happen!`
          : room.locked
            ? canDirectConfirm
              ? 'Predictions are locked by the Group Admin. Tap "It Happened!" on any open square to confirm a bingo.'
              : 'Predictions are locked by the Group Admin. Tap "It Happened!" on any open square to claim a bingo.'
            : isBoardRejected
              ? selectiveReject
                ? 'Update only the flagged square(s), then tap Submit Board to run the quick check and go live.'
                : 'Update the flagged prediction, then tap Submit Board to run the quick check and go live.'
              : `Tap any square to write or edit a prediction. Your draft auto-saves — tap Submit Board when all ${squareCount} are ready to pass the quick automated check and go live immediately.`}
      </p>

      <SquareClaimModal
        open={claimSquareIndex !== null}
        squareIndex={claimSquareIndex}
        guess={claimSquareIndex !== null ? displayGuesses[claimSquareIndex] ?? null : null}
        roomName={room.name}
        submitting={claimSubmitting}
        error={claimError}
        isDirectConfirm={canDirectConfirm}
        onClose={() => {
          if (!claimSubmitting) {
            lastClaimButtonRef.current = null;
            setClaimSquareIndex(null);
            setClaimError(null);
          }
        }}
        onSubmitClaim={handleSubmitClaim}
        onWithdrawClaim={handleWithdrawClaim}
      />

      <IdeasDrawer
        open={ideasOpen}
        currentDraftTexts={draftTexts}
        seasonYear={seasonYear}
        onClose={() => setIdeasOpen(false)}
        onUseIdea={handleUseIdea}
      />

      <CopyFromGroupModal
        open={copyModalOpen}
        currentRoomName={room.name}
        currentDraftTexts={draftTexts}
        squareCount={squareCount}
        otherGroups={otherSavedGroups}
        onClose={() => setCopyModalOpen(false)}
        onCopySelected={handleCopyFromGroup}
      />

      <FactCheckWarningModal
        open={factWarningOpen}
        roomName={room.name}
        seasonYear={seasonYear}
        flags={factCheckFlags}
        submitting={submittingBoard}
        error={submitError}
        onEdit={() => {
          if (!submittingBoard) {
            setFactWarningOpen(false);
            setSubmitError(null);
          }
        }}
        onSubmitAnyway={() => void handleConfirmSubmit(factCheckFlags)}
        onAskAdmin={() => {
          setFactWarningOpen(false);
          const firstFlag = factCheckFlags[0];
          const firstIdx = firstFlag
            ? baseServerGuesses.findIndex((g) => g.id === firstFlag.squareId)
            : 0;
          setAskAdminSquareIndex(firstIdx >= 0 ? firstIdx : 0);
          setAskAdminNoteDraft('');
          setAskAdminError(null);
        }}
      />

      {confirmSubmitOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="submit-board-title"
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
          >
            <button
              type="button"
              aria-label="Cancel submitting board"
              disabled={submittingBoard}
              onClick={() => setConfirmSubmitOpen(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-xs"
            />
            <div className="relative w-full sm:max-w-lg max-h-[92dvh] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
              <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
                <div
                  aria-hidden="true"
                  className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
                />
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-ink-subtle font-tabular truncate mb-0.5">
                      {room.name} · {squareCount} of {squareCount} filled
                    </p>
                    <h2
                      id="submit-board-title"
                      className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2"
                    >
                      <Lock className="w-5 h-5 text-gold shrink-0" aria-hidden="true" />
                      <span>Submit Board</span>
                    </h2>
                  </div>
                  <button
                    type="button"
                    disabled={submittingBoard}
                    onClick={() => setConfirmSubmitOpen(false)}
                    aria-label="Close"
                    className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-45 transition-colors"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
                <p className="text-sm sm:text-base text-ink leading-relaxed font-medium">
                  Your {squareCount} predictions passed the automated sanity check! Lock them in now
                  and your board goes live immediately for {seasonYear}.
                </p>

                <ol className="rounded-2xl bg-canvas/85 border border-line divide-y divide-line overflow-hidden">
                  {displayGuesses.map((g, idx) => (
                    <li key={g.id} className="px-3.5 py-2.5 flex items-start gap-3 text-sm">
                      <span className="font-mono text-xs text-gold-bright font-tabular pt-0.5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-ink leading-snug break-words">{g.text.trim()}</span>
                    </li>
                  ))}
                </ol>

                <p className="text-xs text-ink-subtle leading-relaxed">
                  No waiting for Admin approval — you&apos;ll be able to tap squares to mark Bingos right away throughout {seasonYear}.
                </p>

                {submitError && (
                  <p
                    role="alert"
                    className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
                  >
                    {submitError}
                  </p>
                )}
              </div>

              <div className="px-5 sm:px-6 py-4 border-t border-line bg-canvas/70 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={submittingBoard}
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  disabled={submittingBoard}
                  onClick={() => void handleConfirmSubmit([])}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {submittingBoard ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>Locking in...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Yes, Lock It In</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      {replySquareIndex !== null &&
        displayGuesses[replySquareIndex] &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="query-reply-title"
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
          >
            <button
              type="button"
              aria-label="Close query reply dialog"
              disabled={replySubmitting}
              onClick={() => setReplySquareIndex(null)}
              className="absolute inset-0 bg-black/75 backdrop-blur-xs"
            />
            <div className="relative w-full sm:max-w-md max-h-[92dvh] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
              <div className="px-5 pt-4 pb-3 border-b border-line flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-amber-ink font-semibold font-tabular">
                    Square {String(replySquareIndex + 1).padStart(2, '0')} · Queried by Admin
                  </p>
                  <h2 id="query-reply-title" className="text-lg font-bold text-ink mt-0.5">
                    Reply &amp; Resubmit
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={replySubmitting}
                  onClick={() => setReplySquareIndex(null)}
                  aria-label="Close"
                  className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (replySubmitting) return;
                  const cleanText = replyTextDraft.trim();
                  const cleanReply = replyNoteDraft.trim();
                  if (!cleanText) {
                    setReplyError('Enter your prediction wording.');
                    return;
                  }
                  if (!cleanReply) {
                    setReplyError('Add a short reply explaining or confirming this square.');
                    return;
                  }
                  setReplySubmitting(true);
                  setReplyError(null);
                  try {
                    await replyToQueriedSquare(room.code, player, replySquareIndex, {
                      text: cleanText,
                      reply: cleanReply,
                    });
                    setReplySquareIndex(null);
                    setReplyTextDraft('');
                    setReplyNoteDraft('');
                    flashSaved('Reply sent back to Admin!');
                  } catch (err) {
                    setReplyError(
                      err instanceof Error && !err.message.startsWith('{')
                        ? err.message
                        : formatFirestoreUserMessage(err),
                    );
                  } finally {
                    setReplySubmitting(false);
                  }
                }}
                className="p-5 space-y-4 overflow-y-auto"
              >
                {displayGuesses[replySquareIndex].reviewNote && (
                  <div className="rounded-xl bg-amber-bg/85 border border-amber-line px-3.5 py-2.5 text-xs text-amber-ink leading-snug">
                    <span className="font-semibold">Admin asked:</span>{' '}
                    {displayGuesses[replySquareIndex].reviewNote}
                  </div>
                )}
                <div>
                  <label
                    htmlFor="query-reply-prediction"
                    className="block text-xs font-medium text-ink mb-1.5"
                  >
                    Prediction wording (tweak if needed)
                  </label>
                  <textarea
                    id="query-reply-prediction"
                    rows={2}
                    maxLength={LIMITS.GUESS_TEXT_MAX}
                    value={replyTextDraft}
                    onChange={(e) => setReplyTextDraft(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink focus:outline-none focus:border-gold resize-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="query-reply-note"
                    className="block text-xs font-medium text-ink mb-1.5"
                  >
                    Your reply to the Admin
                  </label>
                  <textarea
                    id="query-reply-note"
                    rows={3}
                    maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                    value={replyNoteDraft}
                    onChange={(e) => setReplyNoteDraft(e.target.value)}
                    placeholder="Clarify what counts or confirm your wording..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold resize-none"
                  />
                </div>
                {replyError && (
                  <p
                    role="alert"
                    className="text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3 py-2"
                  >
                    {replyError}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={replySubmitting}
                    onClick={() => setReplySquareIndex(null)}
                    className="min-h-[42px] px-4 py-2 rounded-xl text-sm text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={replySubmitting}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    {replySubmitting && (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                    )}
                    <span>Resubmit Square</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Ask Admin modal for soft-flagged automated-check squares */}
      {askAdminSquareIndex !== null &&
        displayGuesses[askAdminSquareIndex] &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ask-admin-title"
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
          >
            <button
              type="button"
              aria-label="Close Ask Admin dialog"
              disabled={askAdminSubmitting}
              onClick={() => setAskAdminSquareIndex(null)}
              className="absolute inset-0 bg-black/75 backdrop-blur-xs"
            />
            <div className="relative w-full sm:max-w-md bg-surface border border-amber-line/80 rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col animate-sheet-up">
              <div className="px-5 pt-4 pb-3 border-b border-line flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-mono text-amber-ink font-semibold">
                    Square {String(askAdminSquareIndex + 1).padStart(2, '0')}
                  </p>
                  <h2 id="ask-admin-title" className="text-lg font-bold text-ink">
                    Ask Admin to Review
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={askAdminSubmitting}
                  onClick={() => setAskAdminSquareIndex(null)}
                  aria-label="Close"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={(e) => void handleAskAdminSubmit(e)} className="p-5 space-y-3.5">
                <div className="rounded-xl bg-amber-bg/85 border border-amber-line/80 px-3 py-2 text-xs text-amber-ink space-y-0.5">
                  <p className="font-semibold text-ink break-words">
                    {displayGuesses[askAdminSquareIndex].text}
                  </p>
                  <p>
                    {
                      activeSoftFlags.find(
                        (f) => f.squareId === displayGuesses[askAdminSquareIndex]?.id,
                      )?.reason
                    }
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="ask-admin-note"
                    className="block text-xs font-medium text-ink mb-1.5"
                  >
                    Quick note for Admin / Co-admin (optional)
                  </label>
                  <textarea
                    id="ask-admin-note"
                    rows={2}
                    maxLength={LIMITS.CAPTAIN_NOTE_MAX}
                    value={askAdminNoteDraft}
                    onChange={(e) => setAskAdminNoteDraft(e.target.value)}
                    placeholder="e.g. This is about the 2027 season, not 2026..."
                    className="w-full px-3 py-2 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold resize-none"
                  />
                </div>
                {askAdminError && (
                  <p
                    role="alert"
                    className="text-xs text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3 py-2"
                  >
                    {askAdminError}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={askAdminSubmitting}
                    onClick={() => setAskAdminSquareIndex(null)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={askAdminSubmitting}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-gold text-gold-ink text-xs font-semibold hover:bg-gold-hover disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    {askAdminSubmitting && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    )}
                    <span>Send to Admin</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}
