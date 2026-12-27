import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Check, Loader2, LogIn, LogOut, X } from 'lucide-react';
import {
  LIMITS,
  type CaptainDigestFrequency,
  type NotificationPreferences,
  type ProfileDraft,
  type UserProfile,
} from '../types/bingo';
import { formatFirestoreUserMessage } from '../lib/firebase';
import { isValidEmail, normalizeNotificationPreferences } from '../lib/utils';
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

const CAPTAIN_DIGEST_OPTIONS: ReadonlyArray<{
  value: CaptainDigestFrequency;
  label: string;
  description: string;
}> = [
  {
    value: 'threshold_or_weekly',
    label: 'When 5+ pending or Weekly (Default)',
    description: 'Only alerts you right away when 5+ items pile up, or once a week.',
  },
  {
    value: 'weekly',
    label: 'Weekly only',
    description: 'One calm summary per week across all your groups.',
  },
  {
    value: 'daily',
    label: 'Daily digest',
    description: 'One summary per day whenever anything needs review.',
  },
  {
    value: 'off',
    label: 'Off',
    description: 'No Captain or Vice Captain emails — check the Admin Hub instead.',
  },
];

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
  const [notifications, setNotifications] = useState<NotificationPreferences>(() =>
    normalizeNotificationPreferences(profile.notifications),
  );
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
      setNotifications(normalizeNotificationPreferences(profile.notifications));
      setError(null);
      setPhotoError(null);
      setSavedMessage(null);
    }
  }, [open, profile.name, profile.email, profile.photoUrl, profile.notifications]);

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
        notifications,
      });
      setSavedMessage(
        updatedGroups > 0
          ? `Saved profile & notifications across ${updatedGroups} ${updatedGroups === 1 ? 'group' : 'groups'}.`
          : 'Profile & notifications saved.',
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
                Profile &amp; Settings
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

            {/* Notifications Section */}
            <div className="pt-4 border-t border-line space-y-4">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-gold-bright shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">Notifications</h3>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-ink-muted">
                  As Captain / Vice Captain
                </p>
                <div role="radiogroup" aria-label="Captain digest email frequency" className="space-y-1.5">
                  {CAPTAIN_DIGEST_OPTIONS.map((option) => {
                    const selected = notifications.captainDigestFrequency === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => {
                          setNotifications((prev) => ({
                            ...prev,
                            captainDigestFrequency: option.value,
                          }));
                          setSavedMessage(null);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors flex items-start gap-2.5 ${
                          selected
                            ? 'bg-gold-soft/60 border-gold/80 text-ink'
                            : 'bg-canvas/70 border-line hover:border-line-strong text-ink-muted hover:text-ink'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                            selected ? 'border-gold bg-gold' : 'border-line-strong'
                          }`}
                        >
                          {selected && <span className="w-1.5 h-1.5 rounded-full bg-gold-ink" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs sm:text-sm font-semibold leading-snug">
                            {option.label}
                          </span>
                          <span className="block text-[11px] text-ink-subtle leading-snug mt-0.5">
                            {option.description}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-xs font-medium text-ink-muted">As a Player</p>
                <div className="rounded-xl border border-line bg-canvas/70 divide-y divide-line">
                  <NotificationToggleRow
                    label="Card submission reminders"
                    description="Reminders before your group's card deadline."
                    checked={notifications.playerSubmissionReminders}
                    onChange={(checked) => {
                      setNotifications((prev) => ({
                        ...prev,
                        playerSubmissionReminders: checked,
                      }));
                      setSavedMessage(null);
                    }}
                  />
                  <NotificationToggleRow
                    label="Rejection / Tribunal alerts"
                    description="When a card needs a tweak or a dispute involves you."
                    checked={notifications.playerDisputeAlerts}
                    onChange={(checked) => {
                      setNotifications((prev) => ({
                        ...prev,
                        playerDisputeAlerts: checked,
                      }));
                      setSavedMessage(null);
                    }}
                  />
                  <NotificationToggleRow
                    label="Weekly room summary"
                    description="A once-a-week roundup of bingos and banter."
                    checked={notifications.playerWeeklySummary}
                    onChange={(checked) => {
                      setNotifications((prev) => ({
                        ...prev,
                        playerWeeklySummary: checked,
                      }));
                      setSavedMessage(null);
                    }}
                  />
                </div>
              </div>

              {!email.trim() && (
                <p className="text-[11px] text-ink-subtle leading-snug">
                  Add an email above to apply these email preferences across your groups.
                </p>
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
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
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

function NotificationToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-surface-muted/40 transition-colors"
    >
      <div className="min-w-0">
        <p className="text-xs sm:text-sm font-medium text-ink leading-snug">{label}</p>
        <p className="text-[11px] text-ink-subtle leading-snug mt-0.5">{description}</p>
      </div>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors ${
          checked ? 'bg-gold border-gold' : 'bg-surface-muted border-line-strong'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-canvas shadow transition-transform mt-[3px] ${
            checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
          }`}
        />
      </span>
    </button>
  );
}

