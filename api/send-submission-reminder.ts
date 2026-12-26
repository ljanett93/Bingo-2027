export interface ReminderRecipientInput {
  email: string;
  name: string;
  filledCount: number;
  personalUrl?: string;
}

export interface SendSubmissionReminderResult {
  sent: boolean;
  sentCount: number;
  failedCount: number;
  deliveredEmails: string[];
  failedEmails: string[];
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
const LOCAL_DATETIME_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$/;
const EMAIL_MAX = 160;
const NAME_MAX = 80;
const ROOM_NAME_MAX = 80;
const RETURN_URL_MAX = 512;
const MAX_RECIPIENTS = 50;
const RESEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = 'Bells Bingo <noreply@bellsbingo.co.uk>';
const DEFAULT_APP_URL =
  'https://ais-pre-nnlmq3o4afdi25u5diacld-462595165378.europe-west2.run.app';
const DEFAULT_SEASON_YEAR = 2027;

interface NormalizedRecipient {
  email: string;
  name: string;
  filledCount: number;
  actionUrl: string;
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

function normalizeSeasonYear(raw: unknown): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 2025 && raw <= 2100) {
    return raw;
  }
  return DEFAULT_SEASON_YEAR;
}

function formatDeadlineLabel(raw: string | null): string | null {
  if (!raw || !LOCAL_DATETIME_PATTERN.test(raw)) return null;
  const [datePart, timePart] = raw.split('T');
  const [yearStr, monthStr, dayStr] = datePart.split('-');
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)));
  if (Number.isNaN(date.getTime())) return null;
  const formattedDate = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
  return `${formattedDate}, ${timePart}`;
}

function buildReminderHtml(params: {
  name: string;
  roomName: string;
  roomCode: string;
  seasonYear: number;
  filledCount: number;
  squareCount: number;
  deadlineLabel: string | null;
  actionUrl: string;
}): string {
  const safeName = escapeHtml(params.name);
  const safeRoomName = escapeHtml(params.roomName);
  const safeRoomCode = escapeHtml(params.roomCode);
  const safeUrl = escapeHtml(params.actionUrl);
  const remaining = Math.max(0, params.squareCount - params.filledCount);
  const progressPct = Math.min(
    100,
    Math.max(0, Math.round((params.filledCount / Math.max(1, params.squareCount)) * 100)),
  );
  const deadlineBlock = params.deadlineLabel
    ? `<div style="margin:0 0 18px;padding:12px 14px;background-color:#1c2538;border:1px solid #e4bd62;border-radius:12px;">
        <p style="margin:0 0 3px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
          Submission Deadline
        </p>
        <p style="margin:0;font-size:15px;font-weight:600;color:#fbf6ea;">
          ${escapeHtml(params.deadlineLabel)}
        </p>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Bells Bingo: Submit your ${params.seasonYear} card</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#0b1221;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fbf6ea;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#121c31;border:1px solid #374c78;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 20px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
            BELLS BINGO &middot; ${params.seasonYear} REMINDER
          </p>
          <h1 style="margin:0 0 10px;font-size:23px;line-height:1.25;color:#fbf6ea;">
            Don&rsquo;t forget to lock in your card!
          </h1>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#d0c8b8;">
            Hey ${safeName}, you&rsquo;re approved in <strong style="color:#fbf6ea;">${safeRoomName}</strong> (${safeRoomCode}), but your bingo card hasn&rsquo;t been submitted yet.
          </p>
          <div style="margin:0 0 16px;padding:14px 16px;background-color:#0f172a;border:1px solid #253454;border-radius:12px;">
            <p style="margin:0 0 8px;font-size:13px;color:#d0c8b8;">
              Your progress: <strong style="color:#e4bd62;">${params.filledCount} of ${params.squareCount}</strong> squares filled${
                remaining > 0 ? ` (${remaining} left)` : ' &mdash; ready to submit!'
              }
            </p>
            <div style="width:100%;height:8px;background-color:#1e293b;border-radius:999px;overflow:hidden;">
              <div style="width:${progressPct}%;height:8px;background-color:#e4bd62;border-radius:999px;"></div>
            </div>
          </div>
          ${deadlineBlock}
          <a href="${safeUrl}" style="display:inline-block;padding:13px 22px;background-color:#e4bd62;color:#0b1221;font-size:14px;font-weight:700;text-decoration:none;border-radius:12px;">
            Finish &amp; Submit My Card
          </a>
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

function buildReminderText(params: {
  name: string;
  roomName: string;
  roomCode: string;
  seasonYear: number;
  filledCount: number;
  squareCount: number;
  deadlineLabel: string | null;
  actionUrl: string;
}): string {
  const lines = [
    `Bells Bingo ${params.seasonYear} — Card Submission Reminder`,
    '',
    `Hey ${params.name},`,
    `You're approved in "${params.roomName}" (${params.roomCode}), but your bingo card hasn't been submitted yet.`,
    '',
    `Progress: ${params.filledCount} of ${params.squareCount} squares filled.`,
  ];
  if (params.deadlineLabel) {
    lines.push(`Submission deadline: ${params.deadlineLabel}`);
  }
  lines.push('', 'Finish and lock in your card here:', params.actionUrl);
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
    res.status(405).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'Method not allowed.',
    });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({
        sent: false,
        sentCount: 0,
        failedCount: 0,
        deliveredEmails: [],
        failedEmails: [],
        error: 'Invalid JSON body.',
      });
      return;
    }
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'Expected a JSON object.',
    });
    return;
  }

  const record = body as Record<string, unknown>;
  const roomName = clampString(record.roomName, ROOM_NAME_MAX);
  const roomCode = clampString(record.roomCode, 12).toUpperCase();
  const seasonYear = normalizeSeasonYear(record.seasonYear);
  const rawSquareCount =
    typeof record.squareCount === 'number' && Number.isFinite(record.squareCount)
      ? Math.round(record.squareCount)
      : 6;
  const squareCount = Math.min(10, Math.max(3, rawSquareCount));

  if (!roomName) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'Room name is required.',
    });
    return;
  }
  if (!ROOM_CODE_PATTERN.test(roomCode)) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'A valid room code is required.',
    });
    return;
  }

  const rawDeadline =
    typeof record.submissionDeadlineAt === 'string'
      ? record.submissionDeadlineAt.trim()
      : null;
  if (rawDeadline && !LOCAL_DATETIME_PATTERN.test(rawDeadline)) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'Invalid submission deadline format.',
    });
    return;
  }
  const deadlineLabel = formatDeadlineLabel(rawDeadline);

  const rawReturnUrl = clampString(record.returnUrl, RETURN_URL_MAX);
  const defaultRoomUrl = rawReturnUrl || `${DEFAULT_APP_URL}/?room=${encodeURIComponent(roomCode)}`;
  if (!isSafeHttpUrl(defaultRoomUrl)) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'Invalid return link URL.',
    });
    return;
  }

  if (!Array.isArray(record.recipients) || record.recipients.length === 0) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'At least one eligible recipient is required.',
    });
    return;
  }
  if (record.recipients.length > MAX_RECIPIENTS) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: `Maximum ${MAX_RECIPIENTS} recipients per reminder batch.`,
    });
    return;
  }

  const seenEmails = new Set<string>();
  const recipients: NormalizedRecipient[] = [];
  for (const item of record.recipients) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    const email = clampString(entry.email, EMAIL_MAX).toLowerCase();
    if (!email || !EMAIL_PATTERN.test(email) || seenEmails.has(email)) continue;
    seenEmails.add(email);
    const name = clampString(entry.name, NAME_MAX) || 'Player';
    const rawFilled =
      typeof entry.filledCount === 'number' && Number.isFinite(entry.filledCount)
        ? Math.round(entry.filledCount)
        : 0;
    const filledCount = Math.min(squareCount, Math.max(0, rawFilled));
    const candidatePersonalUrl = clampString(entry.personalUrl, RETURN_URL_MAX);
    const actionUrl =
      candidatePersonalUrl && isSafeHttpUrl(candidatePersonalUrl)
        ? candidatePersonalUrl
        : defaultRoomUrl;
    recipients.push({ email, name, filledCount, actionUrl });
  }

  if (recipients.length === 0) {
    res.status(400).json({
      sent: false,
      sentCount: 0,
      failedCount: 0,
      deliveredEmails: [],
      failedEmails: [],
      error: 'No valid recipient email addresses were provided.',
    });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      sent: false,
      sentCount: 0,
      failedCount: recipients.length,
      deliveredEmails: [],
      failedEmails: recipients.map((r) => r.email),
      error: 'Email delivery is not configured yet. Ask the admin to add RESEND_API_KEY.',
    });
    return;
  }

  const fromAddress =
    process.env.EMAIL_FROM?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
  const subject = `Bells Bingo: Submit your card for ${roomName} (${roomCode})`;
  const deliveredEmails: string[] = [];
  const failedEmails: string[] = [];
  let firstError = '';
  let firstErrorStatus = 502;

  for (const recipient of recipients) {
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
          to: [recipient.email],
          subject,
          html: buildReminderHtml({
            name: recipient.name,
            roomName,
            roomCode,
            seasonYear,
            filledCount: recipient.filledCount,
            squareCount,
            deadlineLabel,
            actionUrl: recipient.actionUrl,
          }),
          text: buildReminderText({
            name: recipient.name,
            roomName,
            roomCode,
            seasonYear,
            filledCount: recipient.filledCount,
            squareCount,
            deadlineLabel,
            actionUrl: recipient.actionUrl,
          }),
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
        console.error(`[send-submission-reminder] Resend returned HTTP ${response.status}`);
        failedEmails.push(recipient.email);
        if (!firstError) {
          firstError = extractResendErrorMessage(errorPayload, response.status);
          firstErrorStatus =
            response.status === 429
              ? 429
              : response.status >= 400 && response.status < 500
                ? response.status
                : 502;
        }
      } else {
        deliveredEmails.push(recipient.email);
      }
    } catch (error) {
      console.error(
        '[send-submission-reminder] failed:',
        error instanceof Error ? error.message : 'unknown error',
      );
      failedEmails.push(recipient.email);
      if (!firstError) {
        const isAbort = error instanceof Error && error.name === 'AbortError';
        firstError = isAbort
          ? 'The email service timed out. Please try again.'
          : 'Could not reach the email service. Please try again.';
        firstErrorStatus = 502;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  if (deliveredEmails.length === 0) {
    const result: SendSubmissionReminderResult = {
      sent: false,
      sentCount: 0,
      failedCount: failedEmails.length,
      deliveredEmails,
      failedEmails,
      error: firstError || 'Failed to send reminder emails.',
    };
    res.status(firstErrorStatus).json(result);
    return;
  }

  const result: SendSubmissionReminderResult = {
    sent: true,
    sentCount: deliveredEmails.length,
    failedCount: failedEmails.length,
    deliveredEmails,
    failedEmails,
    ...(failedEmails.length > 0 && firstError
      ? { error: `Sent to ${deliveredEmails.length}, failed for ${failedEmails.length}: ${firstError}` }
      : {}),
  };
  res.status(200).json(result);
}
