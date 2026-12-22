import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2, LogIn, Pencil, ShieldCheck } from 'lucide-react';
import { LIMITS, type Player, type ProfileDraft, type Room, type UserProfile } from '../types/bingo';
import { joinRoom } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import { isValidEmail } from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';
import { ProfilePhotoPicker } from './ProfilePhotoPicker';
import { RoomCodeBadge } from './RoomCodeBadge';

interface JoinViewProps {
  room: Room;
  userProfile: UserProfile;
  authUserId: string | null;
  coordinatorUnlocked: boolean;
  onSaveProfile: (draft: ProfileDraft) => Promise<{ updatedGroups: number }>;
  onSignIn: () => Promise<void>;
  onOpenCoordinator: () => void;
  onJoined: (result: { player: Player; alreadyExisted: boolean }) => void;
  onGoHome: () => void;
}

export function JoinView({
  room,
  userProfile,
  authUserId,
  coordinatorUnlocked,
  onSaveProfile,
  onSignIn,
  onOpenCoordinator,
  onJoined,
  onGoHome,
}: JoinViewProps) {
  const hasSavedProfile = userProfile.name.trim().length > 0;

  const [editingProfile, setEditingProfile] = useState(!hasSavedProfile);
  const [name, setName] = useState(userProfile.name);
  const [email, setEmail] = useState(userProfile.email);
  const [photoUrl, setPhotoUrl] = useState<string | null>(userProfile.photoUrl);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prevHasSavedRef = useRef(hasSavedProfile);

  useEffect(() => {
    if (!editingProfile) {
      setName(userProfile.name);
      setEmail(userProfile.email);
      setPhotoUrl(userProfile.photoUrl);
    }
  }, [userProfile.name, userProfile.email, userProfile.photoUrl, editingProfile]);

  useEffect(() => {
    if (!prevHasSavedRef.current && hasSavedProfile) {
      setName(userProfile.name);
      setEmail(userProfile.email);
      setPhotoUrl(userProfile.photoUrl);
      setEditingProfile(false);
    }
    prevHasSavedRef.current = hasSavedProfile;
  }, [hasSavedProfile, userProfile.name, userProfile.email, userProfile.photoUrl]);

  const submitJoin = async (draft: ProfileDraft) => {
    setError(null);
    const trimmedName = draft.name.trim();
    const trimmedEmail = draft.email.trim();
    if (!trimmedName) {
      setError('Enter your name.');
      return;
    }
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      setError('Enter a valid email address, or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      await onSaveProfile({
        name: trimmedName,
        email: trimmedEmail,
        photoUrl: draft.photoUrl,
      });
      const result = await joinRoom(room.code, {
        name: trimmedName,
        email: trimmedEmail,
        photoUrl: draft.photoUrl,
        userId: authUserId,
        squareCount: room.squareCount,
      });
      onJoined(result);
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

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitJoin({ name, email, photoUrl });
  };

  const handleSignIn = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await onSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in right now.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-4 sm:px-6 pt-10 pb-20 sm:pt-14">
      <div className="bg-surface/95 backdrop-blur-sm border border-line rounded-3xl p-6 sm:p-8 animate-sheet-up">
        <button
          type="button"
          onClick={onGoHome}
          className="min-h-[40px] -ml-1.5 px-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-gold-bright mb-4 transition-colors whitespace-nowrap rounded-lg focus-visible:outline-2 focus-visible:outline-gold"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Home</span>
        </button>
        <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance mb-3">
          Join {room.name}
        </h1>
        <div className="mb-6">
          <RoomCodeBadge roomCode={room.code} size="md" />
        </div>

        {coordinatorUnlocked && (
          <div className="mb-5 rounded-2xl bg-gold-soft border border-gold/45 p-3.5 text-xs sm:text-sm text-ink-muted flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-snug">
                Group Captain access is unlocked. Already have a board in this group?
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenCoordinator}
              className="text-xs font-semibold text-gold-bright hover:underline whitespace-nowrap shrink-0 mt-0.5"
            >
              Open panel
            </button>
          </div>
        )}

        {hasSavedProfile && !editingProfile ? (
          <div className="space-y-5">
            <div className="rounded-2xl bg-canvas/85 border border-line-strong p-4">
              <div className="flex items-center justify-between gap-3 mb-3">
                <p className="text-xs font-medium text-ink-subtle">Joining as</p>
                <button
                  type="button"
                  onClick={() => {
                    setName(userProfile.name);
                    setEmail(userProfile.email);
                    setPhotoUrl(userProfile.photoUrl);
                    setError(null);
                    setEditingProfile(true);
                  }}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-surface-muted border border-line-strong text-xs font-medium text-ink hover:border-gold/60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5 text-gold-bright" aria-hidden="true" />
                  <span>Edit Profile</span>
                </button>
              </div>
              <div className="flex items-center gap-3.5 min-w-0">
                <PlayerAvatar
                  name={userProfile.name}
                  photoUrl={userProfile.photoUrl}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="text-base font-semibold text-ink truncate">{userProfile.name}</p>
                  <p className="text-xs sm:text-sm text-ink-subtle truncate mt-0.5">
                    {userProfile.email || 'No email added'}
                  </p>
                </div>
              </div>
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
              type="button"
              disabled={submitting || signingIn}
              onClick={() =>
                void submitJoin({
                  name: userProfile.name,
                  email: userProfile.email,
                  photoUrl: userProfile.photoUrl,
                })
              }
              className="w-full min-h-[52px] px-5 py-3.5 rounded-xl bg-gold text-gold-ink text-base font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{submitting ? 'Joining...' : 'Request to Join'}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} className="space-y-5" noValidate>
            <ProfilePhotoPicker
              name={name}
              photoUrl={photoUrl}
              processing={processingPhoto}
              error={photoError}
              onProcessingChange={setProcessingPhoto}
              onChange={setPhotoUrl}
              onError={setPhotoError}
            />

            <div>
              <label htmlFor="player-name" className="block text-sm font-medium text-ink mb-1.5">
                Name
              </label>
              <input
                id="player-name"
                type="text"
                required
                autoFocus
                autoComplete="name"
                maxLength={LIMITS.PLAYER_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Jordan Lee"
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
              />
            </div>

            <div>
              <label htmlFor="player-email" className="block text-sm font-medium text-ink mb-1.5">
                Email (optional — to save your return link)
              </label>
              <input
                id="player-email"
                type="email"
                autoComplete="email"
                maxLength={LIMITS.PLAYER_EMAIL_MAX}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jordan@example.com"
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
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

            <div className="flex flex-col gap-2.5">
              <button
                type="submit"
                disabled={submitting || processingPhoto || signingIn}
                className="w-full min-h-[52px] px-5 py-3.5 rounded-xl bg-gold text-gold-ink text-base font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>
                  {submitting
                    ? 'Joining...'
                    : hasSavedProfile
                      ? 'Save Profile & Request to Join'
                      : 'Request to Join'}
                </span>
              </button>
              {hasSavedProfile && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setName(userProfile.name);
                    setEmail(userProfile.email);
                    setPhotoUrl(userProfile.photoUrl);
                    setError(null);
                    setPhotoError(null);
                    setEditingProfile(false);
                  }}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}

        {!authUserId && (
          <div className="mt-6 pt-5 border-t border-line text-center">
            <button
              type="button"
              disabled={signingIn || submitting}
              onClick={handleSignIn}
              className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium text-ink-muted hover:text-gold-bright transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              {signingIn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogIn className="w-3.5 h-3.5 text-gold-bright" aria-hidden="true" />
              )}
              <span>Already joined? Sign in with Google</span>
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
