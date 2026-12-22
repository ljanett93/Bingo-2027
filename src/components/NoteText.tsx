import { ExternalLink } from 'lucide-react';
import { parseNoteSegments } from '../lib/utils';

interface NoteTextProps {
  text: string | null | undefined;
  className?: string;
  compact?: boolean;
}

function getCompactLinkLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl;
  }
}

export function NoteText({ text, className = '', compact = false }: NoteTextProps) {
  const segments = parseNoteSegments(text);
  if (segments.length === 0) return null;

  return (
    <span className={`break-words ${className}`}>
      {segments.map((segment, index) =>
        segment.type === 'link' ? (
          <a
            key={`${index}-${segment.value}`}
            href={segment.value}
            target="_blank"
            rel="noopener noreferrer"
            title={segment.value}
            aria-label={compact ? `Open ${getCompactLinkLabel(segment.value)} in new tab` : undefined}
            onClick={(e) => e.stopPropagation()}
            className={`text-gold-bright underline underline-offset-2 hover:text-gold-hover inline-flex items-center gap-0.5 ${
              compact ? 'max-w-full whitespace-nowrap' : 'break-all'
            }`}
          >
            <span className={compact ? 'truncate' : undefined}>
              {compact ? getCompactLinkLabel(segment.value) : segment.value}
            </span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0 inline" aria-hidden="true" />
          </a>
        ) : (
          <span key={`${index}-t`}>{segment.value}</span>
        ),
      )}
    </span>
  );
}
