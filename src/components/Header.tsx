import { Menu, ShieldCheck } from 'lucide-react';
import { LIMITS, type ActiveTab } from '../types/bingo';
import { normalizeSeasonYear } from '../lib/utils';

interface HeaderProps {
  onGoHome: () => void;
  showTabs: boolean;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  showAdmin: boolean;
  adminPendingCount: number;
  onOpenAdmin: () => void;
  onOpenMenu: () => void;
  unreadBanterCount?: number;
  hasUnseenDispute?: boolean;
  seasonYear?: number;
}

export function Header({
  onGoHome,
  showTabs,
  activeTab,
  onSelectTab,
  showAdmin,
  adminPendingCount,
  onOpenAdmin,
  onOpenMenu,
  unreadBanterCount = 0,
  hasUnseenDispute = false,
  seasonYear,
}: HeaderProps) {
  const displayYear = normalizeSeasonYear(seasonYear ?? LIMITS.DEFAULT_SEASON_YEAR);

  return (
    <header className="sticky top-0 z-50 h-14 bg-canvas/90 backdrop-blur-md border-b border-line/80">
      <div className="max-w-5xl mx-auto h-full px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-6">
        {/* Top Left: Compact Bells Bingo 2027 wordmark */}
        <button
          type="button"
          onClick={onGoHome}
          className="group inline-flex items-center gap-1.5 sm:gap-2 font-display text-base sm:text-xl font-bold tracking-tight text-ink hover:text-gold-bright transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold rounded"
        >
          <span>Bells Bingo</span>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-gold-soft border border-gold/65 font-mono text-[10px] sm:text-[11px] font-bold tracking-wider text-gold-bright font-tabular leading-none group-hover:border-gold-bright transition-colors">
            {displayYear}
          </span>
        </button>

        {/* Desktop center room tabs */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-7 min-w-0">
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

        {/* Top Right: Just Admin pill (if Admin/Co-admin) + 3-line menu button */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          {showAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              aria-label={
                adminPendingCount > 0
                  ? `Open Admin Page (${adminPendingCount} pending)`
                  : 'Open Admin Page'
              }
              className="min-h-[38px] px-3 py-1.5 rounded-full border border-gold/45 bg-surface/90 text-ink text-xs sm:text-sm font-semibold hover:bg-surface-muted hover:border-gold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gold-bright shrink-0" aria-hidden="true" />
              <span>Admin</span>
              {adminPendingCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-gold text-gold-ink text-[10px] font-bold font-tabular leading-none">
                  {adminPendingCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Open menu"
            className="min-h-[40px] min-w-[40px] rounded-xl border border-line-strong bg-surface/90 text-ink hover:bg-surface-muted hover:border-gold/50 transition-colors inline-flex items-center justify-center shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
