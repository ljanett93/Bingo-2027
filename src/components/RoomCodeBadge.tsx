import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/utils';

interface RoomCodeBadgeProps {
  roomCode: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function RoomCodeBadge({ roomCode, size = 'md', className = '' }: RoomCodeBadgeProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(roomCode);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const sizeClasses =
    size === 'lg'
      ? 'min-h-[44px] px-4 py-2 text-sm sm:text-base gap-2.5'
      : size === 'sm'
        ? 'min-h-[34px] px-2.5 py-1 text-xs gap-1.5'
        : 'min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm gap-2';

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? `Room code ${roomCode} copied` : `Copy room code ${roomCode}`}
      title="Tap to copy room code"
      className={`inline-flex items-center rounded-xl border border-gold/65 bg-canvas/90 text-gold-bright font-mono font-bold tracking-[0.1em] font-tabular hover:bg-gold-soft hover:border-gold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${sizeClasses} ${className}`}
    >
      <span className="text-ink-subtle font-sans font-semibold text-[11px] tracking-[0.08em] uppercase">
        Room:
      </span>
      <span className="text-gold-bright">{roomCode}</span>
      <span
        className={`inline-flex items-center gap-1 pl-1.5 ml-0.5 border-l border-gold/30 font-sans text-[11px] font-semibold tracking-normal ${
          copied ? 'text-pine-ink' : 'text-ink-muted'
        }`}
      >
        {copied ? (
          <>
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Copied!</span>
          </>
        ) : (
          <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
      </span>
    </button>
  );
}
