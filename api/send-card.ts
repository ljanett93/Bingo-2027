export interface CardEmailSquare {
  text: string;
  crossedOff?: boolean;
  crossedDate?: string | null;
  status?: string;
}

export interface SendCardEmailResult {
  sent: boolean;
  error?: string;
}

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
}

const ROOM_CODE_PATTERN = /^[A-Z0-9]{4,12}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const EMAIL_MAX = 160;
const NAME_MAX = 80;
const ROOM_NAME_MAX = 80;
const SQUARE_TEXT_MAX = 140;
const MIN_SQUARES = 1;
const MAX_SQUARES = 10;
const RETURN_URL_MAX = 512;
const RESEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = 'Bells Bingo <noreply@bellsbingo.co.uk>';
const DEFAULT_APP_URL =
  'https://ais-pre-nnlmq3o4afdi25u5diacld-462595165378.europe-west2.run.app';
const DEFAULT_SEASON_YEAR = 2027;

interface NormalizedSquare {
  text: string;
  isBingo: boolean;
  isPending: boolean;
  stampedDate: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function isSafeHttpUrl(raw: string): boolean {
  if (!raw || raw.length > RETURN_URL_MAX) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatStampedDate(isoDate: string): string {
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function normalizeSquares(raw: unknown): NormalizedSquare[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length < MIN_SQUARES || raw.length > MAX_SQUARES) return null;

  const normalized: NormalizedSquare[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const sq = item as Record<string, unknown>;
    const text = clampString(sq.text, SQUARE_TEXT_MAX);
    const status = typeof sq.status === 'string' ? sq.status.trim() : '';
    const isBingo = status === 'confirmed' || (status === '' && sq.crossedOff === true);
    const isPending = status === 'pending' || status === 'replacement_pending';
    let stampedDate: string | null = null;
    if (isBingo && typeof sq.crossedDate === 'string') {
      const trimmedDate = sq.crossedDate.trim().slice(0, 10);
      if (ISO_DATE_PATTERN.test(trimmedDate)) {
        stampedDate = trimmedDate;
      }
    }
    normalized.push({ text, isBingo, isPending, stampedDate });
  }
  return normalized;
}

function normalizeSeasonYear(raw: unknown): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 2025 && raw <= 2100) {
    return raw;
  }
  return DEFAULT_SEASON_YEAR;
}

function buildEmailHtml(params: {
  name: string;
  roomName: string;
  roomCode: string;
  seasonYear: number;
  squares: NormalizedSquare[];
  returnUrl: string;
}): string {
  const safeName = escapeHtml(params.name);
  const safeRoomName = escapeHtml(params.roomName);
  const safeRoomCode = escapeHtml(params.roomCode);
  const safeUrl = escapeHtml(params.returnUrl);
  const stampedCount = params.squares.filter((s) => s.isBingo).length;
  const totalCount = params.squares.length;

  const squareRows = params.squares
    .map((sq, idx) => {
      const numberLabel = String(idx + 1).padStart(2, '0');
      const borderColor = sq.isBingo ? '#e4bd62' : '#253454';
      const bgColor = sq.isBingo ? '#1d2438' : '#0f172a';
      const textHtml = sq.text
        ? escapeHtml(sq.text)
        : '<span style="color:#64748b;font-style:italic;">Not written yet</span>';

      let badgeHtml = '';
      if (sq.isBingo) {
        const dateSuffix = sq.stampedDate ? ` &middot; ${escapeHtml(formatStampedDate(sq.stampedDate))}` : '';
        badgeHtml = `<span style="display:inline-block;margin-top:6px;padding:3px 8px;border-radius:6px;background-color:#2a2212;border:1px solid #e4bd62;color:#f5d88e;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">&#10003; Bingo${dateSuffix}</span>`;
      } else if (sq.isPending) {
        badgeHtml =
          '<span style="display:inline-block;margin-top:6px;padding:3px 8px;border-radius:6px;background-color:#2a1f12;border:1px solid #b45309;color:#fbbf24;font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">Pending review</span>';
      }

      return `<tr>
        <td style="padding:0 0 10px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:${bgColor};border:1px solid ${borderColor};border-radius:12px;">
            <tr>
              <td width="38" valign="top" style="padding:12px 0 12px 14px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:700;color:#e4bd62;">
                ${numberLabel}
              </td>
              <td valign="top" style="padding:12px 14px 12px 4px;font-size:14px;line-height:1.45;color:#fbf6ea;">
                <div>${textHtml}</div>
                ${badgeHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Bells Bingo: Your ${params.seasonYear} Card</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#0b1221;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fbf6ea;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#121c31;border:1px solid #374c78;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 20px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
            BELLS BINGO &middot; ${params.seasonYear}
          </p>
          <h1 style="margin:0 0 10px;font-size:24px;line-height:1.25;color:#fbf6ea;">
            Your Bells Bingo Card
          </h1>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#d0c8b8;">
            Hey ${safeName}, here&rsquo;s a copy of your predictions for <strong style="color:#fbf6ea;">${safeRoomName}</strong> (${safeRoomCode}).
            <span style="color:#e4bd62;font-weight:600;">${stampedCount} of ${totalCount} stamped.</span>
          </p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            ${squareRows}
          </table>
          <div style="margin-top:16px;">
            <a href="${safeUrl}" style="display:inline-block;padding:13px 22px;background-color:#e4bd62;color:#0b1221;font-size:14px;font-weight:700;text-decoration:none;border-radius:12px;">
              Open ${safeRoomName}
            </a>
          </div>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px 22px;border-top:1px solid #253454;font-size:12px;color:#99a3b8;line-height:1.45;">
          Room code: <strong style="color:#e4bd62;">${safeRoomCode}</strong><br />
          Direct link: <a href="${safeUrl}" style="color:#e4bd62;word-break:break-all;">${safeUrl}</a>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildEmailText(params: {
  name: string;
  roomName: string;
  roomCode: string;
  seasonYear: number;
  squares: NormalizedSquare[];
  returnUrl: string;
}): string {
  const stampedCount = params.squares.filter((s) => s.isBingo).length;
  const lines = params.squares.map((sq, idx) => {
    const label = sq.text || '[Not written yet]';
    if (sq.isBingo) {
      const dateSuffix = sq.stampedDate ? ` (${formatStampedDate(sq.stampedDate)})` : '';
      return `${idx + 1}. ${label} — BINGO${dateSuffix}`;
    }
    if (sq.isPending) {
      return `${idx + 1}. ${label} — Pending review`;
    }
    return `${idx + 1}. ${label}`;
  });

  return [
    `Bells Bingo ${params.seasonYear} — Your Card`,
    '',
    `Hey ${params.name},`,
    `Here's a copy of your card for "${params.roomName}" (${params.roomCode}) — ${stampedCount} of ${params.squares.length} stamped.`,
    '',
    ...lines,
    '',
    'Open your board anytime:',
    params.returnUrl,
  ].join('\n');
}

function extractResendErrorMessage(payload: unknown, fallbackStatus: number): string {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const msg = (payload as Record<string, unknown>).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg.trim().slice(0, 220);
    }
  }
  return `The email service returned an error (HTTP ${fallbackStatus}).`;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ sent: false, error: 'Method not allowed.' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({ sent: false, error: 'Invalid JSON body.' });
      return;
    }
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.status(400).json({ sent: false, error: 'Expected a JSON object.' });
    return;
  }

  const record = body as Record<string, unknown>;
  const email = clampString(record.email, EMAIL_MAX).toLowerCase();
  const name = clampString(record.name, NAME_MAX);
  const roomName = clampString(record.roomName, ROOM_NAME_MAX);
  const roomCode = clampString(record.roomCode, 12).toUpperCase();
  const seasonYear = normalizeSeasonYear(record.seasonYear);
  const squares = normalizeSquares(record.squares);

  if (!email || !EMAIL_PATTERN.test(email)) {
    res.status(400).json({ sent: false, error: 'A valid email address is required.' });
    return;
  }
  if (!name) {
    res.status(400).json({ sent: false, error: 'Display name is required.' });
    return;
  }
  if (!roomName) {
    res.status(400).json({ sent: false, error: 'Room name is required.' });
    return;
  }
  if (!ROOM_CODE_PATTERN.test(roomCode)) {
    res.status(400).json({ sent: false, error: 'A valid room code is required.' });
    return;
  }
  if (!squares) {
    res.status(400).json({ sent: false, error: 'Please provide between 1 and 10 bingo squares.' });
    return;
  }

  const rawReturnUrl = clampString(record.returnUrl, RETURN_URL_MAX);
  const returnUrl = rawReturnUrl || `${DEFAULT_APP_URL}/?room=${encodeURIComponent(roomCode)}`;
  if (!isSafeHttpUrl(returnUrl)) {
    res.status(400).json({ sent: false, error: 'Invalid return link URL.' });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    const result: SendCardEmailResult = {
      sent: false,
      error: 'Email delivery is not configured yet. Ask the admin to add RESEND_API_KEY.',
    };
    res.status(503).json(result);
    return;
  }

  const fromAddress =
    process.env.EMAIL_FROM?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
  const subject = `Bells Bingo: Your ${seasonYear} Card for ${roomName} (${roomCode})`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [email],
        subject,
        html: buildEmailHtml({ name, roomName, roomCode, seasonYear, squares, returnUrl }),
        text: buildEmailText({ name, roomName, roomCode, seasonYear, squares, returnUrl }),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let errorPayload: unknown = null;
      try {
        errorPayload = await response.json();
      } catch {
        errorPayload = null;
      }
      console.error(`[send-card] Resend returned HTTP ${response.status}`);
      const errorMessage = extractResendErrorMessage(errorPayload, response.status);
      const statusCode =
        response.status === 429
          ? 429
          : response.status >= 400 && response.status < 500
            ? response.status
            : 502;
      const result: SendCardEmailResult = { sent: false, error: errorMessage };
      res.status(statusCode).json(result);
      return;
    }

    const result: SendCardEmailResult = { sent: true };
    res.status(200).json(result);
  } catch (error) {
    console.error(
      '[send-card] failed:',
      error instanceof Error ? error.message : 'unknown error',
    );
    const isAbort = error instanceof Error && error.name === 'AbortError';
    const result: SendCardEmailResult = {
      sent: false,
      error: isAbort
        ? 'The email service timed out. Please try again.'
        : 'Could not reach the email service. Please try again.',
    };
    res.status(502).json(result);
  } finally {
    clearTimeout(timeoutId);
  }
}
