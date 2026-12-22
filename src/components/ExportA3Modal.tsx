import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Lock,
  Mail,
  Printer,
  X,
} from 'lucide-react';
import { LIMITS, type Player, type Room } from '../types/bingo';
import { generateA3BoardPdf, type A3ExportResult } from '../lib/a3PdfExport';
import { setRoomLocked } from '../lib/bingoService';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  buildA3ExportMailtoUrl,
  buildInviteUrl,
  countWritten,
  isValidEmail,
  normalizeSquareCount,
} from '../lib/utils';

type ExportPhase = 'confirm' | 'generating' | 'done';

interface ExportA3ModalProps {
  open: boolean;
  room: Room;
  approvedPlayers: Player[];
  pendingCount: number;
  defaultCoordinatorEmail: string;
  onClose: () => void;
  onPagesReady: (pageDataUrls: string[]) => void;
}

function triggerAnchor(href: string, downloadFilename?: string): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  if (downloadFilename) {
    anchor.download = downloadFilename;
  }
  anchor.rel = 'noopener noreferrer';
  anchor.className = 'hidden';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function ExportA3Modal({
  open,
  room,
  approvedPlayers,
  pendingCount,
  defaultCoordinatorEmail,
  onClose,
  onPagesReady,
}: ExportA3ModalProps) {
  const [phase, setPhase] = useState<ExportPhase>('confirm');
  const [statusLabel, setStatusLabel] = useState('Locking predictions...');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<A3ExportResult | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailDraftTriggered, setEmailDraftTriggered] = useState(false);

  const blobUrlRef = useRef<string | null>(null);
  const mailtoTimerRef = useRef<number | null>(null);
  const runIdRef = useRef(0);

  const cleanupResources = () => {
    if (mailtoTimerRef.current !== null) {
      window.clearTimeout(mailtoTimerRef.current);
      mailtoTimerRef.current = null;
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  useEffect(() => {
    if (open) {
      cleanupResources();
      runIdRef.current += 1;
      const initialEmail = defaultCoordinatorEmail.trim();
      setPhase('confirm');
      setStatusLabel('Locking predictions...');
      setError(null);
      setResult(null);
      setEmailInput(initialEmail);
      setEditingEmail(!isValidEmail(initialEmail));
      setEmailError(null);
      setEmailDraftTriggered(false);
    } else {
      runIdRef.current += 1;
      cleanupResources();
      setResult(null);
    }
  }, [open, defaultCoordinatorEmail]);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      cleanupResources();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase !== 'generating') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, phase, onClose]);

  const squareCount = normalizeSquareCount(room.squareCount);
  const completedCount = useMemo(
    () => approvedPlayers.filter((p) => countWritten(p.guesses) >= squareCount).length,
    [approvedPlayers, squareCount],
  );
  const incompleteCount = Math.max(0, approvedPlayers.length - completedCount);

  const trimmedEmail = emailInput.trim();
  const hasValidEmail = isValidEmail(trimmedEmail);
  const groupUrl = typeof window !== 'undefined' ? buildInviteUrl(room.code) : '';

  const mailtoUrl = useMemo(() => {
    if (!result || !hasValidEmail) return null;
    return buildA3ExportMailtoUrl({
      email: trimmedEmail,
      groupName: room.name,
      roomCode: room.code,
      playerCount: result.playerCount,
      pageCount: result.pageCount,
      filename: result.filename,
      groupUrl,
    });
  }, [result, hasValidEmail, trimmedEmail, room.name, room.code, groupUrl]);

  if (!open || typeof document === 'undefined') return null;

  const handleConfirm = async () => {
    if (approvedPlayers.length === 0) return;
    const runId = ++runIdRef.current;
    const playersSnapshot = [...approvedPlayers];
    const roomSnapshot = { ...room };
    const initialEmail = trimmedEmail;

    setError(null);
    setPhase('generating');

    try {
      if (!roomSnapshot.locked) {
        setStatusLabel('Locking predictions...');
        await setRoomLocked(roomSnapshot.code, true);
      }

      if (runId !== runIdRef.current) return;

      setStatusLabel('Designing your A3 printable sheet...');
      // Yield one frame so the generating state renders before canvas painting
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));

      const generated = await generateA3BoardPdf({
        room: { ...roomSnapshot, locked: true },
        players: playersSnapshot,
      });

      if (runId !== runIdRef.current) {
        URL.revokeObjectURL(generated.pdfBlobUrl);
        return;
      }

      cleanupResources();
      blobUrlRef.current = generated.pdfBlobUrl;
      setResult(generated);
      onPagesReady(generated.pageDataUrls);
      setPhase('done');

      // Immediately trigger PDF download
      triggerAnchor(generated.pdfBlobUrl, generated.filename);

      // Prepare and open mailto draft automatically if coordinator already has a valid email
      if (isValidEmail(initialEmail)) {
        const draftUrl = buildA3ExportMailtoUrl({
          email: initialEmail,
          groupName: roomSnapshot.name,
          roomCode: roomSnapshot.code,
          playerCount: generated.playerCount,
          pageCount: generated.pageCount,
          filename: generated.filename,
          groupUrl: buildInviteUrl(roomSnapshot.code),
        });
        setEmailDraftTriggered(true);
        mailtoTimerRef.current = window.setTimeout(() => {
          mailtoTimerRef.current = null;
          if (runId === runIdRef.current) {
            triggerAnchor(draftUrl);
          }
        }, 280);
      }
    } catch (err) {
      if (runId !== runIdRef.current) return;
      const message =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreUserMessage(err);
      setError(message);
      setPhase('confirm');
    }
  };

  const handleEmailFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    if (!result) return;
    const candidate = emailInput.trim();
    if (!candidate) {
      setEmailError('Enter your email address to prepare the draft.');
      return;
    }
    if (!isValidEmail(candidate)) {
      setEmailError('Enter a valid email address.');
      return;
    }
    setEmailInput(candidate);
    setEditingEmail(false);
    setEmailDraftTriggered(true);
    const draftUrl = buildA3ExportMailtoUrl({
      email: candidate,
      groupName: room.name,
      roomCode: room.code,
      playerCount: result.playerCount,
      pageCount: result.pageCount,
      filename: result.filename,
      groupUrl: buildInviteUrl(room.code),
    });
    triggerAnchor(draftUrl);
  };

  const hasCaution = pendingCount > 0 || incompleteCount > 0;
  const busy = phase === 'generating';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-a3-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Close export modal"
        disabled={busy}
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />

      <div
        className={`relative w-full ${
          phase === 'done' ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        } max-h-[94dvh] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up`}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-ink-subtle font-tabular truncate mb-0.5">
                {room.name} · Room {room.code}
              </p>
              <h2 id="export-a3-title" className="text-xl sm:text-2xl font-bold text-ink">
                {phase === 'confirm' && 'Finish & Export A3 Board'}
                {phase === 'generating' && 'Preparing A3 Board'}
                {phase === 'done' && 'Your A3 Board Is Ready'}
              </h2>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-45 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5">
          {phase === 'confirm' && (
            <div className="space-y-4">
              <p className="text-base sm:text-lg font-medium text-ink leading-snug headline-balance">
                Is that everyone? Ready to lock in the group board and prepare the A3 printable
                sheet?
              </p>

              <p className="text-xs sm:text-sm text-ink-muted font-tabular">
                {approvedPlayers.length}{' '}
                {approvedPlayers.length === 1 ? 'approved player' : 'approved players'}
                <span aria-hidden="true"> · </span>
                <span className={incompleteCount === 0 ? 'text-gold-bright font-medium' : ''}>
                  {completedCount}/{approvedPlayers.length} complete
                </span>
                {room.locked && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="inline-flex items-center gap-1 text-rose-accent">
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      <span>Already locked</span>
                    </span>
                  </>
                )}
              </p>

              {hasCaution && (
                <div
                  role="status"
                  className="rounded-xl bg-amber-bg/95 border border-amber-line px-4 py-3 text-amber-ink text-xs sm:text-sm flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-snug">
                    {pendingCount > 0 && (
                      <>
                        {pendingCount} pending{' '}
                        {pendingCount === 1 ? 'request is' : 'requests are'} still waiting (only
                        approved players are printed).
                        {incompleteCount > 0 ? ' ' : ''}
                      </>
                    )}
                    {incompleteCount > 0 && (
                      <>
                        {incompleteCount}{' '}
                        {incompleteCount === 1 ? 'player still has' : 'players still have'} blank
                        squares — those will print empty.
                      </>
                    )}
                  </p>
                </div>
              )}

              <p className="text-xs sm:text-sm text-ink-subtle leading-relaxed">
                {room.locked
                  ? 'Prediction text is already locked. Proceeding will generate and download a print-ready A3 landscape PDF (420 × 297 mm) in the Hogmanay theme.'
                  : 'This freezes prediction text so no one can change their guesses (manual bingo cross-off stays active), then generates and downloads your print-ready A3 landscape PDF.'}
              </p>

              {error && (
                <p
                  role="alert"
                  className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
                >
                  {error}
                </p>
              )}
            </div>
          )}

          {phase === 'generating' && (
            <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-8 h-8 text-gold animate-spin" aria-hidden="true" />
              <p className="text-base font-semibold text-ink">{statusLabel}</p>
              <p className="text-xs sm:text-sm text-ink-subtle max-w-sm">
                Laying out {approvedPlayers.length}{' '}
                {approvedPlayers.length === 1 ? 'player' : 'players'} cleanly across A3 landscape{' '}
                {approvedPlayers.length === 1 ? 'sheet' : 'sheet(s)'} with profile photos and
                predictions.
              </p>
            </div>
          )}

          {phase === 'done' && result && (
            <div className="space-y-5">
              <div
                role="status"
                className="rounded-xl bg-pine-soft border border-pine-line px-4 py-3 text-pine-ink text-sm flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-snug font-medium">
                  Your A3 PDF has downloaded! Attach it to the email draft (or hit Print directly).
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-ink-subtle font-tabular break-all">
                  <span className="font-mono text-ink-muted">{result.filename}</span>
                  <span aria-hidden="true"> · </span>
                  {result.playerCount} {result.playerCount === 1 ? 'player' : 'players'}
                  <span aria-hidden="true"> · </span>
                  {result.pageCount} {result.pageCount === 1 ? 'A3 sheet' : 'A3 sheets'} (420 × 297
                  mm)
                </p>

                <div
                  className={
                    result.pageDataUrls.length === 1
                      ? 'grid grid-cols-1'
                      : 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                  }
                >
                  {result.pageDataUrls.map((url, idx) => (
                    <figure key={idx} className="space-y-1">
                      <div className="aspect-[420/297] w-full rounded-xl overflow-hidden bg-canvas border border-gold/45">
                        <img
                          src={url}
                          alt={`A3 printable board preview, page ${idx + 1} of ${result.pageCount}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain block"
                        />
                      </div>
                      {result.pageCount > 1 && (
                        <figcaption className="text-[11px] font-mono text-ink-subtle font-tabular text-center">
                          Page {idx + 1} of {result.pageCount}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Print A3 Now</span>
                </button>
                <a
                  href={result.pdfBlobUrl}
                  download={result.filename}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
                  <span>Download PDF Again</span>
                </a>
              </div>

              {/* Coordinator Email Draft */}
              <div className="pt-4 border-t border-line space-y-3">
                {hasValidEmail && !editingEmail && mailtoUrl ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                      <p className="text-ink-muted truncate">
                        {emailDraftTriggered ? 'Email draft prepared for ' : 'Email draft for '}
                        <span className="text-ink font-medium">{trimmedEmail}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setEmailError(null);
                          setEditingEmail(true);
                        }}
                        className="text-xs font-medium text-gold-bright hover:underline whitespace-nowrap"
                      >
                        Change email
                      </button>
                    </div>
                    <a
                      href={mailtoUrl}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-ink text-sm font-semibold hover:border-gold/60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Mail className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
                      <span>Open Email Draft</span>
                    </a>
                  </>
                ) : (
                  <form onSubmit={handleEmailFormSubmit} className="space-y-2.5" noValidate>
                    <div>
                      <label
                        htmlFor="export-coordinator-email"
                        className="block text-sm font-medium text-ink"
                      >
                        Email the draft to yourself
                      </label>
                      <p className="text-xs text-ink-subtle mt-0.5">
                        Enter your email to open a pre-filled draft — then attach the downloaded A3
                        PDF before sending or printing.
                      </p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="export-coordinator-email"
                        type="email"
                        maxLength={LIMITS.PLAYER_EMAIL_MAX}
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (emailError) setEmailError(null);
                        }}
                        placeholder="you@example.com"
                        className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-canvas border border-line-strong text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-gold"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-canvas border border-line-strong text-ink text-sm font-semibold hover:border-gold/60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                      >
                        <Mail className="w-4 h-4 shrink-0 text-gold-bright" aria-hidden="true" />
                        <span>Open Email Draft</span>
                      </button>
                    </div>
                    {emailError && (
                      <p role="alert" className="text-xs text-rose-accent">
                        {emailError}
                      </p>
                    )}
                  </form>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {phase === 'confirm' && (
          <div className="px-5 sm:px-6 py-4 border-t border-line bg-canvas/70 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 transition-colors whitespace-nowrap"
            >
              Not Yet
            </button>
            <button
              type="button"
              disabled={approvedPlayers.length === 0}
              onClick={() => void handleConfirm()}
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              Yes, Everyone&apos;s In
            </button>
          </div>
        )}

        {phase === 'done' && (
          <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas/70 flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 transition-colors whitespace-nowrap"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
