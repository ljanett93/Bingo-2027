import { X } from 'lucide-react';
import type { UnseenBingoSummary } from '../lib/utils';

interface NewBingoTagProps {
  summary: UnseenBingoSummary | null;
  onDismiss?: () => void;
  size?: 'xs' | 'sm';
  className?: string;
}

export function NewBingoTag({
  summary,
  onDismiss,
  size = 'sm',
  className = '',
}: NewBingoTagProps) {
  if (!summary || summary.count <= 0) return null;

  const sizeClasses =
    size === 'xs'
      ? 'px-2 py-0.5 text-[11px] leading-tight gap-1'
      : 'px-2.5 py-1 text-xs leading-tight gap-1.5';

  const baseClasses = `inline-flex items-center max-w-full rounded-full bg-pine-soft/95 border border-pine-line text-pine-ink font-semibold shadow-xs ${sizeClasses} ${className}`;

  if (onDismiss) {
    return (
      <button
        type="button"
        onClick={onDismiss}
        title="Dismiss notification"
        aria-label={`${summary.label} — tap to mark as seen`}
        className={`${baseClasses} hover:border-pine-ink/75 hover:bg-pine-soft transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine-ink`}
      >
        <span className="truncate">{summary.label}</span>
        <X className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
      </button>
    );
  }

  return (
    <span className={baseClasses}>
      <span className="truncate">{summary.label}</span>
    </span>
  );
}
