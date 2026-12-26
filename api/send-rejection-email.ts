export interface RejectionEmailResult {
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
const REASON_MAX = 280;
const RETURN_URL_MAX = 512;
const RESEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = 'Bells Bingo <onboarding@resend.dev>';
const EMAIL_SUBJECT = 'Bells Bingo: Try again buddy! Your board needs a tweak';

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

function buildEmailHtml(params: {
  name: string;
  roomName: string;
  roomCode: string;
  reason: string;
  returnUrl: string;
}): string {
  const safeName = escapeHtml(params.name);
  const safeRoomName = escapeHtml(params.roomName);
  const safeRoomCode = escapeHtml(params.roomCode);
  const safeReason = escapeHtml(params.reason);
  const safeUrl = escapeHtml(params.returnUrl);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(EMAIL_SUBJECT)}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#0b1221;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fbf6ea;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background-color:#121c31;border:1px solid #374c78;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 18px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#f28492;font-weight:700;">
            REJECTED &middot; ${safeRoomName} (${safeRoomCode})
          </p>
          <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#fbf6ea;">
            Try again, buddy!
          </h1>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#d0c8b8;">
            Hey ${safeName}, your Group Captain bumped your Bells Bingo board back for a quick tweak before it locks in for the year.
          </p>
          <div style="margin:0 0 20px;padding:14px 16px;background-color:#2c151d;border:1px solid #7e3342;border-radius:12px;">
            <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#f28492;font-weight:700;">
              Reason from your Group Captain
            </p>
            <p style="margin:0;font-size:15px;line-height:1.5;color:#fbf6ea;">
              ${safeReason}
            </p>
          </div>
          <p style="margin:0 0 22px;font-size:14px;line-height:1.5;color:#99a3b8;">
            Good news: all your saved predictions are still sitting there waiting. Fix what&rsquo;s needed and hit Submit Board again!
          </p>
          <a href="${safeUrl}" style="display:inline-block;padding:13px 22px;background-color:#e4bd62;color:#0b1221;font-size:14px;font-weight:700;text-decoration:none;border-radius:12px;">
            Fix My Bells Bingo Board
          </a>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px 22px;border-top:1px solid #253454;font-size:12px;color:#99a3b8;line-height:1.45;">
          Room code: <strong style="color:#f5d88e;">${safeRoomCode}</strong><br />
          Or paste this link: <a href="${safeUrl}" style="color:#f5d88e;word-break:break-all;">${safeUrl}</a>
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
  reason: string;
  returnUrl: string;
}): string {
  return [
    `Try again, buddy!`,
    '',
    `Hey ${params.name}, your Group Captain sent your Bells Bingo board for "${params.roomName}" (${params.roomCode}) back for a quick tweak.`,
    '',
    `Reason: ${params.reason}`,
    '',
    'All your saved predictions are still there. Open your board, make the fix, and submit again:',
    params.returnUrl,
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
  const name = clampString(record.name, NAME_MAX);
  const roomName = clampString(record.roomName, ROOM_NAME_MAX);
  const roomCode = clampString(record.roomCode, 12).toUpperCase();
  const reason = clampString(record.reason, REASON_MAX);
  const returnUrl = clampString(record.returnUrl, RETURN_URL_MAX);

  if (!to || !EMAIL_PATTERN.test(to)) {
    res.status(400).json({ error: 'Valid recipient email is required' });
    return;
  }
  if (!name) {
    res.status(400).json({ error: 'Player name is required' });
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
  if (!reason) {
    res.status(400).json({ error: 'Rejection reason is required' });
    return;
  }
  if (!isSafeHttpUrl(returnUrl)) {
    res.status(400).json({ error: 'Valid http(s) returnUrl is required' });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    const result: RejectionEmailResult = { sent: false, reason: 'not_configured' };
    res.status(200).json(result);
    return;
  }

  const fromAddress =
    process.env.EMAIL_FROM?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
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
        subject: EMAIL_SUBJECT,
        html: buildEmailHtml({ name, roomName, roomCode, reason, returnUrl }),
        text: buildEmailText({ name, roomName, roomCode, reason, returnUrl }),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.error(`[send-rejection-email] Resend returned HTTP ${response.status}`);
      const result: RejectionEmailResult = { sent: false, reason: 'send_failed' };
      res.status(200).json(result);
      return;
    }

    const result: RejectionEmailResult = { sent: true };
    res.status(200).json(result);
  } catch (error) {
    console.error(
      '[send-rejection-email] failed:',
      error instanceof Error ? error.message : 'unknown error',
    );
    const result: RejectionEmailResult = { sent: false, reason: 'send_failed' };
    res.status(200).json(result);
  } finally {
    clearTimeout(timeoutId);
  }
}
