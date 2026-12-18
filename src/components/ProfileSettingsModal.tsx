import { useEffect, useState, type FormEvent } from 'react';
import { Check, Loader2, LogIn, LogOut, X } from 'lucide-react';
import { LIMITS, type ProfileDraft, type UserProfile } from '../types/bingo';
import { formatFirestoreUserMessage } from '../lib/firebase';
import { isValidEmail } from '../lib/utils';
import { ProfilePhotoPicker } from './ProfilePhotoPicker';

interface ProfileSettingsModalProps {
  open: boolean;
  belowHeader: boolean;
  profile: UserProfile;
  authEmail: string | null;
  isSignedIn: boolean;
  onClose: () => void;
  onSaveProfile: (draft: ProfileDraft) => Promise<{ updatedGroups: number }>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ProfileSettingsModal({
  open,
  belowHeader,
  profile,
  authEmail,
  isSignedIn,
  onClose,
  onSaveProfile,
  onSignIn,
  onSignOut,
}: ProfileSettingsModalProps) {
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [photoUrl, setPhotoUrl] = useState<string | null>(profile.photoUrl);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(profile.name);
      setEmail(profile.email);
      setPhotoUrl(profile.photoUrl);
      setError(null);
      setPhotoError(null);
      setSavedMessage(null);
    }
  }, [open, profile.name, profile.email, profile.photoUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMessage(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) {
      setError('Enter your name.');
      return;
    }
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      setError('Enter a valid email address, or leave it blank.');
      return;
    }

    setSaving(true);
    try {
      const { updatedGroups } = await onSaveProfile({
        name: trimmedName,
        email: trimmedEmail,
        photoUrl,
      });
      setSavedMessage(
        updatedGroups > 0
          ? `Saved and updated across ${updatedGroups} ${updatedGroups === 1 ? 'group' : 'groups'}.`
          : 'Profile saved.',
      );
    } catch (err) {
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignIn = async () => {
    setError(null);
    setSavedMessage(null);
    setAuthBusy(true);
    try {
      await onSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in right now.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setError(null);
    setSavedMessage(null);
    setAuthBusy(true);
    try {
      await onSignOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out right now.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      className={`fixed inset-x-0 bottom-0 flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        belowHeader ? 'top-14 z-40' : 'inset-y-0 z-50'
      }`}
    >
      <button
        type="button"
        aria-label="Close profile settings"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      <div
        className={`relative w-full sm:max-w-md bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up ${
          belowHeader
            ? 'max-h-[calc(100dvh-4.25rem)] sm:max-h-[calc(100dvh-6rem)]'
            : 'max-h-[92dvh]'
        }`}
      >
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 id="profile-modal-title" className="text-xl sm:text-2xl font-bold text-ink">
                Edit Profile
              </h2>
              <p className="text-xs sm:text-sm text-ink-subtle mt-0.5">
                Reused across every group you create or join.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <ProfilePhotoPicker
              name={name}
              photoUrl={photoUrl}
              processing={processingPhoto}
              error={photoError}
              onProcessingChange={setProcessingPhoto}
              onChange={(next) => {
                setPhotoUrl(next);
                setSavedMessage(null);
              }}
              onError={setPhotoError}
            />

            <div>
              <label
                htmlFor="profile-settings-name"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Your Name
              </label>
              <input
                id="profile-settings-name"
                type="text"
                required
                autoComplete="name"
                maxLength={LIMITS.PLAYER_NAME_MAX}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setSavedMessage(null);
                }}
                placeholder="e.g. Jordan Lee"
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
              />
            </div>

            <div>
              <label
                htmlFor="profile-settings-email"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Email (optional — to save your return link)
              </label>
              <input
                id="profile-settings-email"
                type="email"
                autoComplete="email"
                maxLength={LIMITS.PLAYER_EMAIL_MAX}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setSavedMessage(null);
                }}
                placeholder="jordan@example.com"
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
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

            {savedMessage && (
              <p
                role="status"
                className="text-sm text-pine-ink bg-pine-soft border border-pine-line rounded-xl px-3.5 py-2.5 flex items-center gap-2"
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{savedMessage}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={saving || processingPhoto || authBusy}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </form>

          <div className="pt-5 border-t border-line">
            <h3 className="text-sm font-semibold text-ink mb-1">Account sync</h3>
            {isSignedIn ? (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                  Signed in as{' '}
                  <span className="text-ink font-medium break-all">{authEmail || 'Google account'}</span>
                  . Your profile and group memberships sync automatically across devices.
                </p>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignOut}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink-muted text-xs sm:text-sm font-medium hover:text-ink hover:border-gold/50 disabled:opacity-60 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                >
                  {authBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>Sign out</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                  Saved on this device right now. Sign in with Google to keep one synced profile
                  and open your groups automatically on any device.
                </p>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignIn}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/60 hover:bg-surface-elevated disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {authBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
                  )}
                  <span>Sign in with Google</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
