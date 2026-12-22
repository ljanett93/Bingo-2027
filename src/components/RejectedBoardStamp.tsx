interface RejectedBoardStampProps {
  size?: 'sm' | 'md';
  className?: string;
}

export function RejectedBoardStamp({ size = 'sm', className = '' }: RejectedBoardStampProps) {
  if (size === 'md') {
    return (
      <span
        className={`inline-flex items-center justify-center -rotate-[6deg] rounded-md border-2 border-dashed border-rose-accent/90 bg-rose-bg/95 px-2.5 py-0.5 ring-1 ring-inset ring-rose-line/80 shadow-[0_0_0_1px_rgba(126,51,66,0.35)] font-display text-xs font-extrabold tracking-[0.16em] uppercase text-rose-accent leading-snug whitespace-nowrap shrink-0 select-none ${className}`}
      >
        REJECTED
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center -rotate-[6deg] rounded-sm border border-dashed border-rose-accent/90 bg-rose-bg/95 px-1.5 py-0.5 ring-1 ring-inset ring-rose-line/70 font-display text-[10px] font-extrabold tracking-[0.14em] uppercase text-rose-accent leading-none whitespace-nowrap shrink-0 select-none ${className}`}
    >
      REJECTED
    </span>
  );
}
