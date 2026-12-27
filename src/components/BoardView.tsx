import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  Camera,
  Check,
  Clock,
  Copy,
  Lightbulb,
  Loader2,
  Lock,
  Mail,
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
  confirmBingoSquare,
  removePlayer,
  returnSquareToOpen,
  submitPlayerBoard,
  submitSquareClaim,
  submitSquareReplacement,
  updatePlayerGuesses,
  updatePlayerPhoto,
  withdrawSquareClaim,
} from '../lib/bingoService';
import { checkPredictionsForPastEvents, checkSinglePredictionLive } from '../lib/factCheck';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildInviteUrl,
  buildPlayerUrl,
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
  getGuessStatus,
  getLastSquareSpanClass,
  getPlayerBoardStage,
  getPlayerBoardStatus,
  getProgressGridColsClass,
  isCoordinatorPlayer,
  isValidEmail,
  normalizeGuessesForCount,
  normalizeSeasonYear,
  normalizeSquareCount,
  playStampChime,
  readLocalDraft,
  type SelfDuplicateConflict,
  type UnseenBingoSummary,
  validateProfileImageFile,
  writeLocalDraft,
} from '../lib/utils';
import { BingoSquare } from './BingoSquare';
import { CopyFromGroupModal } from './CopyFromGroupModal';
import { FactCheckWarningModal } from './FactCheckWarningModal';
import { IdeasDrawer } from './IdeasDrawer';
import { ImageCropModal } from './ImageCropModal';
import { NewBingoTag } from './NewBingoTag';
import { PlayerAvatar } from './PlayerAvatar';
import { ProfilePhotoPicker } from './ProfilePhotoPicker';
import { RejectedBoardStamp } from './RejectedBoardStamp';
import { RoomCodeBadge } from './RoomCodeBadge';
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
  onPhotoSynced: (nextPhotoUrl: string | null) => void;
  onWithdrawn: () => void;
  onRestoreCoordinator: () => Promise<void>;
  onUpdateProfileAndReapply: (draft: ProfileDraft) => Promise<void>;
  onCelebrate: (message: string) => void;
  onGoHome: () => void;
  unseenBingo?: UnseenBingoSummary | null;
  onDismissUnseenBingo?: () => void;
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
  onPhotoSynced,
  onWithdrawn,
  onRestoreCoordinator,
  onUpdateProfileAndReapply,
  onCelebrate,
  onGoHome,
  unseenBingo = null,
  onDismissUnseenBingo,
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
  const isBoardFrozen = player.boardLocked || room.locked;
  const baseServerGuesses = normalizeGuessesForCount(player.guesses, squareCount);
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
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [justStampedIndex, setJustStampedIndex] = useState<number | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [emailCardStatus, setEmailCardStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [emailCardError, setEmailCardError] = useState<string | null>(null);
  const emailCardTimerRef = useRef<number | null>(null);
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
  const otherSavedGroups = recentGroups.filter(
    (g) => g.roomCode !== room.code && Boolean(g.playerId),
  );

  const buildSanitizedGuessesFrom = useCallback((serverGuesses: Guess[], texts: string[]): Guess[] => {
    return serverGuesses.map((g, i) => {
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
    setPendingPhotoFile(null);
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

  const handleCancelCrop = useCallback(() => {
    setPendingPhotoFile(null);
  }, []);

  const handleCropError = useCallback((message: string) => {
    setError(message);
  }, []);

  const handleConfirmCroppedPhoto = useCallback(
    async (croppedDataUrl: string) => {
      setError(null);
      setSavingPhoto(true);
      try {
        await updatePlayerPhoto(room.code, player.id, croppedDataUrl);
        onPhotoSynced(croppedDataUrl);
        setPendingPhotoFile(null);
        flashSaved('Photo saved');
      } catch (err) {
        const message = formatFirestoreUserMessage(err);
        setError(message);
        throw new Error(message);
      } finally {
        setSavingPhoto(false);
      }
    },
    [room.code, player.id, onPhotoSynced, flashSaved],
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
            The Group Captain for <strong className="font-semibold text-ink">{room.name}</strong>{' '}
            declined this request. You&apos;re not locked out — you can update your details and
            re-apply, or ask the Group Captain to approve you.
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
                    {restoring ? 'Restoring...' : 'Restore My Group Captain Access'}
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
                  Are you the Group Captain?{' '}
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
  const hasEmail = isValidEmail(player.email.trim());
  const inviteUrl = buildInviteUrl(room.code);
  const personalUrl = buildPlayerUrl(room.code, player.id);

  useEffect(() => {
    return () => {
      if (emailCardTimerRef.current !== null) {
        window.clearTimeout(emailCardTimerRef.current);
      }
    };
  }, []);

  const handleEmailCard = async () => {
    const trimmedEmail = player.email.trim();
    if (!isValidEmail(trimmedEmail)) {
      setEmailCardStatus('error');
      setEmailCardError('Add an email address in your Profile first to email your card.');
      onOpenProfile();
      return;
    }

    if (emailCardTimerRef.current !== null) {
      window.clearTimeout(emailCardTimerRef.current);
      emailCardTimerRef.current = null;
    }

    setEmailCardStatus('sending');
    setEmailCardError(null);

    try {
      const response = await fetch('/api/send-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trimmedEmail,
          name: player.name,
          roomName: room.name,
          roomCode: room.code,
          seasonYear,
          returnUrl: personalUrl,
          squares: displayGuesses.map((g) => ({
            text: g.text,
            crossedOff: g.crossedOff,
            crossedDate: g.crossedDate,
            status: getGuessStatus(g),
          })),
        }),
      });

      let payload: { sent?: boolean; error?: string } | null = null;
      try {
        payload = (await response.json()) as { sent?: boolean; error?: string };
      } catch {
        payload = null;
      }

      if (!response.ok || !payload?.sent) {
        setEmailCardStatus('error');
        setEmailCardError(
          payload?.error || `Could not send email (HTTP ${response.status}). Please try again.`,
        );
        return;
      }

      setEmailCardStatus('sent');
      setEmailCardError(null);
      emailCardTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current) {
          setEmailCardStatus('idle');
        }
      }, 4000);
    } catch {
      setEmailCardStatus('error');
      setEmailCardError('Could not reach the server to email your card. Please try again.');
    }
  };

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    const validationError = validateProfileImageFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setPendingPhotoFile(file);
  };

  const handleRemovePhoto = async () => {
    setError(null);
    setSavingPhoto(true);
    try {
      await updatePlayerPhoto(room.code, player.id, null);
      onPhotoSynced(null);
      flashSaved('Photo removed');
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleSaveDraft = async () => {
    if (isBoardFrozen || savingDraft || submittingBoard || checkingFacts) return;
    await flushDraftToFirestore();
  };

  const handleOpenSubmitConfirm = async () => {
    if (isBoardFrozen || !allSquaresFilled || savingDraft || submittingBoard || checkingFacts) return;
    const nextGuesses = buildSanitizedGuesses();
    if (nextGuesses.some((g) => g.text.length === 0)) return;
    const dupMap = findSelfDuplicateMap(nextGuesses.map((g) => g.text));
    const dupIndices = Object.keys(dupMap).map(Number);
    if (dupIndices.length > 0) {
      flashSquares(dupIndices.map((idx) => baseServerGuesses[idx]?.id ?? ''));
      setError('Fix duplicate predictions on your board before submitting.');
      return;
    }
    setError(null);
    setSubmitError(null);
    setCheckingFacts(true);
    try {
      const flags = await checkPredictionsForPastEvents(nextGuesses.map((g) => g.text));
      setFactCheckFlags(flags);
      if (flags.length > 0) {
        setFactWarningOpen(true);
      } else {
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
    const dupMap = findSelfDuplicateMap(nextGuesses.map((g) => g.text));
    if (Object.keys(dupMap).length > 0) {
      setSubmitError('Fix duplicate predictions on your board before submitting.');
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
      flashSaved('Board locked in');
    } catch (err) {
      const message =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err);
      setSubmitError(message);
    } finally {
      setSubmittingBoard(false);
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
          await returnSquareToOpen(room.code, { ...player, guesses: baseGuesses }, index);
          flashSaved('Returned to open');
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
      if (canDirectConfirm) {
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
            : `Bingo confirmed! (${nextTotal}/${squareCount} hit)`,
        );
      } else {
        await submitSquareClaim(room.code, player, index, proofNote);
        lastClaimButtonRef.current = null;
        setClaimSquareIndex(null);
        flashSaved('Claim sent for approval');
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

  const handleWithdrawClaim = async (index: number) => {
    setClaimSubmitting(true);
    setClaimError(null);
    setError(null);
    try {
      await withdrawSquareClaim(room.code, player, index);
      setClaimSquareIndex(null);
      flashSaved('Claim withdrawn');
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

  const handleCopyPersonalLink = async () => {
    const ok = await copyToClipboard(personalUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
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

      {/* Group-created welcome banner with shareable invite link */}
      {welcomeMode === 'created' && (
        <div
          role="region"
          aria-label="Share your new group invite link"
          className="mb-5 rounded-2xl bg-surface/95 backdrop-blur-sm border border-gold/55 p-4 sm:p-5 animate-sheet-up"
        >
          <div className="flex items-start justify-between gap-3 mb-2">
            <div>
              <div className="mb-1.5">
                <RoomCodeBadge roomCode={room.code} size="sm" />
              </div>
              <h2 className="text-base sm:text-lg font-semibold text-ink">
                Share this link or code to invite your group
              </h2>
            </div>
            <button
              type="button"
              onClick={onDismissWelcome}
              aria-label="Dismiss invite link banner"
              className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted leading-snug mb-3">
            Your board is already approved and Group Captain access is unlocked on this device.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-canvas border border-line font-mono text-xs text-ink truncate">
              {inviteUrl}
            </div>
            <button
              type="button"
              onClick={handleCopyInviteLink}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              {copiedInvite ? (
                <>
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Invite Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Copy Group Invite Link</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Immediate personal return link banner shown right after joining */}
      {welcomeMode === 'joined' && (
        <div
          role="region"
          aria-label="Your personal return link"
          className="mb-5 rounded-2xl bg-surface/95 backdrop-blur-sm border border-gold/55 p-4 sm:p-5 animate-sheet-up"
        >
          <div className="flex items-start justify-between gap-3 mb-2">
            <h2 className="text-base sm:text-lg font-semibold text-gold-bright">
              Save your personal return link
            </h2>
            <button
              type="button"
              onClick={onDismissWelcome}
              aria-label="Dismiss return link banner"
              className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted leading-snug mb-3">
            Use this link anytime to jump straight back to your board.
          </p>
          <div className="px-3 py-2 rounded-xl bg-canvas border border-line font-mono text-xs text-ink break-all mb-3">
            {personalUrl}
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopyPersonalLink}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {copiedLink ? (
                <>
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Copy My Personal Link</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={emailCardStatus === 'sending'}
              onClick={() => void handleEmailCard()}
              title={
                hasEmail
                  ? `Email your card to ${player.email.trim()}`
                  : 'Add an email in your Profile to email your card'
              }
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/55 disabled:opacity-65 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {emailCardStatus === 'sending' ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin text-gold-bright" aria-hidden="true" />
                  <span>Sending...</span>
                </>
              ) : emailCardStatus === 'sent' ? (
                <>
                  <Check className="w-4 h-4 shrink-0 text-pine-ink" aria-hidden="true" />
                  <span className="text-pine-ink">Sent!</span>
                </>
              ) : (
                <>
                  <Mail className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
                  <span>Email My Card to Myself</span>
                </>
              )}
            </button>
          </div>
          {emailCardStatus === 'error' && emailCardError && (
            <p
              role="alert"
              className="text-xs sm:text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
            >
              {emailCardError}
            </p>
          )}
        </div>
      )}

      {/* Subtle amber approval gate banner with edit & withdraw controls */}
      {player.status === 'pending' && (
        <div
          role="status"
          className="mb-6 rounded-xl bg-amber-bg/95 border border-amber-line px-4 py-3 text-amber-ink text-sm space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">
              Waiting for Group Captain approval — your board will appear on the group wall once
              approved.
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
                <span>Approve as Group Captain</span>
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

      {/* Board header bar with editable circular avatar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 mb-6 border-b border-line">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative shrink-0">
            <button
              type="button"
              disabled={savingPhoto}
              onClick={() => fileInputRef.current?.click()}
              aria-label={player.photoUrl ? 'Change profile photo' : 'Add profile photo'}
              title={player.photoUrl ? 'Change profile photo' : 'Add profile photo'}
              className="relative rounded-full focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold block"
            >
              <PlayerAvatar name={player.name} photoUrl={player.photoUrl} size="lg" />
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-gold text-gold-ink border-2 border-canvas flex items-center justify-center">
                {savingPhoto ? (
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="w-3 h-3" aria-hidden="true" />
                )}
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoChange}
              className="sr-only"
            />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <p className="text-xs sm:text-sm text-ink-subtle truncate">
                {room.name}
                {isCoordinator && <span className="text-gold-bright"> · Group Captain</span>}
              </p>
              <RoomCodeBadge roomCode={room.code} size="sm" />
            </div>
            {unseenBingo && (
              <div className="mb-1.5">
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
                  return (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold-soft border border-gold/65 text-xs font-semibold text-gold-bright leading-snug whitespace-nowrap shrink-0">
                      <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{boardStage.label}</span>
                    </span>
                  );
                }
                if (boardStage.stage === 'submitted') {
                  return (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-bg border border-amber-line text-xs font-semibold text-amber-ink leading-snug whitespace-nowrap shrink-0">
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{boardStage.label}</span>
                    </span>
                  );
                }
                if (boardStage.stage === 'ready_to_submit') {
                  return (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-pine-soft/80 border border-pine-line text-xs font-semibold text-pine-ink leading-snug whitespace-nowrap shrink-0">
                      <span>{boardStage.label}</span>
                    </span>
                  );
                }
                return (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-surface-muted border border-line-strong text-xs font-medium text-ink-muted leading-snug whitespace-nowrap shrink-0 font-tabular">
                    {boardStage.label}
                  </span>
                );
              })()}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-ink-muted font-tabular">
              <span
                className={
                  crossedCount === squareCount
                    ? 'text-gold-bright font-semibold'
                    : 'text-ink font-medium'
                }
              >
                {crossedCount}/{squareCount} hit
              </span>
              {pendingClaimCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-ink font-medium">
                    {pendingClaimCount} pending
                  </span>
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
              <span aria-hidden="true">·</span>
              <span>{writtenCount}/{squareCount} written</span>
              {!player.boardLocked && room.locked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-rose-accent">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Locked by Group Captain</span>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenProfile}
                className="text-gold-bright/90 hover:text-gold-bright transition-colors inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                <span>Edit Profile</span>
              </button>
              {player.photoUrl && !savingPhoto && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="text-ink-subtle hover:text-rose-accent transition-colors whitespace-nowrap"
                  >
                    Remove photo
                  </button>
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
                  <span
                    className="text-pine-ink font-medium"
                    role="status"
                    aria-live="polite"
                  >
                    Saved ✓
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyPersonalLink}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            {copiedLink ? (
              <>
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Link Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Copy My Personal Link</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={emailCardStatus === 'sending'}
            onClick={() => void handleEmailCard()}
            title={
              hasEmail
                ? `Email your card to ${player.email.trim()}`
                : 'Add an email in your Profile to email your card'
            }
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface/90 border border-line-strong text-ink text-sm font-semibold hover:bg-surface-muted hover:border-gold/55 disabled:opacity-65 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            {emailCardStatus === 'sending' ? (
              <>
                <Loader2 className="w-4 h-4 shrink-0 animate-spin text-gold-bright" aria-hidden="true" />
                <span>Sending...</span>
              </>
            ) : emailCardStatus === 'sent' ? (
              <>
                <Check className="w-4 h-4 shrink-0 text-pine-ink" aria-hidden="true" />
                <span className="text-pine-ink">Sent!</span>
              </>
            ) : (
              <>
                <Mail className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
                <span>Email My Card to Myself</span>
              </>
            )}
          </button>
        </div>
      </div>

      {emailCardStatus === 'error' && emailCardError && (
        <div
          role="alert"
          className="mb-5 flex items-start justify-between gap-3 text-xs sm:text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-4 py-3"
        >
          <p className="leading-snug">{emailCardError}</p>
          <button
            type="button"
            onClick={() => {
              setEmailCardStatus('idle');
              setEmailCardError(null);
            }}
            aria-label="Dismiss email error"
            className="text-rose-accent/80 hover:text-rose-accent shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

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
                Try again, buddy! Your board was sent back.
              </h2>
              {player.rejectionReason && (
                <p className="text-sm text-ink leading-relaxed break-words">
                  {player.rejectionReason}
                </p>
              )}
              <p className="text-xs text-ink-muted leading-snug pt-0.5">
                {room.locked
                  ? 'Your predictions are still saved. Ask your Group Captain to turn off Lock Predictions so you can edit and re-submit.'
                  : 'All your predictions are still saved below — tweak what needs fixing and hit Submit Board again.'}
              </p>
            </div>
          </div>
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
                Group Captain approval. All of your other squares stay locked and untouched.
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
          const isReplacementSq = sqStatus === 'replacement_required';
          const showLiveCheck = !isBoardFrozen || isReplacementSq;
          const squareFlag =
            player.boardLocked && !isReplacementSq
              ? player.factCheckFlags?.find((f) => f.squareId === guess.id)
              : undefined;
          return (
            <BingoSquare
              key={guess.id}
              index={idx}
              guess={guess}
              locked={isBoardFrozen}
              saving={
                savingIndex === idx ||
                replacementBusyIndex === idx ||
                submittingBoard ||
                checkingFacts
              }
              justStamped={justStampedIndex === idx}
              canDirectConfirm={canDirectConfirm}
              factCheckFlag={squareFlag}
              liveWarning={showLiveCheck ? liveWarnings[guess.id] : undefined}
              selfDuplicate={selfDuplicateMap[idx] ?? null}
              warningFlashing={Boolean(flashingWarningIds[guess.id])}
              className={getLastSquareSpanClass(idx, squareCount)}
              onDraftChange={isBoardFrozen ? undefined : handleDraftChange}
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
              seasonYear={seasonYear}
            />
          );
        })}
      </div>

      {/* Save Draft & Submit Board actions (hidden once locked in or frozen by coordinator) */}
      {!isBoardFrozen && (
        <div className="mt-6 pt-5 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <p className="text-xs sm:text-sm font-tabular leading-snug">
            {hasSelfDuplicates ? (
              <span className="text-amber-ink font-medium">
                Fix duplicate predictions on your board before submitting.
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
                hasSelfDuplicates ||
                savingDraft ||
                submittingBoard ||
                checkingFacts
              }
              title={
                hasSelfDuplicates
                  ? 'Fix duplicate predictions on your board before submitting.'
                  : allSquaresFilled
                    ? `Lock in your ${squareCount} predictions for ${seasonYear}`
                    : `Fill in ${remainingCount} more ${remainingCount === 1 ? 'square' : 'squares'} to submit`
              }
              onClick={() => void handleOpenSubmitConfirm()}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {checkingFacts ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Checking for time-travellers...</span>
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
          ? player.captainApproved === true
            ? canDirectConfirm
              ? `Your ${squareCount} predictions are approved for ${seasonYear}. Tap "It Happened!" on any open square to confirm a bingo.`
              : `Your ${squareCount} predictions are approved for ${seasonYear}. Tap "It Happened!" on any open square to claim a bingo for your Group Captain to review.`
            : `Your ${squareCount} predictions are submitted and awaiting Group Captain review. Once approved, you're locked in for ${seasonYear}!`
          : room.locked
            ? canDirectConfirm
              ? 'Predictions are locked by the Group Captain. Tap "It Happened!" on any open square to confirm a bingo.'
              : 'Predictions are locked by the Group Captain. Tap "It Happened!" on any open square to claim a bingo for review.'
            : isBoardRejected
              ? 'Update the prediction your Group Captain flagged, then tap Submit Board again to send it for review.'
              : `Tap any square to write or edit a prediction. Your draft auto-saves as you type — tap Submit Board once all ${squareCount} are ready.`}
      </p>

      <ImageCropModal
        file={pendingPhotoFile}
        saving={savingPhoto}
        onCancel={handleCancelCrop}
        onConfirm={handleConfirmCroppedPhoto}
        onError={handleCropError}
      />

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
                  Are you sure you want to submit? Once submitted, your {squareCount} predictions
                  are locked in and cannot be changed during {seasonYear}!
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
                  You&apos;ll still be able to tap squares to mark Bingos all year long.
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
    </section>
  );
}
