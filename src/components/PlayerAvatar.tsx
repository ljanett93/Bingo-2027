import { useEffect, useState } from 'react';
import { getInitials, isSafePhotoUrl } from '../lib/utils';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const FALLBACK_TONES = [
  'bg-[#2a2212] text-gold-bright border-gold/45',
  'bg-[#192b27] text-pine-ink border-pine-line',
  'bg-[#2f1a24] text-rose-accent border-rose-line',
  'bg-[#1d2846] text-ink border-line-strong',
  'bg-[#2b202e] text-[#e7c2f5] border-[#6b4878]',
];

function toneForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_TONES[hash % FALLBACK_TONES.length];
}

interface PlayerAvatarProps {
  name: string;
  photoUrl?: string | null;
  size?: AvatarSize;
  className?: string;
}

export function PlayerAvatar({
  name,
  photoUrl,
  size = 'md',
  className = '',
}: PlayerAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);

  const validPhoto = isSafePhotoUrl(photoUrl) && !failed ? photoUrl : null;
  const sizeClass = SIZE_CLASSES[size];

  if (validPhoto) {
    return (
      <img
        src={validPhoto}
        alt={`${name}'s profile photo`}
        width={256}
        height={256}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-gold/50 bg-surface-muted shrink-0 ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full border font-display font-semibold inline-flex items-center justify-center shrink-0 select-none ${toneForName(
        name || '?',
      )} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
