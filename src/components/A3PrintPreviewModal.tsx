import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, Printer, X } from 'lucide-react';
import { type Player, type Room } from '../types/bingo';
import {
  countCrossedOff,
  formatCrossedDate,
  formatFinishAt,
  formatOptionalDateTime,
  getGuessStatus,
  getPlayerBoardStage,
  isActiveViceCaptain,
  isCoordinatorPlayer,
  normalizeGuessesForCount,
  normalizeSeasonYear,
  normalizeSquareCount,
  sortPlayersForLeaderboard,
} from '../lib/utils';

interface A3PrintPreviewModalProps {
  open: boolean;
  room: Room;
  approvedPlayers: Player[];
  onClose: () => void;
  onDownloadPdf?: () => void;
}

export function A3PrintPreviewModal({
  open,
  room,
  approvedPlayers,
  onClose,
  onDownloadPdf,
}: A3PrintPreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const squareCount = normalizeSquareCount(room.squareCount);
  const seasonYear = normalizeSeasonYear(room.seasonYear);
  const formattedStartAt = formatOptionalDateTime(room.startAt);
  const formattedDeadlineAt = formatOptionalDateTime(room.submissionDeadlineAt);
  const formattedFinishAt = formatFinishAt(room.finishAt, seasonYear);

  const sortedPlayers = useMemo(
    () => sortPlayersForLeaderboard(approvedPlayers),
    [approvedPlayers],
  );

  const printedDateLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const gridColsClass =
    squareCount <= 4 ? 'grid-cols-2' : squareCount <= 6 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4';
  const printSquareGridClass =
    squareCount <= 4 ? 'grid-cols-2' : squareCount <= 6 ? 'grid-cols-3' : 'grid-cols-4';

  const sheetContent = (
    <div className="bg-white text-slate-900 rounded-2xl print:rounded-none shadow-2xl print:shadow-none max-w-[1120px] print:max-w-none mx-auto p-6 sm:p-8 print:p-0">
      {/* Print Header */}
      <div className="border-b-2 border-slate-900 pb-4 mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Bells Bingo
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded border border-amber-700 bg-amber-50 font-mono text-xs font-bold tracking-wider text-amber-900 font-tabular">
              {seasonYear}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 leading-tight">
            {room.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-tabular">
            {formattedStartAt && (
              <span>
                <strong className="text-slate-800">Start:</strong> {formattedStartAt}
              </span>
            )}
            {formattedDeadlineAt && (
              <span>
                <strong className="text-slate-800">Deadline:</strong> {formattedDeadlineAt}
              </span>
            )}
            <span>
              <strong className="text-slate-800">Ends:</strong> {formattedFinishAt}
            </span>
          </div>
        </div>

        <div className="text-left sm:text-right shrink-0">
          <p className="font-mono text-sm font-bold tracking-widest uppercase text-slate-900 bg-slate-100 border border-slate-300 px-3 py-1 rounded-lg inline-block">
            ROOM: {room.code}
          </p>
          <p className="text-xs text-slate-600 mt-1.5 font-tabular">
            {sortedPlayers.length} {sortedPlayers.length === 1 ? 'player' : 'players'} · {squareCount}{' '}
            {squareCount === 1 ? 'square' : 'squares'} per card
          </p>
        </div>
      </div>

      {sortedPlayers.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-300 rounded-xl">
          No approved players in this group yet. Approve players to print their bingo boards.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4 print:gap-3.5">
          {sortedPlayers.map((player) => {
            const normalizedGuesses = normalizeGuessesForCount(player.guesses, squareCount);
            const hitCount = countCrossedOff(normalizedGuesses);
            const stage = getPlayerBoardStage(player, squareCount);
            const isAdmin = isCoordinatorPlayer(player);
            const isCoAdmin = isActiveViceCaptain(room, player.id);

            return (
              <article
                key={player.id}
                className="a3-print-card border border-slate-300 rounded-xl overflow-hidden bg-white flex flex-col"
              >
                <div className="bg-slate-900 text-white px-3.5 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="font-display text-base font-bold truncate leading-tight">
                      {player.name}
                    </h2>
                    {isAdmin && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-300 text-slate-950 shrink-0">
                        Admin
                      </span>
                    )}
                    {isCoAdmin && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-200 text-slate-950 shrink-0">
                        Co-admin
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[11px] font-tabular">
                    <span className="text-amber-300 font-semibold">
                      {hitCount}/{squareCount} hit
                    </span>
                    <span className="text-slate-300 hidden sm:inline print:inline">
                      · {stage.stage === 'approved' ? 'Approved' : stage.label}
                    </span>
                  </div>
                </div>

                <div className={`grid ${gridColsClass} print:${printSquareGridClass} gap-px bg-slate-200 flex-1`}>
                  {normalizedGuesses.map((guess, idx) => {
                    const status = getGuessStatus(guess);
                    const isConfirmed = status === 'confirmed';
                    const isPending = status === 'pending';
                    const hasText = guess.text.trim().length > 0;
                    return (
                      <div
                        key={guess.id}
                        className={`p-2.5 flex flex-col justify-between min-h-[76px] ${
                          isConfirmed
                            ? 'bg-amber-50'
                            : isPending
                              ? 'bg-slate-50'
                              : 'bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5 mb-1">
                          <span className="font-mono text-[10px] font-bold text-slate-400 font-tabular">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {isConfirmed && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-800 bg-amber-200/80 border border-amber-400 px-1 py-0.5 rounded leading-none">
                              <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>Bingo</span>
                            </span>
                          )}
                          {isPending && (
                            <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-600 bg-slate-200 px-1 py-0.5 rounded leading-none">
                              Claim
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-[11px] leading-snug break-words ${
                            hasText
                              ? isConfirmed
                                ? 'font-semibold text-slate-950'
                                : 'font-medium text-slate-900'
                              : 'italic text-slate-400'
                          }`}
                        >
                          {hasText ? guess.text : 'Blank square'}
                        </p>
                        {isConfirmed && guess.crossedDate && (
                          <p className="mt-1 text-[9px] font-mono text-amber-900 font-tabular">
                            {formatCrossedDate(guess.crossedDate)}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Print Footer */}
      <div className="mt-5 pt-3 border-t border-slate-200 flex items-center justify-between gap-4 text-[10px] text-slate-500 font-tabular">
        <span>
          Bells Bingo {seasonYear} · {room.name} ({room.code})
        </span>
        <span>Printed {printedDateLabel}</span>
      </div>
    </div>
  );

  return createPortal(
    <>
      {/* Interactive On-Screen Preview Modal (hidden when printing) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="a3-print-preview-title"
        className="fixed inset-0 z-[80] flex flex-col bg-slate-950/95 backdrop-blur-sm print:hidden"
      >
        <div className="px-4 sm:px-6 h-14 border-b border-line bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <Printer className="w-4 h-4 text-gold shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="a3-print-preview-title"
                className="text-sm sm:text-base font-bold text-ink truncate"
              >
                A3 Printout Preview
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onDownloadPdf && (
              <button
                type="button"
                onClick={onDownloadPdf}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-xs font-semibold hover:border-gold/60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Download PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              disabled={sortedPlayers.length === 0}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gold text-gold-ink text-xs sm:text-sm font-semibold hover:bg-gold-hover disabled:opacity-45 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Print A3</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close A3 print preview"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <p className="text-center text-xs text-ink-subtle mb-4">
            Formatted for A3 paper with 12mm margins. Top bars, menus, and buttons are hidden automatically when printing.
          </p>
          {sheetContent}
        </div>
      </div>

      {/* Dedicated Print-Only Root */}
      <div className="hidden print:block bg-white text-slate-900">
        {sheetContent}
      </div>
    </>,
    document.body,
  );
}
