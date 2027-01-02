import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ChevronRight, Eye, EyeOff, Layers, Loader2, Pencil, ShieldCheck, User, X } from 'lucide-react';
import {
  LIMITS,
  type Player,
  type ProfileDraft,
  type RecentGroup,
  type Room,
  type UserProfile,
} from '../types/bingo';
import { createRoom, fetchRoom, type PossibleHitWithContext } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  isValidEmail,
  normalizeRoomCode,
  normalizeSeasonYear,
  type UnseenBingoSummary,
} from '../lib/utils';
import { GoldenBellsEmblem } from './FestiveBackdrop';
import { NewBingoTag } from './NewBingoTag';
import { PlayerAvatar } from './PlayerAvatar';
import { PossibleBingoBanner } from './PossibleBingoBanner';
import { ProfilePhotoPicker } from './ProfilePhotoPicker';

export type HomeMode = 'landing' | 'create' | 'join';

interface HomeViewProps {
  mode: HomeMode;
  onModeChange: (mode: HomeMode) => void;
  onRoomCreated: (created: { room: Room; player: Player }) => void;
  onJoinCodeResolved: (roomCode: string) => void;
  recentGroups: RecentGroup[];
  onOpenRecentGroup: (group: RecentGroup) => void;
  onRemoveRecentGroup: (roomCode: string) => void;
  userProfile: UserProfile;
  authUserId: string | null;
  onOpenProfile: () => void;
  onSaveProfile: (draft: ProfileDraft) => Promise<{ updatedGroups: number }>;
  unseenBingosByRoom?: Record<string, UnseenBingoSummary>;
  showAdminHub?: boolean;
  adminHubPendingCount?: number;
  adminRoomCodes?: string[];
  onOpenAdminHub?: () => void;
  onOpenReviewAll?: () => void;
  possibleHits?: PossibleHitWithContext[];
  onClaimPossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
  onSnoozePossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
  onDismissPossibleHit?: (item: PossibleHitWithContext) => Promise<void>;
  onOpenPossibleHitGroup?: (roomCode: string, playerId: string) => void;
}

export function HomeView({
  mode,
  onModeChange,
  onRoomCreated,
  onJoinCodeResolved,
  recentGroups,
  onOpenRecentGroup,
  onRemoveRecentGroup,
  userProfile,
  authUserId,
  onOpenProfile,
  onSaveProfile,
  unseenBingosByRoom = {},
  showAdminHub = false,
  adminHubPendingCount = 0,
  adminRoomCodes = [],
  onOpenAdminHub,
  onOpenReviewAll,
  possibleHits = [],
  onClaimPossibleHit,
  onSnoozePossibleHit,
  onDismissPossibleHit,
  onOpenPossibleHitGroup,
}: HomeViewProps) {
  const hasSavedProfile = userProfile.name.trim().length > 0;

  const [groupName, setGroupName] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [squareCount, setSquareCount] = useState<number>(LIMITS.SQUARE_COUNT_DEFAULT);
  const [seasonYearInput, setSeasonYearInput] = useState<string>(
    String(LIMITS.DEFAULT_SEASON_YEAR),
  );
  const [submissionDeadlineAt, setSubmissionDeadlineAt] = useState<string>('');
  const [showPin, setShowPin] = useState(true);
  const [creatorName, setCreatorName] = useState(userProfile.name);
  const [creatorEmail, setCreatorEmail] = useState(userProfile.email);
  const [creatorPhotoUrl, setCreatorPhotoUrl] = useState<string | null>(userProfile.photoUrl);
  const [editingProfileInline, setEditingProfileInline] = useState(!hasSavedProfile);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [joinCode, setJoinCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync draft fields whenever the saved profile loads/changes and user isn't editing inline.
  useEffect(() => {
    if (!editingProfileInline || mode !== 'create') {
      setCreatorName(userProfile.name);
      setCreatorEmail(userProfile.email);
      setCreatorPhotoUrl(userProfile.photoUrl);
    }
  }, [userProfile.name, userProfile.email, userProfile.photoUrl, editingProfileInline, mode]);

  useEffect(() => {
    if (mode === 'create') {
      setEditingProfileInline(userProfile.name.trim().length === 0);
    }
  }, [mode, userProfile.name]);

  const switchMode = (next: HomeMode) => {
    setError(null);
    setPhotoError(null);
    onModeChange(next);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedGroupName = groupName.trim();
    const effectiveName = (editingProfileInline ? creatorName : userProfile.name).trim();
    const effectiveEmail = (editingProfileInline ? creatorEmail : userProfile.email).trim();
    const effectivePhoto = editingProfileInline ? creatorPhotoUrl : userProfile.photoUrl;

    if (!trimmedGroupName) {
      setError('Enter a name for your group.');
      return;
    }
    if (!LIMITS.ADMIN_PIN_PATTERN.test(adminPin)) {
      setError('Choose a 4-digit numeric Admin PIN.');
      return;
    }
    if (!effectiveName) {
      setEditingProfileInline(true);
      setError('Enter your name so we can set up your board.');
      return;
    }
    if (effectiveEmail && !isValidEmail(effectiveEmail)) {
      setEditingProfileInline(true);
      setError('Enter a valid email address, or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      await onSaveProfile({
        name: effectiveName,
        email: effectiveEmail,
        photoUrl: effectivePhoto,
      });

      const parsedYear = Number(seasonYearInput.trim());
      const resolvedSeasonYear =
        seasonYearInput.trim().length > 0 &&
        Number.isInteger(parsedYear) &&
        parsedYear >= LIMITS.SEASON_YEAR_MIN &&
        parsedYear <= LIMITS.SEASON_YEAR_MAX
          ? parsedYear
          : normalizeSeasonYear(LIMITS.DEFAULT_SEASON_YEAR);

      const cleanDeadline = submissionDeadlineAt.trim();
      if (cleanDeadline && !LIMITS.FINISH_AT_PATTERN.test(cleanDeadline)) {
        setError('Enter a valid submission deadline date and time.');
        setSubmitting(false);
        return;
      }

      const created = await createRoom({
        groupName: trimmedGroupName,
        adminPin,
        creatorName: effectiveName,
        creatorEmail: effectiveEmail,
        creatorPhotoUrl: effectivePhoto,
        creatorUserId: authUserId,
        squareCount,
        seasonYear: resolvedSeasonYear,
        submissionDeadlineAt: cleanDeadline || null,
      });
      setGroupName('');
      setAdminPin('');
      setSquareCount(LIMITS.SQUARE_COUNT_DEFAULT);
      setSeasonYearInput(String(LIMITS.DEFAULT_SEASON_YEAR));
      setSubmissionDeadlineAt('');
      setPhotoError(null);
      setEditingProfileInline(false);
      onRoomCreated(created);
    } catch (err) {
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const code = normalizeRoomCode(joinCode);
    if (!LIMITS.ROOM_CODE_PATTERN.test(code)) {
      setError('Enter a valid room code (like XMAS26).');
      return;
    }
    setSubmitting(true);
    try {
      const room = await fetchRoom(code);
      if (!room) {
        setError(`No group found with code ${code}. Double-check with your Group Admin.`);
        return;
      }
      setJoinCode('');
      onJoinCodeResolved(room.code);
    } catch (err) {
      setError(formatFirestoreUserMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'landing') {
    return (
      <main className="min-h-screen flex items-center justify-center px-5 py-16">
        <section className="w-full max-w-md flex flex-col items-center text-center animate-sheet-up">
          <GoldenBellsEmblem className="w-20 h-14 sm:w-24 sm:h-16 mb-3" />
          <h1 className="text-[clamp(2.75rem,9vw,4.5rem)] font-bold leading-none tracking-tight text-ink headline-balance">
            Bells Bingo
          </h1>
          <div className="mt-3.5 inline-flex items-center px-4 py-1 rounded-full bg-gold-soft/90 border border-gold/80 shadow-[0_0_24px_rgba(228,189,98,0.22)]">
            <span className="font-display text-lg sm:text-xl font-bold tracking-[0.2em] text-gold-bright font-tabular pl-[0.2em]">
              {LIMITS.DEFAULT_SEASON_YEAR}
            </span>
          </div>
          <p className="mt-4 mb-9 text-sm sm:text-base text-ink-muted tracking-wide">
            Predict the year before the bells.
          </p>

          <div className="w-full max-w-sm flex flex-col gap-3.5">
            <button
              type="button"
              onClick={() => switchMode('create')}
              className="w-full min-h-[56px] px-6 py-4 rounded-2xl bg-gold text-gold-ink text-base font-semibold hover:bg-gold-hover active:scale-[0.99] transition whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold"
            >
              Create Bingo Group
            </button>
            <button
              type="button"
              onClick={() => switchMode('join')}
              className="w-full min-h-[56px] px-6 py-4 rounded-2xl bg-surface/90 border border-gold/45 text-ink text-base font-semibold hover:bg-surface-muted hover:border-gold active:scale-[0.99] transition whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold"
            >
              Join Bingo Group
            </button>
          </div>

          <div className="mt-5 w-full max-w-sm flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={onOpenProfile}
              aria-label={
                hasSavedProfile
                  ? `${userProfile.name} — Open profile and settings`
                  : 'Open profile and account settings'
              }
              className="min-h-[40px] max-w-full px-3.5 py-1.5 rounded-xl text-xs sm:text-sm text-ink-muted hover:text-gold-bright hover:bg-surface/75 transition-colors inline-flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-gold"
            >
              {hasSavedProfile ? (
                <>
                  <PlayerAvatar
                    name={userProfile.name}
                    photoUrl={userProfile.photoUrl}
                    size="xs"
                  />
                  <span className="truncate max-w-[220px] text-ink font-medium">
                    {userProfile.name}
                  </span>
                </>
              ) : (
                <>
                  <User className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">Profile &amp; account</span>
                </>
              )}
            </button>

            {((recentGroups.length > 0 && onOpenReviewAll) ||
              (showAdminHub && onOpenAdminHub)) && (
              <div
                className={`w-full grid gap-2.5 ${
                  recentGroups.length > 0 &&
                  onOpenReviewAll &&
                  showAdminHub &&
                  onOpenAdminHub
                    ? 'grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                {recentGroups.length > 0 && onOpenReviewAll && (
                  <button
                    type="button"
                    onClick={onOpenReviewAll}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-line-strong bg-surface/85 text-xs sm:text-sm font-medium text-ink hover:border-gold/60 hover:text-gold-bright transition-colors inline-flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-gold"
                  >
                    <Layers className="w-4 h-4 shrink-0 text-gold" aria-hidden="true" />
                    <span className="whitespace-nowrap">Review All</span>
                  </button>
                )}
                {showAdminHub && onOpenAdminHub && (
                  <button
                    type="button"
                    onClick={onOpenAdminHub}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-gold/35 bg-surface/80 text-xs sm:text-sm font-medium text-gold-bright hover:border-gold/70 hover:bg-surface transition-colors inline-flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-gold"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0 text-gold" aria-hidden="true" />
                    <span className="whitespace-nowrap">Admin</span>
                    {adminHubPendingCount > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gold text-gold-ink text-[11px] font-bold font-tabular inline-flex items-center justify-center">
                        {adminHubPendingCount}
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {possibleHits.length > 0 &&
            onClaimPossibleHit &&
            onSnoozePossibleHit &&
            onDismissPossibleHit && (
              <div className="w-full max-w-sm mt-5">
                <PossibleBingoBanner
                  items={possibleHits}
                  showGroupName
                  onClaim={onClaimPossibleHit}
                  onSnooze={onSnoozePossibleHit}
                  onDismiss={onDismissPossibleHit}
                  onOpenGroup={onOpenPossibleHitGroup}
                />
              </div>
            )}

          {recentGroups.length > 0 && (() => {
            const adminCodeSet = new Set(adminRoomCodes.map((c) => c.trim().toUpperCase()));
            const adminGroups = recentGroups.filter(
              (g) => g.isCoordinator || adminCodeSet.has(g.roomCode.trim().toUpperCase()),
            );
            const memberGroups = recentGroups.filter(
              (g) => !g.isCoordinator && !adminCodeSet.has(g.roomCode.trim().toUpperCase()),
            );
            const renderGroupList = (groups: RecentGroup[], isAdminSection: boolean) => (
              <ul className="rounded-2xl bg-surface/85 backdrop-blur-sm border border-line divide-y divide-line overflow-hidden">
                {groups.map((group) => {
                  const metaParts = [
                    group.playerName,
                    isAdminSection ? 'Admin' : null,
                    group.roomCode,
                  ].filter(Boolean);
                  return (
                    <li key={group.roomCode} className="flex items-center min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenRecentGroup(group)}
                        className="flex-1 min-w-0 min-h-[56px] pl-4 pr-2 py-3 text-left flex items-center justify-between gap-3 hover:bg-surface-elevated/80 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink truncate">
                            {group.roomName}
                          </p>
                          {unseenBingosByRoom[group.roomCode] && (
                            <div className="mt-1">
                              <NewBingoTag
                                summary={unseenBingosByRoom[group.roomCode]}
                                size="xs"
                              />
                            </div>
                          )}
                          <p className="text-xs text-ink-subtle font-tabular truncate mt-0.5">
                            {metaParts.join(' · ')}
                          </p>
                        </div>
                        <ChevronRight
                          className="w-4 h-4 text-ink-subtle shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveRecentGroup(group.roomCode)}
                        aria-label={`Remove ${group.roomName} from your groups`}
                        title="Remove shortcut"
                        className="min-h-[44px] min-w-[40px] mr-1 flex items-center justify-center rounded-lg text-ink-subtle hover:text-rose-accent hover:bg-rose-bg/70 transition-colors shrink-0"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            );

            return (
              <div className="w-full max-w-sm mt-8 pt-7 border-t border-line/80 text-left space-y-5">
                {adminGroups.length > 0 && (
                  <section aria-label="Your Groups — Admin">
                    <p className="text-xs font-medium text-ink-subtle mb-2.5 px-1 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-gold shrink-0" aria-hidden="true" />
                      <span>Your Groups — Admin</span>
                    </p>
                    {renderGroupList(adminGroups, true)}
                  </section>
                )}
                {memberGroups.length > 0 && (
                  <section aria-label="Your Groups — Member">
                    <p className="text-xs font-medium text-ink-subtle mb-2.5 px-1">
                      Your Groups — Member
                    </p>
                    {renderGroupList(memberGroups, false)}
                  </section>
                )}
              </div>
            );
          })()}
        </section>
      </main>
    );
  }

  return (
    <main className="max-w-md mx-auto px-4 sm:px-6 pt-8 pb-20 sm:pt-12">
      {mode === 'create' && (
        <section className="w-full bg-surface/95 backdrop-blur-sm border border-line rounded-3xl p-6 sm:p-8 animate-sheet-up">
          <button
            type="button"
            onClick={() => switchMode('landing')}
            className="min-h-[40px] -ml-1.5 px-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-gold-bright mb-4 transition-colors whitespace-nowrap rounded-lg focus-visible:outline-2 focus-visible:outline-gold"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Back</span>
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance mb-6">
            Create Bingo Group
          </h1>

          <form onSubmit={handleCreate} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="group-name"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Group Name
              </label>
              <input
                id="group-name"
                type="text"
                required
                autoFocus
                maxLength={LIMITS.ROOM_NAME_MAX}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={`e.g. Edinburgh Crew ${LIMITS.DEFAULT_SEASON_YEAR}`}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
              />
            </div>

            <div>
              <label
                htmlFor="season-year"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Season Year <span className="text-ink-subtle font-normal">(optional)</span>
              </label>
              <input
                id="season-year"
                type="number"
                inputMode="numeric"
                min={LIMITS.SEASON_YEAR_MIN}
                max={LIMITS.SEASON_YEAR_MAX}
                value={seasonYearInput}
                onChange={(e) => setSeasonYearInput(e.target.value.slice(0, 4))}
                placeholder={String(LIMITS.DEFAULT_SEASON_YEAR)}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong text-sm font-mono font-tabular text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
              />
              <p className="text-xs text-ink-subtle mt-1.5">
                Defaults to {LIMITS.DEFAULT_SEASON_YEAR} — set to {LIMITS.DEFAULT_SEASON_YEAR + 1} for next season.
              </p>
            </div>

            <div>
              <label
                htmlFor="submission-deadline"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Bingo Card Submission Deadline <span className="text-ink-subtle font-normal">(optional)</span>
              </label>
              <input
                id="submission-deadline"
                type="datetime-local"
                value={submissionDeadlineAt}
                onChange={(e) => setSubmissionDeadlineAt(e.target.value)}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong text-sm font-tabular text-ink focus:outline-none focus:border-gold"
              />
              <p className="text-xs text-ink-subtle mt-1.5">
                Local time. Great if your group wants to start later in the year — we&apos;ll include it in submission reminders.
              </p>
            </div>

            <div>
              <label
                htmlFor="admin-pin"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                4-Digit Admin PIN
              </label>
              <div className="relative">
                <input
                  id="admin-pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  maxLength={4}
                  pattern="[0-9]{4}"
                  value={adminPin}
                  onChange={(e) =>
                    setAdminPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder={String(LIMITS.DEFAULT_SEASON_YEAR)}
                  className="w-full min-h-[48px] pl-4 pr-12 py-3 rounded-xl bg-canvas border border-line-strong font-mono text-base tracking-[0.35em] font-tabular text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink"
                >
                  {showPin ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="text-xs text-ink-subtle mt-1.5">
                Used to unlock Group Admin controls on another device.
              </p>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <span
                  id="square-count-label"
                  className="text-sm font-medium text-ink"
                >
                  Squares per board
                </span>
                <span className="text-xs text-gold-bright font-medium font-tabular">
                  {squareCount} predictions
                </span>
              </div>
              <div
                role="radiogroup"
                aria-labelledby="square-count-label"
                className="grid grid-cols-8 gap-1.5"
              >
                {Array.from(
                  { length: LIMITS.SQUARE_COUNT_MAX - LIMITS.SQUARE_COUNT_MIN + 1 },
                  (_, i) => LIMITS.SQUARE_COUNT_MIN + i,
                ).map((count) => {
                  const selected = squareCount === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSquareCount(count)}
                      className={`min-h-[42px] rounded-xl border text-sm font-semibold font-tabular transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                        selected
                          ? 'bg-gold text-gold-ink border-gold'
                          : 'bg-canvas border-line-strong text-ink-muted hover:text-ink hover:border-gold/55'
                      }`}
                    >
                      {count}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-ink-subtle mt-1.5 leading-relaxed">
                10 recommended for a livelier leaderboard. You can adjust this later in the Admin
                Panel before anyone&apos;s board is approved.
              </p>
            </div>

            <div className="pt-4 border-t border-line space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-gold-bright">
                  Your Group Admin profile
                </p>
                {hasSavedProfile && editingProfileInline && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreatorName(userProfile.name);
                      setCreatorEmail(userProfile.email);
                      setCreatorPhotoUrl(userProfile.photoUrl);
                      setPhotoError(null);
                      setEditingProfileInline(false);
                    }}
                    className="text-xs font-medium text-ink-muted hover:text-ink whitespace-nowrap"
                  >
                    Use saved
                  </button>
                )}
              </div>

              {hasSavedProfile && !editingProfileInline ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-canvas/85 border border-line-strong">
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerAvatar
                        name={userProfile.name}
                        photoUrl={userProfile.photoUrl}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate">
                          {userProfile.name}
                        </p>
                        <p className="text-xs text-ink-subtle truncate">
                          {userProfile.email || 'No email added'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingProfileInline(true)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-surface-muted border border-line-strong text-xs font-medium text-ink hover:border-gold/60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3.5 h-3.5 text-gold-bright" aria-hidden="true" />
                      <span>Edit Profile</span>
                    </button>
                  </div>
                  <p className="text-xs text-ink-subtle">
                    You&apos;ll be added automatically as an approved Group Admin.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <ProfilePhotoPicker
                    name={creatorName}
                    photoUrl={creatorPhotoUrl}
                    processing={processingPhoto}
                    error={photoError}
                    onProcessingChange={setProcessingPhoto}
                    onChange={setCreatorPhotoUrl}
                    onError={setPhotoError}
                  />

                  <div>
                    <label
                      htmlFor="creator-name"
                      className="block text-sm font-medium text-ink mb-1.5"
                    >
                      Your Name
                    </label>
                    <input
                      id="creator-name"
                      type="text"
                      required
                      autoComplete="name"
                      maxLength={LIMITS.PLAYER_NAME_MAX}
                      value={creatorName}
                      onChange={(e) => setCreatorName(e.target.value)}
                      placeholder="e.g. Jordan Lee"
                      className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="creator-email"
                      className="block text-sm font-medium text-ink mb-1.5"
                    >
                      Email address <span className="text-ink-subtle font-normal">(optional)</span>
                    </label>
                    <input
                      id="creator-email"
                      type="email"
                      autoComplete="email"
                      maxLength={LIMITS.PLAYER_EMAIL_MAX}
                      value={creatorEmail}
                      onChange={(e) => setCreatorEmail(e.target.value)}
                      placeholder="jordan@example.com"
                      className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                    />
                    <p className="text-xs text-ink-subtle mt-1.5 leading-snug">
                      Optional — no automated emails. Only used when you click &ldquo;Email me my
                      link&rdquo; or an Admin manually resends your link.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {error && (
              <p
                role="alert"
                className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || processingPhoto}
              className="w-full min-h-[52px] px-5 py-3.5 rounded-xl bg-gold text-gold-ink text-base font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{submitting ? 'Creating group...' : 'Create Bingo Group'}</span>
            </button>
          </form>
        </section>
      )}

      {mode === 'join' && (
        <section className="w-full bg-surface/95 backdrop-blur-sm border border-line rounded-3xl p-6 sm:p-8 animate-sheet-up">
          <button
            type="button"
            onClick={() => switchMode('landing')}
            className="min-h-[40px] -ml-1.5 px-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-gold-bright mb-4 transition-colors whitespace-nowrap rounded-lg focus-visible:outline-2 focus-visible:outline-gold"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Back</span>
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance mb-6">
            Join Bingo Group
          </h1>

          <form onSubmit={handleJoin} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="room-code"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Room Code
              </label>
              <input
                id="room-code"
                type="text"
                required
                autoFocus
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="e.g. XMAS26"
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong font-mono text-base uppercase tracking-[0.18em] text-ink placeholder:text-ink-subtle placeholder:normal-case placeholder:tracking-normal focus:outline-none focus:border-gold"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{submitting ? 'Finding group...' : 'Continue'}</span>
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
