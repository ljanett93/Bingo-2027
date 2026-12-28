import { useEffect } from 'react';
import {
  Bell,
  BookOpen,
  ChevronRight,
  Home,
  Layers,
  LogOut,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { LIMITS, type UserProfile } from '../types/bingo';
import { normalizeSeasonYear } from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';

interface MenuDrawerProps {
  open: boolean;
  userProfile: UserProfile;
  authEmail: string | null;
  isSignedIn: boolean;
  showAdmin: boolean;
  adminPendingCount: number;
  seasonYear?: number;
  onClose: () => void;
  onGoHome: () => void;
  onOpenMyCards: () => void;
  onOpenProfile: () => void;
  onOpenNotifications: () => void;
  onOpenRules: () => void;
  onOpenAdmin: () => void;
  onSignOut: () => Promise<void>;
}

export function MenuDrawer({
  open,
  userProfile,
  authEmail,
  isSignedIn,
  showAdmin,
  adminPendingCount,
  seasonYear,
  onClose,
  onGoHome,
  onOpenMyCards,
  onOpenProfile,
  onOpenNotifications,
  onOpenRules,
  onOpenAdmin,
  onSignOut,
}: MenuDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasName = userProfile.name.trim().length > 0;
  const displayYear = normalizeSeasonYear(seasonYear ?? LIMITS.DEFAULT_SEASON_YEAR);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
      className="fixed inset-0 z-50 flex justify-end"
    >
      <button
        type="button"
        aria-label="Close menu"
        onClick={onClose}
        className="absolute inset-0 bg-black/65 backdrop-blur-xs"
      />

      <aside className="relative w-[86vw] max-w-xs h-full bg-surface border-l border-line-strong flex flex-col shadow-2xl">
        {/* Top account summary */}
        <div className="px-4 py-4 border-b border-line flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {hasName ? (
              <PlayerAvatar
                name={userProfile.name}
                photoUrl={userProfile.photoUrl}
                size="sm"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-gold-soft border border-gold/50 flex items-center justify-center text-gold-bright shrink-0">
                <User className="w-4 h-4" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink truncate">
                {hasName ? userProfile.name : `Bells Bingo ${displayYear}`}
              </p>
              <p className="text-xs text-ink-subtle truncate">
                {authEmail || userProfile.email || 'Menu'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="min-h-[40px] min-w-[40px] -mr-1 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation items */}
        <nav aria-label="Menu navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          <MenuRow
            icon={Home}
            label="Home"
            description="Group lobby"
            onClick={() => {
              onClose();
              onGoHome();
            }}
          />
          <MenuRow
            icon={Layers}
            label="My Cards (All Groups)"
            description="Review locked boards & mark hits"
            onClick={() => {
              onClose();
              onOpenMyCards();
            }}
          />
          <MenuRow
            icon={User}
            label="Profile & My Group Links"
            description="Avatar, edit profile & return links"
            onClick={() => {
              onClose();
              onOpenProfile();
            }}
          />
          <MenuRow
            icon={Bell}
            label="Notifications & Email Preferences"
            description="Admin digest & player alert toggles"
            onClick={() => {
              onClose();
              onOpenNotifications();
            }}
          />
          <MenuRow
            icon={BookOpen}
            label="Rules / How to Play"
            description="Scoring & automated checks"
            onClick={() => {
              onClose();
              onOpenRules();
            }}
          />

          {showAdmin && (
            <MenuRow
              icon={ShieldCheck}
              label="Admin Page"
              description="Pending tasks & group settings"
              badgeCount={adminPendingCount}
              highlight
              onClick={() => {
                onClose();
                onOpenAdmin();
              }}
            />
          )}
        </nav>

        {isSignedIn && (
          <div className="px-3 py-3 border-t border-line shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                void onSignOut();
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium text-ink-muted hover:text-rose-accent hover:bg-rose-bg/70 transition-colors flex items-center gap-3"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

function MenuRow({
  icon: Icon,
  label,
  description,
  badgeCount = 0,
  highlight = false,
  onClick,
}: {
  icon: typeof Home;
  label: string;
  description?: string;
  badgeCount?: number;
  highlight?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[52px] px-3 py-2.5 rounded-xl text-left flex items-center gap-3 hover:bg-surface-muted/80 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
    >
      <div
        className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
          highlight
            ? 'bg-gold-soft border-gold/50 text-gold-bright'
            : 'bg-canvas/70 border-line text-ink-muted'
        }`}
      >
        <Icon className="w-4 h-4" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-ink truncate">{label}</span>
          {badgeCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-gold text-gold-ink text-[11px] font-bold font-tabular shrink-0">
              {badgeCount}
            </span>
          )}
        </div>
        {description && (
          <p className="text-xs text-ink-subtle truncate mt-0.5">{description}</p>
        )}
      </div>
      <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
    </button>
  );
}
