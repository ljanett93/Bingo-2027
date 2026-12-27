import { BookOpen, LayoutDashboard, Shield, ShieldCheck, User } from 'lucide-react';
import { LIMITS, type ActiveTab, type UserProfile } from '../types/bingo';
import { normalizeSeasonYear } from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';

interface HeaderProps {
  onGoHome: () => void;
  showTabs: boolean;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  showCoordinator: boolean;
  coordinatorUnlocked: boolean;
  pendingCount: number;
  onOpenCoordinator: () => void;
  showAdminHub?: boolean;
  adminHubPendingCount?: number;
  onOpenAdminHub?: () => void;
  onOpenRules: () => void;
  userProfile: UserProfile;
  onOpenProfile: () => void;
  unreadBanterCount?: number;
  hasUnseenDispute?: boolean;
  seasonYear?: number;
}

export function Header({
  onGoHome,
  showTabs,
  activeTab,
  onSelectTab,
  showCoordinator,
  coordinatorUnlocked,
  pendingCount,
  onOpenCoordinator,
  showAdminHub = false,
  adminHubPendingCount = 0,
  onOpenAdminHub,
  onOpenRules,
  userProfile,
  onOpenProfile,
  unreadBanterCount = 0,
  hasUnseenDispute = false,
  seasonYear,
}: HeaderProps) {
  const hasProfileName = userProfile.name.trim().length > 0;
  const displayYear = normalizeSeasonYear(seasonYear ?? LIMITS.DEFAULT_SEASON_YEAR);

  return (
    <header className="sticky top-0 z-50 h-14 bg-canvas/90 backdrop-blur-md border-b border-line/80">
      <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand wordmark with prominent gold season year emblem */}
        <button
          type="button"
          onClick={onGoHome}
          className="group inline-flex items-center gap-2 font-display text-lg sm:text-xl font-bold tracking-tight text-ink hover:text-gold-bright transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold rounded"
        >
          <span>Bells Bingo</span>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/65 font-mono text-[11px] font-bold tracking-wider text-gold-bright font-tabular leading-none group-hover:border-gold-bright transition-colors">
            {displayYear}
          </span>
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-8 min-w-0">
          {showTabs && (
            <>
              <button
                type="button"
                onClick={() => onSelectTab('board')}
                aria-current={activeTab === 'board' ? 'page' : undefined}
                className={`relative h-14 inline-flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                  activeTab === 'board'
                    ? 'text-gold-bright'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                My Board
                {activeTab === 'board' && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-gold" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('wall')}
                aria-current={activeTab === 'wall' ? 'page' : undefined}
                className={`relative h-14 inline-flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                  activeTab === 'wall'
                    ? 'text-gold-bright'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Group Wall
                {activeTab === 'wall' && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-gold" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('banter')}
                aria-current={activeTab === 'banter' ? 'page' : undefined}
                className={`relative h-14 inline-flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                  activeTab === 'banter'
                    ? 'text-gold-bright'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <span className="relative inline-flex items-center pr-0.5">
                  Banter
                  {unreadBanterCount > 0 && activeTab !== 'banter' && (
                    <span
                      aria-label="Unread banter messages"
                      className="absolute -top-0.5 -right-2 w-2 h-2 rounded-full bg-red-500 ring-2 ring-canvas pointer-events-none"
                    />
                  )}
                </span>
                {activeTab === 'banter' && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-gold" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('tribunal')}
                aria-current={activeTab === 'tribunal' ? 'page' : undefined}
                className={`relative h-14 inline-flex items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                  activeTab === 'tribunal'
                    ? 'text-gold-bright'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <span className="relative inline-flex items-center pr-0.5">
                  Tribunal
                  {hasUnseenDispute && activeTab !== 'tribunal' && (
                    <span
                      aria-label="Open disputes to review"
                      className="absolute -top-0.5 -right-2 w-2 h-2 rounded-full bg-red-500 ring-2 ring-canvas pointer-events-none"
                    />
                  )}
                </span>
                {activeTab === 'tribunal' && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-gold" />
                )}
              </button>
            </>
          )}
        </nav>

        {/* Zone 3: Compact Admin Hub, Rules, Profile & contextual Coordinator actions */}
        <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">
          {showAdminHub && onOpenAdminHub && (
            <button
              type="button"
              onClick={onOpenAdminHub}
              aria-label={
                adminHubPendingCount > 0
                  ? `Open Captain Admin Hub (${adminHubPendingCount} pending)`
                  : 'Open Captain Admin Hub'
              }
              title="Admin Hub"
              className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-line-strong bg-surface/90 text-ink text-xs sm:text-sm font-medium hover:bg-surface-muted hover:border-gold/50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              <LayoutDashboard className="w-4 h-4 text-gold-bright shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Admin Hub</span>
              {adminHubPendingCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-gold text-gold-ink text-[10px] font-bold font-tabular leading-none">
                  {adminHubPendingCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenRules}
            aria-label="View Bells Bingo rules"
            title="Rules"
            className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-line-strong bg-surface/90 text-ink text-xs sm:text-sm font-medium hover:bg-surface-muted hover:border-gold/50 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <BookOpen className="w-4 h-4 text-gold-bright shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Rules</span>
          </button>

          <button
            type="button"
            onClick={onOpenProfile}
            aria-label="Edit profile and account settings"
            title={hasProfileName ? `${userProfile.name} — Edit profile` : 'Profile & account'}
            className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-line-strong bg-surface/90 text-ink text-xs sm:text-sm font-medium hover:bg-surface-muted hover:border-gold/50 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            {hasProfileName ? (
              <PlayerAvatar
                name={userProfile.name}
                photoUrl={userProfile.photoUrl}
                size="xs"
              />
            ) : (
              <User className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline max-w-[110px] truncate">
              {hasProfileName ? userProfile.name : 'Profile'}
            </span>
          </button>

          {showCoordinator && (
            <button
              type="button"
              onClick={onOpenCoordinator}
              className="min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl border border-line-strong bg-surface/90 text-ink text-xs sm:text-sm font-medium hover:bg-surface-muted hover:border-gold/50 transition-colors inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              {coordinatorUnlocked ? (
                <ShieldCheck className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
              ) : (
                <Shield className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
              )}
              <span>
                <span className="sm:hidden">Captain</span>
                <span className="hidden sm:inline">Group Captain</span>
              </span>
              {coordinatorUnlocked && pendingCount > 0 ? (
                <span
                  aria-label={`${pendingCount} pending ${pendingCount === 1 ? 'item' : 'items'}`}
                  className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-gold text-gold-ink text-[11px] font-bold font-tabular leading-none"
                >
                  {pendingCount}
                </span>
              ) : null}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
