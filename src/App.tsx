import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowRight, LayoutGrid, MessageSquare, Sparkles, Users } from 'lucide-react';
import {
  LIMITS,
  type ActiveTab,
  type AdminHubItem,
  type AdminHubSummary,
  type AppRoute,
  type BanterDraftQuote,
  type BanterMessage,
  type BingoWatchScanResponse,
  type Dispute,
  type Player,
  type PossibleHit,
  type ProfileDraft,
  type RecentGroup,
  type Room,
  type UserProfile,
} from './types/bingo';
import { formatFirestoreUserMessage, isFirebaseConfigured } from './lib/firebase';
import {
  claimPossibleHit,
  dismissPossibleHit,
  ensureWatchRoomSynced,
  fetchAdminHubSummary,
  fetchAdminPossibleHitsAcrossGroups,
  fetchApprovedPlayers,
  fetchPendingPlayerPossibleHitsAcrossGroups,
  findPlayerByUserId,
  linkPlayerToUser,
  loadEmailPreferences,
  postWallRevealMessageOnce,
  resubmitRejectedApplication,
  restoreCoordinatorPlayer,
  saveEmailPreferences,
  snoozePossibleHit,
  subscribeBanterMessages,
  subscribeDisputes,
  subscribePlayer,
  subscribePlayersByStatus,
  subscribeRoom,
  subscribeRoomPendingPossibleHits,
  triggerBingoWatchScan,
  updatePlayerProfile,
  type PossibleHitWithContext,
} from './lib/bingoService';
import {
  isBootstrappedAdmin,
  saveRemoteUserProfile,
  signInWithGoogle,
  signOutUser,
  subscribeAuthState,
  subscribeUserProfile,
} from './lib/profileService';
import {
  buildQuoteSnippet,
  buildRelativeUrl,
  buildVercelMigrationRedirectUrl,
  clearLocalUserProfile,
  clearRecentGroupPlayer,
  collectConfirmedHits,
  collectPendingBingoClaims,
  collectPendingSquareReplacements,
  computeUnreadBanterCount,
  computeUnseenBingoSummary,
  consumeStartupMigration,
  EMPTY_USER_PROFILE,
  findRecentGroup,
  fireSquareConfetti,
  getGuessStatus,
  getRoomWallRevealState,
  hasUnseenOpenDispute,
  isActiveViceCaptain,
  isCoordinatorPlayer,
  isOldVercelDomain,
  isPossibleHitHiddenLocally,
  isValidEmail,
  loadLocalUserProfile,
  loadRecentGroups,
  normalizeGuessesForCount,
  normalizeNotificationPreferences,
  normalizeSquareCount,
  playStampChime,
  readCoordinatorUnlocked,
  readRouteFromLocation,
  removeRecentGroup,
  saveLocalUserProfile,
  updateRecentGroupPlayerName,
  upsertRecentGroup,
  writeCoordinatorUnlocked,
  writeSeenBanterState,
  writeSeenBingoHits,
  writeSeenDisputeIds,
  type UnseenBingoSummary,
} from './lib/utils';
import { AdminPageModal } from './components/AdminPageModal';
import { BanterView } from './components/BanterView';
import { BoardView, type BoardWelcomeMode } from './components/BoardView';
import { CoordinatorDrawer, type CaptainView } from './components/CoordinatorDrawer';
import { CreateDisputeModal, type DisputeTarget } from './components/CreateDisputeModal';
import { A3PrintPreviewModal } from './components/A3PrintPreviewModal';
import { ExportA3Modal } from './components/ExportA3Modal';
import { FestiveBackdrop } from './components/FestiveBackdrop';
import { FirebaseSetupNotice } from './components/FirebaseSetupNotice';
import { GroupWallView } from './components/GroupWallView';
import { Header } from './components/Header';
import { HomeView, type HomeMode } from './components/HomeView';
import { JoinView } from './components/JoinView';
import { MenuDrawer } from './components/MenuDrawer';
import { MyCardsModal } from './components/MyCardsModal';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { RulesModal } from './components/RulesModal';

const EMPTY_ADMIN_HUB_SUMMARY: AdminHubSummary = {
  groups: [],
  managedGroupCount: 0,
  groupsWithPendingCount: 0,
  totalApprovals: 0,
  totalBoards: 0,
  totalDisputes: 0,
  totalPending: 0,
};

function hasMalformedRoomParam(): boolean {
  if (typeof window === 'undefined') return false;
  const raw = new URLSearchParams(window.location.search).get('room');
  if (!raw) return false;
  return !LIMITS.ROOM_CODE_PATTERN.test(raw.trim().toUpperCase());
}

export default function App() {
  if (!isFirebaseConfigured) {
    return <FirebaseSetupNotice />;
  }

  return <BingoApp />;
}

function BingoApp() {
  const [migratedOnLoad] = useState<boolean>(() => consumeStartupMigration());
  const [showVercelHandoffBanner] = useState<boolean>(() => isOldVercelDomain());
  const [route, setRoute] = useState<AppRoute>(() => readRouteFromLocation());
  const [malformedRoom, setMalformedRoom] = useState<boolean>(() => hasMalformedRoomParam());
  const [homeMode, setHomeMode] = useState<HomeMode>('landing');
  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [welcomeState, setWelcomeState] = useState<{
    playerId: string;
    mode: Exclude<BoardWelcomeMode, 'none'>;
  } | null>(null);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);
  const [recentGroups, setRecentGroups] = useState<RecentGroup[]>(() => loadRecentGroups());

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile>(() => loadLocalUserProfile());
  const [remoteProfileExists, setRemoteProfileExists] = useState<boolean | undefined>(undefined);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [room, setRoom] = useState<Room | null>(null);
  const [roomLoading, setRoomLoading] = useState<boolean>(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [checkedMembershipKey, setCheckedMembershipKey] = useState<string | null>(null);

  const [player, setPlayer] = useState<Player | null>(null);
  const [playerLoading, setPlayerLoading] = useState<boolean>(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const [approvedPlayers, setApprovedPlayers] = useState<Player[]>([]);
  const [approvedLoading, setApprovedLoading] = useState<boolean>(false);
  const [pendingPlayers, setPendingPlayers] = useState<Player[]>([]);
  const [rejectedPlayers, setRejectedPlayers] = useState<Player[]>([]);

  const [coordinatorOpen, setCoordinatorOpen] = useState(false);
  const [coordinatorInitialView, setCoordinatorInitialView] = useState<CaptainView>('menu');
  const [coordinatorInitialBoardId, setCoordinatorInitialBoardId] = useState<string | null>(null);
  const [adminHubOpen, setAdminHubOpen] = useState(false);
  const [adminHubLoading, setAdminHubLoading] = useState(false);
  const [adminHubSummary, setAdminHubSummary] = useState<AdminHubSummary>(EMPTY_ADMIN_HUB_SUMMARY);
  const [menuOpen, setMenuOpen] = useState(false);
  const [myCardsOpen, setMyCardsOpen] = useState(false);
  const [profileInitialSection, setProfileInitialSection] = useState<'profile' | 'notifications'>(
    'profile',
  );
  const [rulesOpen, setRulesOpen] = useState(false);
  const [exportA3Open, setExportA3Open] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [printPages, setPrintPages] = useState<string[]>([]);
  const [coordinatorUnlocked, setCoordinatorUnlocked] = useState<boolean>(() =>
    readCoordinatorUnlocked(readRouteFromLocation().roomCode),
  );
  const [seenHitsVersion, setSeenHitsVersion] = useState<number>(0);
  const [unseenBingosByRoom, setUnseenBingosByRoom] = useState<
    Record<string, UnseenBingoSummary>
  >({});
  const [banterMessages, setBanterMessages] = useState<BanterMessage[]>([]);
  const [banterLoading, setBanterLoading] = useState<boolean>(false);
  const [banterError, setBanterError] = useState<string | null>(null);
  const [seenBanterVersion, setSeenBanterVersion] = useState<number>(0);
  const [banterDraftQuote, setBanterDraftQuote] = useState<BanterDraftQuote | null>(null);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [disputesLoading, setDisputesLoading] = useState<boolean>(false);
  const [disputesError, setDisputesError] = useState<string | null>(null);
  const [seenDisputesVersion, setSeenDisputesVersion] = useState<number>(0);
  const [selectedDisputeId, setSelectedDisputeId] = useState<string | null>(null);
  const [disputeTarget, setDisputeTarget] = useState<DisputeTarget | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [roomPendingPossibleHits, setRoomPendingPossibleHits] = useState<PossibleHit[]>([]);
  const [playerPossibleHitsAcrossGroups, setPlayerPossibleHitsAcrossGroups] = useState<
    PossibleHitWithContext[]
  >([]);
  const [adminPossibleHits, setAdminPossibleHits] = useState<PossibleHitWithContext[]>([]);
  const [adminPossibleHitsLoading, setAdminPossibleHitsLoading] = useState(false);
  const [scanningPossibleHits, setScanningPossibleHits] = useState(false);
  const [lastScanResult, setLastScanResult] = useState<BingoWatchScanResponse | null>(null);
  const [possibleHitsVersion, setPossibleHitsVersion] = useState(0);

  const bootstrappedProfileUidRef = useRef<string | null>(null);
  const linkedPlayerIdsRef = useRef<Set<string>>(new Set());
  const restoringIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const revealingWallRoomRef = useRef<string | null>(null);
  const syncedEmailPrefsRef = useRef<string>('');
  const syncedWatchRoomsRef = useRef<Set<string>>(new Set());
  const pendingAdminTargetRef = useRef<{
    roomCode: string;
    target: 'approvals' | 'review-boards' | 'tribunal';
    disputeId?: string;
    boardPlayerId?: string;
  } | null>(null);

  const showCelebrateToast = useCallback((message: string, durationMs = 3200) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    if (!migratedOnLoad) return;
    const restoredRoute = readRouteFromLocation();
    setRoute(restoredRoute);
    setRecentGroups(loadRecentGroups());
    setUserProfile(loadLocalUserProfile());
    setCoordinatorUnlocked(readCoordinatorUnlocked(restoredRoute.roomCode));
    showCelebrateToast('Welcome to bellsbingo.co.uk — your profile is all set!', 4800);
  }, [migratedOnLoad, showCelebrateToast]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const navigate = useCallback((roomCode: string | null, playerId?: string | null) => {
    const nextUrl = buildRelativeUrl(roomCode, playerId ?? null);
    window.history.pushState({}, '', nextUrl);
    setRoute({ roomCode, playerId: playerId ?? null });
    setMalformedRoom(false);
    setRoomError(null);
    setPlayerError(null);
    setRestoredNotice(null);
    if (!playerId) {
      setWelcomeState(null);
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const goHome = useCallback(() => {
    setCoordinatorOpen(false);
    setAdminHubOpen(false);
    setMenuOpen(false);
    setRulesOpen(false);
    setExportA3Open(false);
    setPrintPreviewOpen(false);
    setPrintPages([]);
    setProfileModalOpen(false);
    setDisputeTarget(null);
    setSelectedDisputeId(null);
    setActiveTab('board');
    setHomeMode('landing');
    setWelcomeState(null);
    setRestoredNotice(null);
    setRecentGroups(loadRecentGroups());
    navigate(null);
  }, [navigate]);

  useEffect(() => {
    const onPopState = () => {
      const next = readRouteFromLocation();
      setRoute(next);
      setMalformedRoom(hasMalformedRoomParam());
      setWelcomeState(null);
      setRestoredNotice(null);
      setCoordinatorOpen(false);
      setAdminHubOpen(false);
      setMenuOpen(false);
      setRulesOpen(false);
      setExportA3Open(false);
      setPrintPreviewOpen(false);
      setPrintPages([]);
      setProfileModalOpen(false);
      if (!next.roomCode) {
        setHomeMode('landing');
        setRecentGroups(loadRecentGroups());
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Subscribe to Firebase Auth state (optional Google Sign-In)
  useEffect(() => {
    return subscribeAuthState((user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
  }, []);

  // Sync unified user_profiles/{uid} when signed in
  const authUid = authUser?.uid ?? null;
  const authEmail = authUser?.email ?? null;
  const authEmailVerified = Boolean(authUser?.emailVerified);
  const authDisplayName = authUser?.displayName ?? '';

  useEffect(() => {
    if (!authUid) {
      setRemoteProfileExists(undefined);
      bootstrappedProfileUidRef.current = null;
      return;
    }

    const unsubscribe = subscribeUserProfile(
      authUid,
      (remote) => {
        if (remote) {
          setRemoteProfileExists(true);
          const cached = saveLocalUserProfile(remote);
          setUserProfile(cached);
          return;
        }

        setRemoteProfileExists(false);
        if (bootstrappedProfileUidRef.current === authUid) return;
        bootstrappedProfileUidRef.current = authUid;

        const local = loadLocalUserProfile();
        const mergedName = local.name.trim() || authDisplayName.trim();
        const mergedEmail = local.email.trim() || (authEmail ?? '').trim().toLowerCase();
        const merged = saveLocalUserProfile({
          userId: authUid,
          name: mergedName,
          email: mergedEmail,
          photoUrl: local.photoUrl,
        });
        setUserProfile(merged);

        if (mergedName && authEmailVerified) {
          void saveRemoteUserProfile(
            authUid,
            { name: mergedName, email: mergedEmail, photoUrl: local.photoUrl },
            false,
          )
            .then(() => setRemoteProfileExists(true))
            .catch((err) => {
              console.error('Failed to bootstrap remote user profile:', err);
            });
        }
      },
      (err) => {
        console.error('Failed to subscribe to user profile:', err);
      },
    );

    return unsubscribe;
  }, [authUid, authEmail, authEmailVerified, authDisplayName]);

  // Hydrate email-keyed notification preferences when the saved profile email changes
  const activeProfileEmail = (authEmail || userProfile.email).trim().toLowerCase();
  useEffect(() => {
    if (!isValidEmail(activeProfileEmail)) return;
    if (syncedEmailPrefsRef.current === activeProfileEmail) return;
    syncedEmailPrefsRef.current = activeProfileEmail;
    let cancelled = false;
    void loadEmailPreferences(activeProfileEmail)
      .then((prefs) => {
        if (cancelled || !prefs) return;
        setUserProfile((prev) => {
          const next = saveLocalUserProfile({
            ...prev,
            notifications: prefs,
          });
          return next;
        });
      })
      .catch((err) => {
        console.error('Failed to load email preferences:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProfileEmail]);

  const roomCode = route.roomCode;
  const playerId = route.playerId;
  const activeRoom = room && room.code === roomCode ? room : null;
  const activeRoomName = activeRoom?.name ?? null;
  const activeRoomCreatorUid = activeRoom?.creatorUserId ?? null;
  const activePlayer = player && player.id === playerId ? player : null;

  useEffect(() => {
    setCoordinatorUnlocked(readCoordinatorUnlocked(roomCode));
    setExportA3Open(false);
    setPrintPreviewOpen(false);
    setPrintPages([]);
    setBanterDraftQuote(null);
    if (pendingAdminTargetRef.current?.roomCode !== roomCode) {
      setSelectedDisputeId(null);
    }
    setDisputeTarget(null);
  }, [roomCode]);

  // Automatically unlock Coordinator when signed in as the room's creator
  useEffect(() => {
    if (!roomCode || !authUid || !activeRoomCreatorUid) return;
    if (activeRoomCreatorUid === authUid) {
      writeCoordinatorUnlocked(roomCode, true);
      setCoordinatorUnlocked(true);
    }
  }, [roomCode, authUid, activeRoomCreatorUid]);

  // Automatically unlock Coordinator controls while this player is the active Vice Captain
  useEffect(() => {
    if (!roomCode || !activeRoom || !activePlayer?.id) return;
    if (isActiveViceCaptain(activeRoom, activePlayer.id)) {
      setCoordinatorUnlocked(true);
    }
  }, [roomCode, activeRoom, activePlayer?.id]);

  // Auto-open saved board on /?room=CODE from localStorage or authenticated userId lookup
  const membershipLookupKey =
    roomCode && !playerId && authReady && authUid && activeRoomName
      ? `${roomCode}:${authUid}`
      : null;

  useEffect(() => {
    if (!roomCode || playerId) return;

    const saved = findRecentGroup(roomCode);
    if (saved?.playerId) {
      const nextUrl = buildRelativeUrl(roomCode, saved.playerId);
      window.history.replaceState({}, '', nextUrl);
      setRoute({ roomCode, playerId: saved.playerId });
      return;
    }

    if (!membershipLookupKey || !authUid) return;

    let cancelled = false;
    void findPlayerByUserId(roomCode, authUid)
      .then((match) => {
        if (cancelled) return;
        if (match) {
          const nextUrl = buildRelativeUrl(roomCode, match.id);
          window.history.replaceState({}, '', nextUrl);
          setRoute({ roomCode, playerId: match.id });
        }
      })
      .catch((err) => {
        console.error('Failed to look up existing membership:', err);
      })
      .finally(() => {
        if (!cancelled) setCheckedMembershipKey(membershipLookupKey);
      });

    return () => {
      cancelled = true;
    };
  }, [roomCode, playerId, authUid, membershipLookupKey]);

  // Subscribe to the active room document
  useEffect(() => {
    if (!roomCode) {
      setRoom(null);
      setRoomLoading(false);
      setRoomError(null);
      return;
    }
    setRoomLoading(true);
    setRoomError(null);
    const unsubscribe = subscribeRoom(
      roomCode,
      (nextRoom) => {
        setRoom(nextRoom);
        setRoomLoading(false);
        if (nextRoom) {
          setRecentGroups(
            upsertRecentGroup({ roomCode: nextRoom.code, roomName: nextRoom.name }),
          );
        } else {
          setRecentGroups(removeRecentGroup(roomCode));
        }
      },
      (err) => {
        setRoomError(formatFirestoreUserMessage(err));
        setRoomLoading(false);
      },
    );
    return unsubscribe;
  }, [roomCode]);

  // Subscribe to the active player document when returning with ?room=CODE&player=ID
  useEffect(() => {
    if (!roomCode || !playerId || !activeRoomName) {
      setPlayer(null);
      setPlayerLoading(false);
      setPlayerError(null);
      return;
    }
    setPlayerLoading(true);
    setPlayerError(null);
    const unsubscribe = subscribePlayer(
      roomCode,
      playerId,
      (nextPlayer) => {
        setPlayer(nextPlayer);
        setPlayerLoading(false);
        if (nextPlayer) {
          const isCoord = isCoordinatorPlayer(nextPlayer);
          setRecentGroups(
            upsertRecentGroup({
              roomCode,
              roomName: activeRoomName,
              playerId: nextPlayer.id,
              playerName: nextPlayer.name,
              isCoordinator: isCoord ? true : readCoordinatorUnlocked(roomCode),
            }),
          );

          // Seed local unified profile if the user doesn't have one saved yet
          const local = loadLocalUserProfile();
          if (!local.name.trim() && nextPlayer.name.trim()) {
            const seeded = saveLocalUserProfile({
              userId: local.userId,
              name: nextPlayer.name,
              email: local.email || nextPlayer.email,
              photoUrl: local.photoUrl ?? nextPlayer.photoUrl,
            });
            setUserProfile(seeded);
          }
        } else {
          setRecentGroups(clearRecentGroupPlayer(roomCode, playerId));
        }
      },
      (err) => {
        setPlayerError(formatFirestoreUserMessage(err));
        setPlayerLoading(false);
      },
    );
    return unsubscribe;
  }, [roomCode, playerId, activeRoomName]);

  // Link signed-in authUid to an unowned legacy player record currently saved on this device
  const activePlayerId = activePlayer?.id ?? null;
  const activePlayerUid = activePlayer?.userId ?? null;
  useEffect(() => {
    if (!roomCode || !activePlayerId || activePlayerUid || !authUid) return;
    if (linkedPlayerIdsRef.current.has(activePlayerId)) return;
    const saved = findRecentGroup(roomCode);
    if (saved?.playerId !== activePlayerId) return;
    linkedPlayerIdsRef.current.add(activePlayerId);
    void linkPlayerToUser(roomCode, activePlayerId, authUid).catch((err) => {
      console.error('Failed to link player record to user:', err);
    });
  }, [roomCode, activePlayerId, activePlayerUid, authUid]);

  // Subscribe to approved players whenever viewing a room as a player or coordinator
  const shouldLoadApproved = Boolean(
    roomCode && activeRoomName && (playerId || coordinatorUnlocked),
  );
  useEffect(() => {
    if (!shouldLoadApproved || !roomCode) {
      setApprovedPlayers([]);
      setApprovedLoading(false);
      return;
    }
    setApprovedLoading(true);
    const unsubscribe = subscribePlayersByStatus(
      roomCode,
      'approved',
      (players) => {
        setApprovedPlayers(players);
        setApprovedLoading(false);
      },
      (err) => {
        console.error('Failed to load approved players:', err);
        setApprovedLoading(false);
      },
    );
    return unsubscribe;
  }, [shouldLoadApproved, roomCode]);

  // Subscribe to real-time Banter feed (chat + disputes + system notifications)
  useEffect(() => {
    if (!shouldLoadApproved || !roomCode) {
      setBanterMessages([]);
      setBanterLoading(false);
      setBanterError(null);
      return;
    }
    setBanterLoading(true);
    setBanterError(null);
    const unsubscribe = subscribeBanterMessages(
      roomCode,
      (messages) => {
        setBanterMessages(messages);
        setBanterLoading(false);
      },
      (err) => {
        console.error('Failed to load banter messages:', err);
        setBanterError(formatFirestoreUserMessage(err));
        setBanterLoading(false);
      },
    );
    return unsubscribe;
  }, [shouldLoadApproved, roomCode]);

  // Subscribe to real-time Disputes Tribunal cases
  useEffect(() => {
    if (!shouldLoadApproved || !roomCode) {
      setDisputes([]);
      setDisputesLoading(false);
      setDisputesError(null);
      return;
    }
    setDisputesLoading(true);
    setDisputesError(null);
    const unsubscribe = subscribeDisputes(
      roomCode,
      (items) => {
        setDisputes(items);
        setDisputesLoading(false);
      },
      (err) => {
        console.error('Failed to load tribunal disputes:', err);
        setDisputesError(formatFirestoreUserMessage(err));
        setDisputesLoading(false);
      },
    );
    return unsubscribe;
  }, [shouldLoadApproved, roomCode]);

  // Subscribe to pending Possible Hits in the active room (quietly empty when none exist)
  useEffect(() => {
    if (!shouldLoadApproved || !roomCode) {
      setRoomPendingPossibleHits([]);
      return;
    }
    const unsubscribe = subscribeRoomPendingPossibleHits(
      roomCode,
      (hits) => {
        setRoomPendingPossibleHits(hits);
      },
      (err) => {
        console.error('Failed to subscribe to possibleHits:', err);
      },
    );
    return unsubscribe;
  }, [shouldLoadApproved, roomCode]);

  // Auto-post a single system announcement to Banter once all approved boards are locked (or Captain unlocks early)
  useEffect(() => {
    if (!roomCode || !activeRoom || approvedLoading || approvedPlayers.length === 0) return;
    const { wallRevealed } = getRoomWallRevealState(activeRoom, approvedPlayers);
    if (!wallRevealed) {
      revealingWallRoomRef.current = null;
      return;
    }
    if (activeRoom.wallRevealPosted) return;
    if (revealingWallRoomRef.current === roomCode) return;

    revealingWallRoomRef.current = roomCode;
    void postWallRevealMessageOnce(roomCode).catch(() => {
      revealingWallRoomRef.current = null;
    });
  }, [roomCode, activeRoom, approvedLoading, approvedPlayers]);

  // Subscribe to pending and rejected players only when coordinator has unlocked this room
  useEffect(() => {
    if (!roomCode || !activeRoomName || !coordinatorUnlocked) {
      setPendingPlayers([]);
      setRejectedPlayers([]);
      return;
    }
    const unsubPending = subscribePlayersByStatus(
      roomCode,
      'pending',
      setPendingPlayers,
      (err) => {
        console.error('Failed to load pending requests:', err);
      },
    );
    const unsubRejected = subscribePlayersByStatus(
      roomCode,
      'rejected',
      setRejectedPlayers,
      (err) => {
        console.error('Failed to load rejected applications:', err);
      },
    );
    return () => {
      unsubPending();
      unsubRejected();
    };
  }, [roomCode, activeRoomName, coordinatorUnlocked]);

  const canPromoteCoordinator =
    isBootstrappedAdmin(authUser) ||
    Boolean(authUid && activeRoomCreatorUid && activeRoomCreatorUid === authUid);

  const matchingUserEmails = [authEmail, userProfile.email]
    .filter((value): value is string => Boolean(value && value.trim()))
    .map((value) => value.trim().toLowerCase());

  // Automatically restore the current coordinator's own rejected board so they aren't locked out
  const activePlayerStatus = activePlayer?.status ?? null;
  const activePlayerIsCoord = activePlayer ? isCoordinatorPlayer(activePlayer) : false;
  const activePlayerEmail = activePlayer?.email ?? '';

  useEffect(() => {
    if (!roomCode || !activePlayerId || activePlayerStatus !== 'rejected') return;
    if (restoringIdsRef.current.has(activePlayerId)) return;

    const emailMatches =
      activePlayerEmail.trim().length > 0 &&
      matchingUserEmails.includes(activePlayerEmail.trim().toLowerCase());
    const uidMatches = Boolean(authUid && activePlayerUid && activePlayerUid === authUid);
    const isOwnCoordinator =
      activePlayerIsCoord || (coordinatorUnlocked && (uidMatches || emailMatches));

    if (!isOwnCoordinator) return;

    restoringIdsRef.current.add(activePlayerId);
    const shouldPromote = canPromoteCoordinator || activePlayerIsCoord;
    void restoreCoordinatorPlayer(roomCode, activePlayerId, shouldPromote)
      .then(() => {
        setRestoredNotice('Your Group Admin membership was restored automatically — welcome back!');
      })
      .catch((err) => {
        restoringIdsRef.current.delete(activePlayerId);
        console.error('Failed to auto-restore coordinator membership:', err);
      });
  }, [
    roomCode,
    activePlayerId,
    activePlayerStatus,
    activePlayerIsCoord,
    activePlayerUid,
    activePlayerEmail,
    coordinatorUnlocked,
    authUid,
    canPromoteCoordinator,
    matchingUserEmails.join('|'),
  ]);

  // If unlocked on /?room=CODE without a playerId and a rejected record belongs to the coordinator, restore & open it
  useEffect(() => {
    if (!roomCode || playerId || !coordinatorUnlocked || rejectedPlayers.length === 0) return;
    const match = rejectedPlayers.find((candidate) => {
      if (isCoordinatorPlayer(candidate)) return true;
      if (authUid && candidate.userId && candidate.userId === authUid) return true;
      if (
        candidate.email.trim().length > 0 &&
        matchingUserEmails.includes(candidate.email.trim().toLowerCase())
      ) {
        return true;
      }
      return false;
    });
    if (!match || restoringIdsRef.current.has(match.id)) return;

    restoringIdsRef.current.add(match.id);
    const shouldPromote = canPromoteCoordinator || isCoordinatorPlayer(match);
    void restoreCoordinatorPlayer(roomCode, match.id, shouldPromote)
      .then(() => {
        setRestoredNotice('Your Group Admin membership was restored automatically — welcome back!');
        const nextUrl = buildRelativeUrl(roomCode, match.id);
        window.history.replaceState({}, '', nextUrl);
        setRoute({ roomCode, playerId: match.id });
      })
      .catch((err) => {
        restoringIdsRef.current.delete(match.id);
        console.error('Failed to recover rejected coordinator board:', err);
      });
  }, [
    roomCode,
    playerId,
    coordinatorUnlocked,
    rejectedPlayers,
    authUid,
    canPromoteCoordinator,
    matchingUserEmails.join('|'),
  ]);

  const handleSaveProfile = useCallback(
    async (draft: ProfileDraft): Promise<{ updatedGroups: number }> => {
      const normalizedNotifications = normalizeNotificationPreferences(
        draft.notifications ?? userProfile.notifications,
      );
      const nextDraft: ProfileDraft = {
        ...draft,
        notifications: normalizedNotifications,
      };
      const savedLocal = saveLocalUserProfile({
        userId: authUid,
        name: nextDraft.name,
        email: nextDraft.email,
        photoUrl: nextDraft.photoUrl,
        notifications: normalizedNotifications,
      });
      setUserProfile(savedLocal);

      if (authUid && authEmailVerified) {
        const savedRemote = await saveRemoteUserProfile(authUid, nextDraft, remoteProfileExists);
        setRemoteProfileExists(true);
        setUserProfile(saveLocalUserProfile(savedRemote));
      }

      if (isValidEmail(nextDraft.email)) {
        syncedEmailPrefsRef.current = nextDraft.email.trim().toLowerCase();
        await saveEmailPreferences(nextDraft.email, normalizedNotifications).catch((err) => {
          console.error('Failed to save email notification preferences:', err);
        });
      }

      const targets = new Map<string, { roomCode: string; playerId: string }>();
      for (const group of loadRecentGroups()) {
        if (!group.playerId) continue;
        if (
          activeRoom &&
          activePlayer &&
          group.roomCode === activeRoom.code &&
          group.playerId === activePlayer.id &&
          authUid &&
          activePlayer.userId &&
          activePlayer.userId !== authUid
        ) {
          continue;
        }
        targets.set(`${group.roomCode}:${group.playerId}`, {
          roomCode: group.roomCode,
          playerId: group.playerId,
        });
      }

      if (
        activeRoom &&
        activePlayer &&
        !(authUid && activePlayer.userId && activePlayer.userId !== authUid)
      ) {
        targets.set(`${activeRoom.code}:${activePlayer.id}`, {
          roomCode: activeRoom.code,
          playerId: activePlayer.id,
        });
      }

      const list = Array.from(targets.values());
      if (list.length === 0) {
        return { updatedGroups: 0 };
      }

      const results = await Promise.allSettled(
        list.map((target) => updatePlayerProfile(target.roomCode, target.playerId, draft)),
      );
      const updatedIds: string[] = [];
      results.forEach((result, idx) => {
        if (result.status === 'fulfilled') {
          updatedIds.push(list[idx].playerId);
        }
      });

      if (updatedIds.length > 0) {
        setRecentGroups(updateRecentGroupPlayerName(savedLocal.name, updatedIds));
      }

      return { updatedGroups: updatedIds.length };
    },
    [authUid, authEmailVerified, remoteProfileExists, activeRoom, activePlayer],
  );

  const handleSignIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    clearLocalUserProfile();
    setUserProfile(EMPTY_USER_PROFILE);
    setRemoteProfileExists(undefined);
    bootstrappedProfileUidRef.current = null;
  }, []);

  const handleRoomCreated = ({
    room: createdRoom,
    player: createdPlayer,
  }: {
    room: Room;
    player: Player;
  }) => {
    writeCoordinatorUnlocked(createdRoom.code, true);
    setCoordinatorUnlocked(true);
    setRoom(createdRoom);
    setPlayer(createdPlayer);
    setHomeMode('landing');
    setActiveTab('board');
    setRestoredNotice(null);
    setWelcomeState({ playerId: createdPlayer.id, mode: 'created' });
    setRecentGroups(
      upsertRecentGroup({
        roomCode: createdRoom.code,
        roomName: createdRoom.name,
        playerId: createdPlayer.id,
        playerName: createdPlayer.name,
        isCoordinator: true,
      }),
    );
    const nextUrl = buildRelativeUrl(createdRoom.code, createdPlayer.id);
    window.history.pushState({}, '', nextUrl);
    setRoute({ roomCode: createdRoom.code, playerId: createdPlayer.id });
    setMalformedRoom(false);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleJoined = ({
    player: joinedPlayer,
    alreadyExisted,
  }: {
    player: Player;
    alreadyExisted: boolean;
  }) => {
    if (!activeRoom) return;
    setPlayer(joinedPlayer);
    setWelcomeState(alreadyExisted ? null : { playerId: joinedPlayer.id, mode: 'joined' });
    setActiveTab('board');
    setRecentGroups(
      upsertRecentGroup({
        roomCode: activeRoom.code,
        roomName: activeRoom.name,
        playerId: joinedPlayer.id,
        playerName: joinedPlayer.name,
        isCoordinator: isCoordinatorPlayer(joinedPlayer)
          ? true
          : readCoordinatorUnlocked(activeRoom.code),
      }),
    );
    const nextUrl = buildRelativeUrl(activeRoom.code, joinedPlayer.id);
    window.history.pushState({}, '', nextUrl);
    setRoute({ roomCode: activeRoom.code, playerId: joinedPlayer.id });
    setMalformedRoom(false);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleWithdrawn = () => {
    if (!activeRoom || !playerId) {
      goHome();
      return;
    }
    setRecentGroups(clearRecentGroupPlayer(activeRoom.code, playerId));
    setPlayer(null);
    setWelcomeState(null);
    setRestoredNotice(null);
    navigate(activeRoom.code, null);
  };

  const handleRestoreCoordinator = async () => {
    if (!activeRoom || !activePlayer) return;
    const shouldPromote = canPromoteCoordinator || isCoordinatorPlayer(activePlayer);
    await restoreCoordinatorPlayer(activeRoom.code, activePlayer.id, shouldPromote);
    setRestoredNotice('Your Group Admin membership is active again.');
  };

  const handleUpdateProfileAndReapply = async (draft: ProfileDraft) => {
    if (!activeRoom || !activePlayer) return;
    const savedLocal = saveLocalUserProfile({
      userId: authUid,
      name: draft.name,
      email: draft.email,
      photoUrl: draft.photoUrl,
    });
    setUserProfile(savedLocal);
    if (authUid && authEmailVerified) {
      await saveRemoteUserProfile(authUid, draft, remoteProfileExists);
      setRemoteProfileExists(true);
    }
    await resubmitRejectedApplication(activeRoom.code, activePlayer.id, draft);
    setRecentGroups(updateRecentGroupPlayerName(savedLocal.name, [activePlayer.id]));
  };

  const handleHomeModeChange = (nextMode: HomeMode) => {
    if (nextMode === 'landing') {
      goHome();
      return;
    }
    setHomeMode(nextMode);
  };

  const openRoomWithSavedPlayer = useCallback(
    (code: string, fallbackPlayerId: string | null = null) => {
      const saved = findRecentGroup(code);
      const targetPlayerId = saved?.playerId ?? fallbackPlayerId;
      setActiveTab('board');
      setHomeMode('landing');
      navigate(code, targetPlayerId);
    },
    [navigate],
  );

  const handleOpenRecentGroup = (group: RecentGroup) => {
    openRoomWithSavedPlayer(group.roomCode, group.playerId);
  };

  const handleRemoveRecentGroup = (code: string) => {
    setRecentGroups(removeRecentGroup(code));
  };

  const handleUnlockCoordinator = () => {
    if (!roomCode) return;
    writeCoordinatorUnlocked(roomCode, true);
    setCoordinatorUnlocked(true);
    if (activeRoom) {
      setRecentGroups(
        upsertRecentGroup({
          roomCode: activeRoom.code,
          roomName: activeRoom.name,
          isCoordinator: true,
        }),
      );
    }
  };

  const handleLockCoordinator = () => {
    if (!roomCode) return;
    writeCoordinatorUnlocked(roomCode, false);
    setCoordinatorUnlocked(false);
  };

  const isCheckingMembership = Boolean(
    roomCode &&
      !playerId &&
      (Boolean(findRecentGroup(roomCode)?.playerId) ||
        !authReady ||
        (membershipLookupKey !== null && checkedMembershipKey !== membershipLookupKey)),
  );
  const isLandingScreen = !roomCode && !malformedRoom && homeMode === 'landing';
  const showHeader = !isLandingScreen;
  const showPlayerTabs = Boolean(
    activeRoom && activePlayer && activePlayer.status !== 'rejected',
  );
  const isRoomAdminOrCoAdmin = Boolean(
    activeRoom &&
      (coordinatorUnlocked ||
        canPromoteCoordinator ||
        (activePlayer &&
          (isCoordinatorPlayer(activePlayer) ||
            isActiveViceCaptain(activeRoom, activePlayer.id)))),
  );

  const boardWelcomeMode: BoardWelcomeMode =
    activePlayer && welcomeState && welcomeState.playerId === activePlayer.id
      ? welcomeState.mode
      : 'none';

  const coordinatorEmail =
    (authEmail ?? '').trim() ||
    userProfile.email.trim() ||
    approvedPlayers.find((p) => isCoordinatorPlayer(p) && p.email.trim())?.email.trim() ||
    '';

  const pendingBingoClaimsCount = useMemo(
    () =>
      coordinatorUnlocked
        ? collectPendingBingoClaims([...approvedPlayers, ...pendingPlayers]).length
        : 0,
    [coordinatorUnlocked, approvedPlayers, pendingPlayers],
  );
  const pendingReplacementsCount = useMemo(
    () =>
      coordinatorUnlocked
        ? collectPendingSquareReplacements([...approvedPlayers, ...pendingPlayers]).length
        : 0,
    [coordinatorUnlocked, approvedPlayers, pendingPlayers],
  );
  const escalatedDisputesCount = useMemo(
    () => (coordinatorUnlocked ? disputes.filter((d) => d.status === 'awaiting_captain').length : 0),
    [coordinatorUnlocked, disputes],
  );
  const boardsAwaitingReviewCount = useMemo(
    () =>
      coordinatorUnlocked
        ? [...approvedPlayers, ...pendingPlayers].filter(
            (p) =>
              p.boardStatus !== 'rejected' &&
              (p.boardLocked === true || p.boardStatus === 'locked') &&
              p.captainApproved !== true,
          ).length
        : 0,
    [coordinatorUnlocked, approvedPlayers, pendingPlayers],
  );
  const pendingJoinOnlyCount = useMemo(
    () =>
      coordinatorUnlocked
        ? pendingPlayers.filter((p) => !(p.boardLocked === true || p.boardStatus === 'locked'))
            .length
        : 0,
    [coordinatorUnlocked, pendingPlayers],
  );
  const activeQueriesRejectionsCount = useMemo(
    () =>
      coordinatorUnlocked
        ? [...approvedPlayers, ...pendingPlayers].reduce((sum, p) => {
            const flagged = p.guesses.filter(
              (g) =>
                g.text.trim().length > 0 &&
                (g.reviewStatus === 'queried' || g.reviewStatus === 'rejected'),
            ).length;
            const wholeBoardRejected = p.boardStatus === 'rejected' && flagged === 0 ? 1 : 0;
            return sum + flagged + wholeBoardRejected + (p.factCheckFlags?.length ?? 0);
          }, 0)
        : 0,
    [coordinatorUnlocked, approvedPlayers, pendingPlayers],
  );
  const captainAttentionCount =
    activeQueriesRejectionsCount + pendingBingoClaimsCount + pendingReplacementsCount;

  void pendingJoinOnlyCount;
  void escalatedDisputesCount;
  void boardsAwaitingReviewCount;

  const openTribunalCount = 0;

  const unreadBanterCount = useMemo(() => {
    void seenBanterVersion;
    if (
      !activeRoom ||
      !shouldLoadApproved ||
      banterLoading ||
      activeTab === 'banter' ||
      activeTab === 'tribunal'
    ) {
      return 0;
    }
    return computeUnreadBanterCount(activeRoom.code, banterMessages, activePlayerId);
  }, [
    activeRoom,
    shouldLoadApproved,
    banterLoading,
    activeTab,
    banterMessages,
    activePlayerId,
    seenBanterVersion,
  ]);

  const hasUnseenDispute = useMemo(() => {
    void seenDisputesVersion;
    if (
      !activeRoom ||
      !shouldLoadApproved ||
      disputesLoading ||
      activeTab === 'banter' ||
      activeTab === 'tribunal'
    ) {
      return false;
    }
    return hasUnseenOpenDispute(activeRoom.code, disputes, activePlayerId);
  }, [
    activeRoom,
    shouldLoadApproved,
    disputesLoading,
    activeTab,
    disputes,
    activePlayerId,
    seenDisputesVersion,
  ]);

  // Clear unread Banter badge automatically whenever the player is on the Banter tab
  useEffect(() => {
    if (activeTab !== 'banter' && activeTab !== 'tribunal') return;
    if (!activeRoom || !shouldLoadApproved || banterLoading) return;
    writeSeenBanterState(activeRoom.code, banterMessages);
    setSeenBanterVersion((v) => v + 1);
  }, [activeTab, activeRoom, shouldLoadApproved, banterLoading, banterMessages]);

  // Clear unseen Tribunal dot automatically whenever the player visits the merged Banter tab
  useEffect(() => {
    if (activeTab !== 'banter' && activeTab !== 'tribunal') return;
    if (!activeRoom || !shouldLoadApproved || disputesLoading) return;
    const openIds = disputes.filter((d) => d.status === 'open').map((d) => d.id);
    if (openIds.length === 0) return;
    writeSeenDisputeIds(activeRoom.code, openIds);
    setSeenDisputesVersion((v) => v + 1);
  }, [activeTab, activeRoom, shouldLoadApproved, disputesLoading, disputes]);

  const handleDisputeSquareFromWall = useCallback(
    (target: { playerName: string; predictionText: string; isConfirmed: boolean }) => {
      if (!activeRoom) return;
      const { wallRevealed } = getRoomWallRevealState(activeRoom, approvedPlayers);
      if (!wallRevealed) return;
      setBanterDraftQuote({
        playerName: target.playerName,
        predictionText: target.predictionText,
        quoteText: buildQuoteSnippet(target.playerName, target.predictionText),
        isConfirmed: target.isConfirmed,
      });
      setActiveTab('banter');
      window.setTimeout(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
      }, 90);
    },
    [activeRoom, approvedPlayers],
  );

  const activeUnseenBingo = useMemo(() => {
    void seenHitsVersion;
    if (!activeRoom || !shouldLoadApproved || approvedLoading) return null;
    return computeUnseenBingoSummary(activeRoom.code, approvedPlayers, activeRoom.squareCount);
  }, [activeRoom, shouldLoadApproved, approvedLoading, approvedPlayers, seenHitsVersion]);

  const handleDismissUnseenBingo = useCallback(() => {
    if (!activeRoom) return;
    const hitIds = collectConfirmedHits(approvedPlayers, activeRoom.squareCount).map(
      (hit) => hit.hitId,
    );
    writeSeenBingoHits(activeRoom.code, hitIds);
    setSeenHitsVersion((v) => v + 1);
  }, [activeRoom, approvedPlayers]);

  // Automatically mark this room's confirmed bingos as seen when visiting the Group Wall
  useEffect(() => {
    if (activeTab !== 'wall') return;
    if (!activeRoom || !shouldLoadApproved || approvedLoading) return;
    if (!activeUnseenBingo) return;
    const hitIds = collectConfirmedHits(approvedPlayers, activeRoom.squareCount).map(
      (hit) => hit.hitId,
    );
    writeSeenBingoHits(activeRoom.code, hitIds);
    setSeenHitsVersion((v) => v + 1);
  }, [activeTab, activeRoom, shouldLoadApproved, approvedLoading, approvedPlayers, activeUnseenBingo]);

  // Check recent groups on the landing screen for unseen confirmed bingos
  const recentRoomCodesKey = recentGroups.map((g) => g.roomCode).join('|');
  useEffect(() => {
    if (!isLandingScreen || recentGroups.length === 0) return;
    let cancelled = false;
    void Promise.allSettled(
      recentGroups.map(async (group) => {
        const players = await fetchApprovedPlayers(group.roomCode);
        return {
          roomCode: group.roomCode,
          summary: computeUnseenBingoSummary(group.roomCode, players),
        };
      }),
    ).then((results) => {
      if (cancelled) return;
      const nextMap: Record<string, UnseenBingoSummary> = {};
      for (const result of results) {
        if (result.status === 'fulfilled' && result.value.summary) {
          nextMap[result.value.roomCode] = result.value.summary;
        }
      }
      setUnseenBingosByRoom(nextMap);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLandingScreen, recentRoomCodesKey, seenHitsVersion]);

  // Ensure any active room visited by an Admin/Co-admin is indexed in watchRooms for weekly scans
  useEffect(() => {
    if (!activeRoom || !isRoomAdminOrCoAdmin) return;
    if (syncedWatchRoomsRef.current.has(activeRoom.code)) return;
    syncedWatchRoomsRef.current.add(activeRoom.code);
    void ensureWatchRoomSynced(activeRoom);
  }, [activeRoom, isRoomAdminOrCoAdmin]);

  // Quietly load pending player Possible Hits across saved groups on landing
  useEffect(() => {
    if (!isLandingScreen || recentGroups.length === 0) {
      if (recentGroups.length === 0) {
        setPlayerPossibleHitsAcrossGroups([]);
      }
      return;
    }
    let cancelled = false;
    void fetchPendingPlayerPossibleHitsAcrossGroups({
      recentGroups,
      currentUserId: authUid,
    })
      .then((items) => {
        if (!cancelled) setPlayerPossibleHitsAcrossGroups(items);
      })
      .catch((err) => {
        console.error('Failed to load player possible hits:', err);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLandingScreen, recentRoomCodesKey, authUid, possibleHitsVersion]);

  // Active-room pending Possible Hits filtered for the current player
  const activeRoomPlayerPossibleHits = useMemo<PossibleHitWithContext[]>(() => {
    void possibleHitsVersion;
    if (!activeRoom || !activePlayer || roomPendingPossibleHits.length === 0) {
      return [];
    }
    const safeCount = normalizeSquareCount(activeRoom.squareCount);
    const guesses = normalizeGuessesForCount(activePlayer.guesses, safeCount);
    const list: PossibleHitWithContext[] = [];
    for (const hit of roomPendingPossibleHits) {
      if (hit.playerId !== activePlayer.id) continue;
      if (isPossibleHitHiddenLocally(hit)) continue;
      const squareIndex = guesses.findIndex((g) => g.id === hit.squareId);
      if (squareIndex === -1) continue;
      const guess = guesses[squareIndex];
      if (!guess || guess.crossedOff || getGuessStatus(guess) !== 'open') continue;
      if (guess.text.trim() !== hit.predictionText.trim()) continue;
      list.push({ hit, room: activeRoom, player: activePlayer, squareIndex });
    }
    return list;
  }, [activeRoom, activePlayer, roomPendingPossibleHits, possibleHitsVersion]);

  // Load multi-group Captain / Vice Captain Admin Hub summary & Admin Possible Hits queue
  const recentGroupsHubKey = recentGroups
    .map((g) => `${g.roomCode}:${g.playerId ?? ''}:${g.isCoordinator ? '1' : '0'}`)
    .join('|');
  const refreshAdminHub = useCallback(async () => {
    if (recentGroups.length === 0) {
      setAdminHubSummary(EMPTY_ADMIN_HUB_SUMMARY);
      setAdminPossibleHits([]);
      return;
    }
    setAdminHubLoading(true);
    setAdminPossibleHitsLoading(true);
    try {
      const [summary, adminHits] = await Promise.all([
        fetchAdminHubSummary({
          recentGroups,
          currentUserId: authUid,
          currentEmail: activeProfileEmail,
        }),
        fetchAdminPossibleHitsAcrossGroups({
          recentGroups,
          currentUserId: authUid,
          currentEmail: activeProfileEmail,
        }),
      ]);
      setAdminHubSummary(summary);
      setAdminPossibleHits(adminHits);
    } catch (err) {
      console.error('Failed to refresh Admin Hub summary:', err);
    } finally {
      setAdminHubLoading(false);
      setAdminPossibleHitsLoading(false);
    }
  }, [recentGroups, authUid, activeProfileEmail]);

  useEffect(() => {
    void refreshAdminHub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentGroupsHubKey, authUid, activeProfileEmail, coordinatorUnlocked, possibleHitsVersion]);

  const handlePlayerClaimPossibleHit = useCallback(
    async (item: PossibleHitWithContext) => {
      await claimPossibleHit({ hit: item.hit, player: item.player });
      setPlayerPossibleHitsAcrossGroups((prev) =>
        prev.filter((entry) => entry.hit.id !== item.hit.id || entry.room.code !== item.room.code),
      );
      setAdminPossibleHits((prev) =>
        prev.filter((entry) => entry.hit.id !== item.hit.id || entry.room.code !== item.room.code),
      );
      setPossibleHitsVersion((v) => v + 1);
      fireSquareConfetti();
      playStampChime(false);
      showCelebrateToast(`Bingo claimed: ${item.hit.predictionText}`);
    },
    [showCelebrateToast],
  );

  const handlePlayerSnoozePossibleHit = useCallback(
    async (item: PossibleHitWithContext) => {
      await snoozePossibleHit(item.hit.roomCode, item.hit.id);
      setPlayerPossibleHitsAcrossGroups((prev) =>
        prev.filter((entry) => entry.hit.id !== item.hit.id || entry.room.code !== item.room.code),
      );
      setPossibleHitsVersion((v) => v + 1);
      showCelebrateToast("Snoozed for 7 days — we'll check back later.");
    },
    [showCelebrateToast],
  );

  const handleDismissPossibleHitAction = useCallback(
    async (item: PossibleHitWithContext) => {
      await dismissPossibleHit(item.hit.roomCode, item.hit.id);
      setPlayerPossibleHitsAcrossGroups((prev) =>
        prev.filter((entry) => entry.hit.id !== item.hit.id || entry.room.code !== item.room.code),
      );
      setAdminPossibleHits((prev) =>
        prev.filter((entry) => entry.hit.id !== item.hit.id || entry.room.code !== item.room.code),
      );
      setPossibleHitsVersion((v) => v + 1);
      showCelebrateToast('Dismissed possible hit.');
    },
    [showCelebrateToast],
  );

  const handleAdminClaimPossibleHit = useCallback(
    async (item: PossibleHitWithContext) => {
      await claimPossibleHit({ hit: item.hit, player: item.player });
      setAdminPossibleHits((prev) =>
        prev.filter((entry) => entry.hit.id !== item.hit.id || entry.room.code !== item.room.code),
      );
      setPlayerPossibleHitsAcrossGroups((prev) =>
        prev.filter((entry) => entry.hit.id !== item.hit.id || entry.room.code !== item.room.code),
      );
      setPossibleHitsVersion((v) => v + 1);
      fireSquareConfetti();
      playStampChime(false);
      showCelebrateToast(`Claimed Bingo for ${item.player.name}!`);
    },
    [showCelebrateToast],
  );

  const handleRunPossibleHitsScan = useCallback(async () => {
    const codeSet = new Set<string>(adminHubSummary.groups.map((g) => g.roomCode));
    if (activeRoom && isRoomAdminOrCoAdmin) {
      codeSet.add(activeRoom.code);
    }
    const targetCodes = Array.from(codeSet);
    if (targetCodes.length === 0) {
      throw new Error('No managed rooms available to scan.');
    }
    setScanningPossibleHits(true);
    try {
      const scanResult = await triggerBingoWatchScan(targetCodes, false);
      setLastScanResult(scanResult);
      setPossibleHitsVersion((v) => v + 1);
      await refreshAdminHub();
      showCelebrateToast(
        scanResult.matchesFound > 0
          ? `Scan complete — ${scanResult.matchesFound} possible ${
              scanResult.matchesFound === 1 ? 'hit' : 'hits'
            } found.`
          : 'Weekly scan complete — no new matches found.',
      );
    } finally {
      setScanningPossibleHits(false);
    }
  }, [adminHubSummary.groups, activeRoom, isRoomAdminOrCoAdmin, refreshAdminHub, showCelebrateToast]);

  const applyPendingAdminTarget = useCallback(
    (target: {
      roomCode: string;
      target: 'approvals' | 'review-boards' | 'tribunal';
      disputeId?: string;
      boardPlayerId?: string;
    }) => {
      pendingAdminTargetRef.current = null;
      if (target.target === 'tribunal') {
        setCoordinatorOpen(false);
        setActiveTab('banter');
        if (target.disputeId) {
          setSelectedDisputeId(target.disputeId);
        }
        return;
      }
      setCoordinatorInitialView(target.target);
      setCoordinatorInitialBoardId(target.boardPlayerId ?? null);
      setCoordinatorOpen(true);
    },
    [],
  );

  // Consume pending Admin Hub navigation once the target room finishes loading
  useEffect(() => {
    const pending = pendingAdminTargetRef.current;
    if (!pending) return;
    if (!activeRoom || activeRoom.code !== pending.roomCode) return;
    applyPendingAdminTarget(pending);
  }, [activeRoom, applyPendingAdminTarget]);

  const handleSelectAdminHubItem = useCallback(
    (item: AdminHubItem) => {
      setAdminHubOpen(false);
      const nextTarget = {
        roomCode: item.roomCode,
        target: item.target,
        disputeId: item.disputeId,
      };
      pendingAdminTargetRef.current = nextTarget;
      if (activeRoom?.code === item.roomCode) {
        applyPendingAdminTarget(nextTarget);
      } else {
        openRoomWithSavedPlayer(item.roomCode);
      }
    },
    [activeRoom?.code, applyPendingAdminTarget, openRoomWithSavedPlayer],
  );

  const handleInspectPossibleHitBoard = useCallback(
    (item: PossibleHitWithContext) => {
      setAdminHubOpen(false);
      const nextTarget = {
        roomCode: item.room.code,
        target: 'review-boards' as const,
        boardPlayerId: item.player.id,
      };
      pendingAdminTargetRef.current = nextTarget;
      if (activeRoom?.code === item.room.code) {
        applyPendingAdminTarget(nextTarget);
      } else {
        openRoomWithSavedPlayer(item.room.code);
      }
    },
    [activeRoom?.code, applyPendingAdminTarget, openRoomWithSavedPlayer],
  );

  const handleOpenGroupAdminFromModal = useCallback(
    (targetRoomCode: string) => {
      setAdminHubOpen(false);
      if (activeRoom?.code === targetRoomCode) {
        setCoordinatorInitialView('menu');
        setCoordinatorOpen(true);
        return;
      }
      pendingAdminTargetRef.current = {
        roomCode: targetRoomCode,
        target: 'review-boards',
      };
      openRoomWithSavedPlayer(targetRoomCode);
    },
    [activeRoom?.code, openRoomWithSavedPlayer],
  );

  const showAdmin = isRoomAdminOrCoAdmin || adminHubSummary.managedGroupCount > 0;
  const adminPendingCount =
    Math.max(adminHubSummary.totalPending, captainAttentionCount) + adminPossibleHits.length;

  const handleOpenUnifiedAdmin = useCallback(() => {
    setMenuOpen(false);
    setProfileModalOpen(false);
    setRulesOpen(false);
    if (activeRoom && isRoomAdminOrCoAdmin) {
      setAdminHubOpen(false);
      setCoordinatorInitialView('menu');
      setCoordinatorOpen((open) => !open);
    } else {
      setCoordinatorOpen(false);
      setAdminHubOpen((open) => !open);
    }
  }, [activeRoom, isRoomAdminOrCoAdmin]);

  return (
    <>
      <div className="relative min-h-screen text-ink flex flex-col print:hidden">
        <FestiveBackdrop showTopCorners belowHeader={showHeader} />

      <div className="relative z-10 min-h-screen flex flex-col">
        {showVercelHandoffBanner && (
          <div
            role="region"
            aria-label="Domain migration notice"
            className="relative z-50 bg-surface/95 backdrop-blur-md border-b border-gold/55 shadow-lg print:hidden"
          >
            <div className="max-w-5xl mx-auto px-3.5 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="flex items-start sm:items-center gap-2 text-xs sm:text-sm text-ink leading-snug">
                <Sparkles className="w-4 h-4 text-gold shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                <span>
                  We&apos;ve moved to bellsbingo.co.uk! Tap below to carry your profile straight over.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  window.location.assign(buildVercelMigrationRedirectUrl());
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-bright text-canvas text-xs sm:text-sm font-semibold shadow-sm active:scale-[0.98] transition shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
              >
                <span>Open my profile on bellsbingo.co.uk</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {showHeader && (
          <Header
            onGoHome={goHome}
            showTabs={showPlayerTabs}
            activeTab={activeTab}
            onSelectTab={(tab) => {
              setCoordinatorOpen(false);
              setAdminHubOpen(false);
              setMenuOpen(false);
              setRulesOpen(false);
              setProfileModalOpen(false);
              setActiveTab(tab);
            }}
            showAdmin={showAdmin}
            adminPendingCount={adminPendingCount}
            onOpenAdmin={handleOpenUnifiedAdmin}
            onOpenMenu={() => {
              setCoordinatorOpen(false);
              setAdminHubOpen(false);
              setRulesOpen(false);
              setProfileModalOpen(false);
              setMenuOpen((open) => !open);
            }}
            unreadBanterCount={unreadBanterCount}
            hasUnseenDispute={hasUnseenDispute}
            openTribunalCount={openTribunalCount}
            seasonYear={activeRoom?.seasonYear}
          />
        )}

        <div className="flex-1">
          {malformedRoom ? (
            <NotFoundCard
              title="That room link isn't valid"
              description="Room codes use letters and numbers like XMAS26. Double-check the invite link from your Group Admin."
              primaryLabel="Back to Home"
              onPrimary={goHome}
            />
          ) : !roomCode ? (
            <HomeView
              mode={homeMode}
              onModeChange={handleHomeModeChange}
              onRoomCreated={handleRoomCreated}
              onJoinCodeResolved={(code) => openRoomWithSavedPlayer(code)}
              recentGroups={recentGroups}
              onOpenRecentGroup={handleOpenRecentGroup}
              onRemoveRecentGroup={handleRemoveRecentGroup}
              userProfile={userProfile}
              authUserId={authUid}
              onOpenProfile={() => setProfileModalOpen(true)}
              onSaveProfile={handleSaveProfile}
              unseenBingosByRoom={unseenBingosByRoom}
              showAdminHub={adminHubSummary.managedGroupCount > 0}
              adminHubPendingCount={adminHubSummary.totalPending + adminPossibleHits.length}
              adminRoomCodes={adminHubSummary.groups.map((g) => g.roomCode)}
              onOpenReviewAll={() => setMyCardsOpen(true)}
              onOpenAdminHub={() => {
                setCoordinatorOpen(false);
                setProfileModalOpen(false);
                setRulesOpen(false);
                setAdminHubOpen(true);
              }}
              possibleHits={playerPossibleHitsAcrossGroups}
              onClaimPossibleHit={handlePlayerClaimPossibleHit}
              onSnoozePossibleHit={handlePlayerSnoozePossibleHit}
              onDismissPossibleHit={handleDismissPossibleHitAction}
              onOpenPossibleHitGroup={(targetCode, targetPlayerId) =>
                openRoomWithSavedPlayer(targetCode, targetPlayerId)
              }
            />
          ) : roomLoading && !activeRoom ? (
            <LoadingState label="Opening group..." />
          ) : roomError ? (
            <NotFoundCard
              title="Could not load group"
              description={roomError}
              primaryLabel="Back to Home"
              onPrimary={goHome}
            />
          ) : !activeRoom ? (
            <NotFoundCard
              title={`Group ${roomCode} not found`}
              description="We couldn't find a Bells Bingo group with that code. Check the spelling or ask your Group Admin for a fresh link."
              primaryLabel="Back to Home"
              onPrimary={goHome}
            />
          ) : !playerId && isCheckingMembership ? (
            <LoadingState label="Checking your membership..." />
          ) : !playerId ? (
            <JoinView
              room={activeRoom}
              userProfile={userProfile}
              authUserId={authUid}
              coordinatorUnlocked={coordinatorUnlocked}
              onSaveProfile={handleSaveProfile}
              onSignIn={handleSignIn}
              onOpenCoordinator={() => {
                setCoordinatorInitialView('menu');
                setCoordinatorOpen(true);
              }}
              onJoined={handleJoined}
              onGoHome={goHome}
            />
          ) : playerLoading && !activePlayer ? (
            <LoadingState label="Loading your Bells Bingo board..." />
          ) : playerError ? (
            <NotFoundCard
              title="Could not load your board"
              description={playerError}
              primaryLabel="Back to Home"
              onPrimary={goHome}
            />
          ) : !activePlayer ? (
            <NotFoundCard
              title="This profile was removed from the group"
              description={`This personal link for ${activeRoom.name} is no longer active because the profile was removed from the group.`}
              primaryLabel="Back to Home"
              onPrimary={() => {
                setRecentGroups(clearRecentGroupPlayer(activeRoom.code, playerId));
                goHome();
              }}
            />
          ) : (
            <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 sm:pt-12 sm:pb-24">
              {/* Mobile segmented tab switcher (non-sticky to stay under 15% sticky cap) */}
              {showPlayerTabs && (
                <div
                  role="tablist"
                  aria-label="Board views"
                  className="md:hidden grid grid-cols-3 gap-1 p-1 mb-4 rounded-xl bg-surface/90 border border-line"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'board'}
                    onClick={() => setActiveTab('board')}
                    className={`min-h-[44px] px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap flex flex-col items-center justify-center gap-0.5 ${
                      activeTab === 'board'
                        ? 'bg-gold text-gold-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Board</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'wall'}
                    onClick={() => setActiveTab('wall')}
                    className={`min-h-[44px] px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap flex flex-col items-center justify-center gap-0.5 ${
                      activeTab === 'wall'
                        ? 'bg-gold text-gold-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Wall</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'banter' || activeTab === 'tribunal'}
                    onClick={() => setActiveTab('banter')}
                    className={`relative min-h-[44px] px-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap flex flex-col items-center justify-center gap-0.5 ${
                      activeTab === 'banter' || activeTab === 'tribunal'
                        ? 'bg-gold text-gold-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Banter</span>
                    {unreadBanterCount > 0 &&
                      activeTab !== 'banter' &&
                      activeTab !== 'tribunal' && (
                        <span
                          aria-label="Unread banter activity"
                          className="absolute top-1.5 right-3 w-2 h-2 rounded-full bg-red-500 ring-2 ring-surface pointer-events-none"
                        />
                      )}
                  </button>
                </div>
              )}

              {activeTab === 'board' || activePlayer.status === 'rejected' ? (
                <BoardView
                  room={activeRoom}
                  player={activePlayer}
                  peerPredictions={approvedPlayers
                    .filter((p) => p.id !== activePlayer.id)
                    .flatMap((p) => p.guesses.map((g) => g.text.trim()))
                    .filter((text) => text.length > 0)}
                  recentGroups={recentGroups}
                  welcomeMode={boardWelcomeMode}
                  restoredNotice={restoredNotice}
                  coordinatorUnlocked={coordinatorUnlocked}
                  onDismissRestored={() => setRestoredNotice(null)}
                  onDismissWelcome={() => setWelcomeState(null)}
                  onOpenProfile={() => setProfileModalOpen(true)}
                  onOpenCoordinator={() => {
                    setCoordinatorInitialView('menu');
                    setCoordinatorOpen(true);
                  }}
                  onWithdrawn={handleWithdrawn}
                  onRestoreCoordinator={handleRestoreCoordinator}
                  onUpdateProfileAndReapply={handleUpdateProfileAndReapply}
                  onCelebrate={showCelebrateToast}
                  onGoHome={goHome}
                  unseenBingo={activeUnseenBingo}
                  onDismissUnseenBingo={handleDismissUnseenBingo}
                  possibleHits={activeRoomPlayerPossibleHits}
                  onClaimPossibleHit={handlePlayerClaimPossibleHit}
                  onSnoozePossibleHit={handlePlayerSnoozePossibleHit}
                  onDismissPossibleHit={handleDismissPossibleHitAction}
                />
              ) : activeTab === 'wall' ? (
                <GroupWallView
                  room={activeRoom}
                  approvedPlayers={approvedPlayers}
                  loading={approvedLoading}
                  currentPlayerId={activePlayer.id}
                  currentPlayerPending={activePlayer.status === 'pending'}
                  coordinatorUnlocked={coordinatorUnlocked}
                  onCelebrate={showCelebrateToast}
                  onDisputeSquare={handleDisputeSquareFromWall}
                  onReviewPlayerBoard={(targetPlayerId) => {
                    setCoordinatorInitialView('review-boards');
                    setCoordinatorInitialBoardId(targetPlayerId);
                    setCoordinatorOpen(true);
                  }}
                />
              ) : (
                <BanterView
                  room={activeRoom}
                  currentPlayer={activePlayer}
                  approvedPlayers={approvedPlayers}
                  messages={banterMessages}
                  loading={banterLoading}
                  error={banterError}
                  disputes={disputes}
                  disputesLoading={disputesLoading}
                  disputesError={disputesError}
                  selectedDisputeId={selectedDisputeId}
                  onSelectDispute={setSelectedDisputeId}
                  coordinatorUnlocked={coordinatorUnlocked}
                  draftQuote={banterDraftQuote}
                  onSetDraftQuote={setBanterDraftQuote}
                  onClearDraftQuote={() => setBanterDraftQuote(null)}
                  onCelebrate={showCelebrateToast}
                />
              )}
            </main>
          )}
        </div>
      </div>

      <MenuDrawer
        open={menuOpen}
        userProfile={userProfile}
        authEmail={authEmail}
        isSignedIn={Boolean(authUser)}
        showAdmin={showAdmin}
        adminPendingCount={adminPendingCount}
        seasonYear={activeRoom?.seasonYear}
        onClose={() => setMenuOpen(false)}
        onGoHome={goHome}
        onOpenMyCards={() => setMyCardsOpen(true)}
        onOpenProfile={() => {
          setProfileInitialSection('profile');
          setProfileModalOpen(true);
        }}
        onOpenNotifications={() => {
          setProfileInitialSection('notifications');
          setProfileModalOpen(true);
        }}
        onOpenRules={() => setRulesOpen(true)}
        onOpenAdmin={handleOpenUnifiedAdmin}
        onSignOut={handleSignOut}
      />

      <RulesModal
        open={rulesOpen}
        room={activeRoom}
        onClose={() => setRulesOpen(false)}
      />

      <MyCardsModal
        open={myCardsOpen}
        belowHeader={showHeader}
        recentGroups={recentGroups}
        currentUserId={authUid}
        onOpenRoom={(targetRoomCode) => {
          setMyCardsOpen(false);
          setActiveTab('board');
          openRoomWithSavedPlayer(targetRoomCode);
        }}
        onCelebrate={showCelebrateToast}
        onClose={() => setMyCardsOpen(false)}
      />

      <ProfileSettingsModal
        open={profileModalOpen}
        belowHeader={showHeader}
        profile={userProfile}
        authEmail={authEmail}
        isSignedIn={Boolean(authUser)}
        groups={recentGroups}
        activeRoom={activeRoom}
        activePlayer={activePlayer}
        initialSection={profileInitialSection}
        onClose={() => {
          setProfileModalOpen(false);
          setProfileInitialSection('profile');
        }}
        onSaveProfile={handleSaveProfile}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      <AdminPageModal
        open={adminHubOpen}
        belowHeader={showHeader}
        summary={adminHubSummary}
        loading={adminHubLoading}
        possibleHits={adminPossibleHits}
        possibleHitsLoading={adminPossibleHitsLoading}
        scanningPossibleHits={scanningPossibleHits}
        lastScanResult={lastScanResult}
        onRefresh={() => {
          void refreshAdminHub();
        }}
        onSelectItem={handleSelectAdminHubItem}
        onOpenGroupAdmin={handleOpenGroupAdminFromModal}
        onRunPossibleHitsScan={handleRunPossibleHitsScan}
        onClaimPossibleHitForPlayer={handleAdminClaimPossibleHit}
        onDismissPossibleHit={handleDismissPossibleHitAction}
        onInspectPossibleHitBoard={handleInspectPossibleHitBoard}
        onClose={() => setAdminHubOpen(false)}
      />

        {activeRoom && (
          <CoordinatorDrawer
            open={coordinatorOpen}
            initialView={coordinatorInitialView}
            initialSelectedBoardId={coordinatorInitialBoardId}
            room={activeRoom}
            unlocked={coordinatorUnlocked}
            pendingPlayers={pendingPlayers}
            approvedPlayers={approvedPlayers}
            rejectedPlayers={rejectedPlayers}
            disputes={disputes}
            currentPlayerId={activePlayerId}
            currentUserId={authUid}
            currentProfileEmail={authEmail || userProfile.email}
            canPromoteCoordinator={canPromoteCoordinator}
            adminSummary={adminHubSummary}
            adminSummaryLoading={adminHubLoading}
            onRefreshAdminSummary={() => {
              void refreshAdminHub();
            }}
            onSelectAdminItem={handleSelectAdminHubItem}
            onOpenPlayerBoard={(targetId) => navigate(activeRoom.code, targetId)}
            onPlayerRemoved={(removedId) => {
              setApprovedPlayers((prev) => prev.filter((p) => p.id !== removedId));
              setPendingPlayers((prev) => prev.filter((p) => p.id !== removedId));
              setRejectedPlayers((prev) => prev.filter((p) => p.id !== removedId));
              setRecentGroups(clearRecentGroupPlayer(activeRoom.code, removedId));
              setPossibleHitsVersion((v) => v + 1);
              if (playerId === removedId) {
                setPlayer(null);
              }
            }}
            onOpenTribunalDispute={(disputeId) => {
              setSelectedDisputeId(disputeId);
              setActiveTab('banter');
            }}
            onOpenA3Print={() => setPrintPreviewOpen(true)}
            onStartExportA3={() => setExportA3Open(true)}
            onCelebrate={showCelebrateToast}
            suspendEscape={exportA3Open || printPreviewOpen}
            onClose={() => {
              setCoordinatorOpen(false);
              setCoordinatorInitialView('menu');
              setCoordinatorInitialBoardId(null);
              void refreshAdminHub();
            }}
            onUnlock={handleUnlockCoordinator}
            onLockPanel={handleLockCoordinator}
            possibleHits={adminPossibleHits}
            possibleHitsLoading={adminPossibleHitsLoading}
            scanningPossibleHits={scanningPossibleHits}
            lastScanResult={lastScanResult}
            onRunPossibleHitsScan={handleRunPossibleHitsScan}
            onClaimPossibleHitForPlayer={handleAdminClaimPossibleHit}
            onDismissPossibleHit={handleDismissPossibleHitAction}
            onInspectPossibleHitBoard={handleInspectPossibleHitBoard}
          />
        )}

      </div>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 inset-x-4 z-[70] flex justify-center pointer-events-none print:hidden"
        >
          <div className="max-w-md rounded-2xl bg-surface/95 backdrop-blur-md border border-gold/80 shadow-xl px-4 py-3 text-sm font-semibold text-gold-bright flex items-center gap-2.5 animate-sheet-up">
            <Sparkles className="w-4 h-4 shrink-0 text-gold" aria-hidden="true" />
            <span>{toastMessage}</span>
          </div>
        </div>
      )}

      {activeRoom && (
        <ExportA3Modal
          open={exportA3Open}
          room={activeRoom}
          approvedPlayers={approvedPlayers}
          pendingCount={pendingPlayers.length}
          defaultCoordinatorEmail={coordinatorEmail}
          onClose={() => setExportA3Open(false)}
          onPagesReady={setPrintPages}
        />
      )}

      {activeRoom && (
        <A3PrintPreviewModal
          open={printPreviewOpen}
          room={activeRoom}
          approvedPlayers={approvedPlayers}
          onClose={() => setPrintPreviewOpen(false)}
          onDownloadPdf={() => {
            setPrintPreviewOpen(false);
            setExportA3Open(true);
          }}
        />
      )}

      {!printPreviewOpen && printPages.length > 0 && (
        <div className="hidden print:block bg-canvas">
          {printPages.map((dataUrl, index) => (
            <div
              key={index}
              className={`w-[420mm] h-[297mm] overflow-hidden bg-canvas ${
                index < printPages.length - 1 ? 'break-after-page' : ''
              }`}
            >
              <img
                src={dataUrl}
                alt={`${activeRoom?.name ?? 'Bells Bingo'} A3 sheet page ${index + 1} of ${printPages.length}`}
                referrerPolicy="no-referrer"
                className="block w-[420mm] h-[297mm]"
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-24 flex flex-col items-center justify-center text-center">
      <div
        aria-hidden="true"
        className="w-7 h-7 rounded-full border-2 border-line-strong border-t-gold animate-spin mb-4"
      />
      <p className="text-sm text-ink-muted">{label}</p>
    </main>
  );
}

function NotFoundCard({
  title,
  description,
  primaryLabel,
  onPrimary,
}: {
  title: string;
  description: string;
  primaryLabel: string;
  onPrimary: () => void;
}) {
  return (
    <main className="max-w-md mx-auto px-4 sm:px-6 py-20">
      <div className="bg-surface/95 backdrop-blur-sm border border-line rounded-3xl p-6 sm:p-8 text-center">
        <h1 className="text-2xl font-bold text-ink headline-balance mb-2">{title}</h1>
        <p className="text-sm text-ink-muted leading-relaxed mb-6">{description}</p>
        <button
          type="button"
          onClick={onPrimary}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors whitespace-nowrap"
        >
          {primaryLabel}
        </button>
      </div>
    </main>
  );
}
