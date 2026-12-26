export interface ViceCaptainEmailResult {
  sent: boolean;
  reason?: 'not_configured' | 'send_failed';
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
const ACTION_URL_MAX = 512;
const RESEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = 'Bells Bingo <onboarding@resend.dev>';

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
  if (!raw || raw.length > ACTION_URL_MAX) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildHtml(params: {
  viceName: string;
  captainName: string;
  roomName: string;
  roomCode: string;
  pendingCount: number;
  actionUrl: string;
}): string {
  const safeVice = escapeHtml(params.viceName);
  const safeCaptain = escapeHtml(params.captainName);
  const safeRoomName = escapeHtml(params.roomName);
  const safeRoomCode = escapeHtml(params.roomCode);
  const safeUrl = escapeHtml(params.actionUrl);
  const pendingLine =
    params.pendingCount > 0
      ? `There ${params.pendingCount === 1 ? 'is' : 'are'} currently <strong style="color:#f5d88e;">${params.pendingCount} pending ${params.pendingCount === 1 ? 'item' : 'items'}</strong> waiting for your review.`
      : 'Everything is all caught up right now — you will get a daily digest whenever something needs your review.';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>You're Vice Captain for ${safeRoomName}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#0b1221;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fbf6ea;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background-color:#121c31;border:1px solid #374c78;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 18px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
            BELLS BINGO &middot; VICE CAPTAIN &middot; ${safeRoomName} (${safeRoomCode})
          </p>
          <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#fbf6ea;">
            You&rsquo;ve got the Captain&rsquo;s hat!
          </h1>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#d0c8b8;">
            Hey ${safeVice}, ${safeCaptain} has handed Vice Captain duties for <strong style="color:#fbf6ea;">${safeRoomName}</strong> over to you. You can now review boards, approve bingo claims, and break Tribunal ties.
          </p>
          <div style="margin:0 0 20px;padding:14px 16px;background-color:#16233c;border:1px solid #374c78;border-radius:12px;">
            <p style="margin:0;font-size:14px;line-height:1.5;color:#fbf6ea;">
              ${pendingLine}
            </p>
          </div>
          <a href="${safeUrl}" style="display:inline-block;padding:13px 22px;background-color:#e4bd62;color:#0b1221;font-size:14px;font-weight:700;text-decoration:none;border-radius:12px;">
            Open ${safeRoomName}
          </a>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px 22px;border-top:1px solid #253454;font-size:12px;color:#99a3b8;line-height:1.45;">
          Room code: <strong style="color:#f5d88e;">${safeRoomCode}</strong><br />
          Direct link: <a href="${safeUrl}" style="color:#f5d88e;word-break:break-all;">${safeUrl}</a>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildText(params: {
  viceName: string;
  captainName: string;
  roomName: string;
  roomCode: string;
  pendingCount: number;
  actionUrl: string;
}): string {
  const pendingLine =
    params.pendingCount > 0
      ? `There ${params.pendingCount === 1 ? 'is' : 'are'} currently ${params.pendingCount} pending ${params.pendingCount === 1 ? 'item' : 'items'} waiting for your review.`
      : 'Everything is caught up right now — you will get a daily digest whenever something needs review.';

  return [
    `Hey ${params.viceName},`,
    '',
    `${params.captainName} handed Vice Captain duties for "${params.roomName}" (${params.roomCode}) over to you.`,
    pendingLine,
    '',
    'Open the room:',
    params.actionUrl,
  ].join('\n');
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({ error: 'Invalid JSON body' });
      return;
    }
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.status(400).json({ error: 'Expected a JSON object' });
    return;
  }

  const record = body as Record<string, unknown>;
  const to = clampString(record.to, EMAIL_MAX).toLowerCase();
  const viceName = clampString(record.viceName, NAME_MAX);
  const captainName = clampString(record.captainName, NAME_MAX) || 'Your Group Captain';
  const roomName = clampString(record.roomName, ROOM_NAME_MAX);
  const roomCode = clampString(record.roomCode, 12).toUpperCase();
  const actionUrl = clampString(record.actionUrl, ACTION_URL_MAX);
  const rawPendingCount =
    typeof record.pendingCount === 'number' && Number.isFinite(record.pendingCount)
      ? Math.max(0, Math.min(999, Math.round(record.pendingCount)))
      : 0;

  if (!to || !EMAIL_PATTERN.test(to)) {
    res.status(400).json({ error: 'Valid recipient email is required' });
    return;
  }
  if (!viceName) {
    res.status(400).json({ error: 'Vice Captain name is required' });
    return;
  }
  if (!roomName) {
    res.status(400).json({ error: 'Room name is required' });
    return;
  }
  if (!ROOM_CODE_PATTERN.test(roomCode)) {
    res.status(400).json({ error: 'Valid room code is required' });
    return;
  }
  if (!isSafeHttpUrl(actionUrl)) {
    res.status(400).json({ error: 'Valid http(s) actionUrl is required' });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    const result: ViceCaptainEmailResult = { sent: false, reason: 'not_configured' };
    res.status(200).json(result);
    return;
  }

  const fromAddress =
    process.env.EMAIL_FROM?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
  const subject = `Bells Bingo: You're now Vice Captain for ${roomName} (${roomCode})`;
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
        to: [to],
        subject,
        html: buildHtml({
          viceName,
          captainName,
          roomName,
          roomCode,
          pendingCount: rawPendingCount,
          actionUrl,
        }),
        text: buildText({
          viceName,
          captainName,
          roomName,
          roomCode,
          pendingCount: rawPendingCount,
          actionUrl,
        }),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.error(`[send-vice-captain-email] Resend returned HTTP ${response.status}`);
      const result: ViceCaptainEmailResult = { sent: false, reason: 'send_failed' };
      res.status(200).json(result);
      return;
    }

    const result: ViceCaptainEmailResult = { sent: true };
    res.status(200).json(result);
  } catch (error) {
    console.error(
      '[send-vice-captain-email] failed:',
      error instanceof Error ? error.message : 'unknown error',
    );
    const result: ViceCaptainEmailResult = { sent: false, reason: 'send_failed' };
    res.status(200).json(result);
  } finally {
    clearTimeout(timeoutId);
  }
}
