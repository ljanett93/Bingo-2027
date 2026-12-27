export interface PersonalLinkEmailGroup {
  roomName: string;
  roomCode: string;
  url: string;
  playerName?: string | null;
  isCoordinator?: boolean;
  stampedCount?: number | null;
  squareCount?: number | null;
  seasonYear?: number | null;
}

export interface SendLinksEmailResult {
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
const EMAIL_MAX = 160;
const NAME_MAX = 80;
const ROOM_NAME_MAX = 80;
const URL_MAX = 512;
const MIN_GROUPS = 1;
const MAX_GROUPS = 30;
const RESEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = 'Bells Bingo <noreply@bellsbingo.co.uk>';
const DEFAULT_SEASON_YEAR = 2027;

interface NormalizedGroupLink {
  roomName: string;
  roomCode: string;
  url: string;
  playerName: string | null;
  isCoordinator: boolean;
  stampedCount: number | null;
  squareCount: number | null;
  seasonYear: number | null;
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
  if (!raw || raw.length > URL_MAX) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeOptionalInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

function normalizeGroups(raw: unknown): NormalizedGroupLink[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length < MIN_GROUPS || raw.length > MAX_GROUPS) return null;

  const normalized: NormalizedGroupLink[] = [];
  const seenCodes = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const rec = item as Record<string, unknown>;
    const roomName = clampString(rec.roomName, ROOM_NAME_MAX);
    const roomCode = clampString(rec.roomCode, 12).toUpperCase();
    const url = clampString(rec.url, URL_MAX);

    if (!roomName || !ROOM_CODE_PATTERN.test(roomCode) || !isSafeHttpUrl(url)) {
      return null;
    }
    if (seenCodes.has(roomCode)) continue;
    seenCodes.add(roomCode);

    const playerName = clampString(rec.playerName, NAME_MAX) || null;
    const isCoordinator = rec.isCoordinator === true;
    const squareCount = normalizeOptionalInt(rec.squareCount, 1, 10);
    const stampedCount =
      squareCount !== null ? normalizeOptionalInt(rec.stampedCount, 0, squareCount) : null;
    const seasonYear = normalizeOptionalInt(rec.seasonYear, 2025, 2100);

    normalized.push({
      roomName,
      roomCode,
      url,
      playerName,
      isCoordinator,
      stampedCount,
      squareCount,
      seasonYear,
    });
  }

  return normalized.length > 0 ? normalized : null;
}

function buildEmailHtml(params: {
  name: string;
  groups: NormalizedGroupLink[];
}): string {
  const safeName = escapeHtml(params.name);
  const count = params.groups.length;
  const heading = count === 1 ? 'Your Bells Bingo Link' : 'Your Bells Bingo Links';
  const intro =
    count === 1
      ? `Hey ${safeName}, here&rsquo;s your personal return link for your Bells Bingo group.`
      : `Hey ${safeName}, here are your personal return links for all <strong style="color:#f5d88e;">${count}</strong> of your Bells Bingo groups.`;

  const rowsHtml = params.groups
    .map((group) => {
      const safeRoomName = escapeHtml(group.roomName);
      const safeRoomCode = escapeHtml(group.roomCode);
      const safeUrl = escapeHtml(group.url);
      const metaParts: string[] = [];
      if (group.playerName) metaParts.push(escapeHtml(group.playerName));
      if (group.isCoordinator) metaParts.push('Group Admin');
      if (group.stampedCount !== null && group.squareCount !== null) {
        metaParts.push(`${group.stampedCount}/${group.squareCount} hit`);
      }
      const metaHtml =
        metaParts.length > 0
          ? `<p style="margin:0 0 12px;font-size:12px;color:#99a3b8;">${metaParts.join(' &middot; ')}</p>`
          : '<div style="height:8px;"></div>';

      return `<div style="margin:0 0 14px;padding:16px;background-color:#16233c;border:1px solid #374c78;border-radius:12px;">
        <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
          ROOM: ${safeRoomCode}${group.seasonYear ? ` &middot; ${group.seasonYear}` : ''}
        </p>
        <p style="margin:0 0 4px;font-size:16px;font-weight:700;color:#fbf6ea;line-height:1.3;">
          ${safeRoomName}
        </p>
        ${metaHtml}
        <a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background-color:#e4bd62;color:#0b1221;font-size:13px;font-weight:700;text-decoration:none;border-radius:10px;">
          Open ${safeRoomName}
        </a>
        <p style="margin:10px 0 0;font-size:11px;color:#99a3b8;word-break:break-all;">
          <a href="${safeUrl}" style="color:#f5d88e;text-decoration:underline;">${safeUrl}</a>
        </p>
      </div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Bells Bingo: Your Personal Links</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#0b1221;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fbf6ea;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#121c31;border:1px solid #374c78;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 18px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
            BELLS BINGO &middot; ${DEFAULT_SEASON_YEAR}
          </p>
          <h1 style="margin:0 0 10px;font-size:24px;line-height:1.25;color:#fbf6ea;">
            ${heading}
          </h1>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.55;color:#d0c8b8;">
            ${intro}
          </p>
          ${rowsHtml}
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px 20px;border-top:1px solid #253454;font-size:12px;color:#99a3b8;line-height:1.45;">
          Keep this email handy — each link takes you straight back to your board on any device.
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildEmailText(params: {
  name: string;
  groups: NormalizedGroupLink[];
}): string {
  const lines: string[] = [
    `Bells Bingo — Your Personal Group Links`,
    '',
    `Hey ${params.name},`,
    `Here ${params.groups.length === 1 ? 'is your personal return link' : 'are your personal return links'}:`,
    '',
  ];

  for (const group of params.groups) {
    const metaParts: string[] = [`Room: ${group.roomCode}`];
    if (group.isCoordinator) metaParts.push('Group Admin');
    if (group.stampedCount !== null && group.squareCount !== null) {
      metaParts.push(`${group.stampedCount}/${group.squareCount} hit`);
    }
    lines.push(`${group.roomName} (${metaParts.join(' · ')})`);
    lines.push(group.url);
    lines.push('');
  }

  lines.push('Keep this email handy to jump straight back to your board on any device.');
  return lines.join('\n');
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
  const name = clampString(record.name, NAME_MAX) || 'Player';
  const groups = normalizeGroups(record.groups);

  if (!email || !EMAIL_PATTERN.test(email)) {
    res.status(400).json({ sent: false, error: 'A valid email address is required.' });
    return;
  }
  if (!groups) {
    res.status(400).json({ sent: false, error: 'Please include at least one valid group link.' });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    const result: SendLinksEmailResult = {
      sent: false,
      error: 'Email delivery is not configured yet. Ask the admin to add RESEND_API_KEY.',
    };
    res.status(503).json(result);
    return;
  }

  const fromAddress =
    process.env.EMAIL_FROM?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
  const subject =
    groups.length === 1
      ? `Bells Bingo: Your personal link for ${groups[0].roomName} (${groups[0].roomCode})`
      : `Bells Bingo: Your personal links for ${groups.length} groups`;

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
        html: buildEmailHtml({ name, groups }),
        text: buildEmailText({ name, groups }),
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
      console.error(`[send-links] Resend returned HTTP ${response.status}`);
      const errorMessage = extractResendErrorMessage(errorPayload, response.status);
      const statusCode =
        response.status === 429
          ? 429
          : response.status >= 400 && response.status < 500
            ? response.status
            : 502;
      const result: SendLinksEmailResult = { sent: false, error: errorMessage };
      res.status(statusCode).json(result);
      return;
    }

    const result: SendLinksEmailResult = { sent: true };
    res.status(200).json(result);
  } catch (error) {
    console.error(
      '[send-links] failed:',
      error instanceof Error ? error.message : 'unknown error',
    );
    const isAbort = error instanceof Error && error.name === 'AbortError';
    const result: SendLinksEmailResult = {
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
