import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApps, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import {
  buildCaptainOutboxDocId,
  buildSubmissionReminderOutboxDocId,
  computePendingCaptainCounts,
  countFilledSquaresSimple,
  findUnsubmittedApprovedPlayersWithEmail,
  formatDateTimeLabel,
  formatPendingActionsSummary,
  getTodayUtcIsoDate,
  isBasicValidEmail,
  resolveActiveLeaderForEmail,
  type EmailDisputeLike,
  type EmailParticipantLike,
} from '../../src/lib/emailHelpers.ts';

interface ApiRequest {
  method?: string;
  body?: unknown;
  query?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
}

interface OutboxDocRecord {
  id: string;
  recipientEmail: string;
  recipientName: string;
  type: 'captain_pending_actions' | 'vice_captain_assigned' | 'card_submission_reminder';
  roomCode: string;
  roomName: string;
  subject: string;
  summary: string;
  actionUrl: string;
  status: 'pending' | 'sent' | 'failed';
  digestDate: string;
}

const ROOM_CODE_PATTERN = /^[A-Z0-9]{4,12}$/;
const ACTION_URL_MAX = 512;
const RESEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = 'Bells Bingo <noreply@bellsbingo.co.uk>';

function getHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string {
  if (!headers) return '';
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (typeof direct === 'string') return direct.trim();
  if (Array.isArray(direct) && typeof direct[0] === 'string') return direct[0].trim();
  return '';
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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

let cachedDb: Firestore | null = null;

function getServerFirestore(): Firestore | null {
  if (cachedDb) return cachedDb;

  let config: {
    apiKey?: string;
    authDomain?: string;
    projectId?: string;
    storageBucket?: string;
    messagingSenderId?: string;
    appId?: string;
    firestoreDatabaseId?: string;
  } | null = null;

  const envApiKey = process.env.VITE_FIREBASE_API_KEY?.trim();
  const envProjectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const envAppId = process.env.VITE_FIREBASE_APP_ID?.trim();

  if (envApiKey && envProjectId && envAppId && !envApiKey.startsWith('YOUR_')) {
    config = {
      apiKey: envApiKey,
      authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
      projectId: envProjectId,
      storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
      messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
      appId: envAppId,
      firestoreDatabaseId: process.env.VITE_FIREBASE_DATABASE_ID?.trim(),
    };
  } else {
    try {
      const currentDir = path.dirname(fileURLToPath(import.meta.url));
      const configPath = path.resolve(currentDir, '../../firebase-applet-config.json');
      if (fs.existsSync(configPath)) {
        config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      }
    } catch (err) {
      console.error('[daily-emails] Failed to read firebase-applet-config.json:', err);
    }
  }

  if (!config?.apiKey || !config?.projectId || !config?.appId) {
    return null;
  }

  const app =
    getApps().find((existing) => existing.name === 'cron-mailer') ??
    initializeApp(
      {
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        storageBucket: config.storageBucket,
        messagingSenderId: config.messagingSenderId,
        appId: config.appId,
      },
      'cron-mailer',
    );

  cachedDb = config.firestoreDatabaseId
    ? getFirestore(app, config.firestoreDatabaseId)
    : getFirestore(app);
  return cachedDb;
}

function buildDigestHtml(recipientName: string, items: OutboxDocRecord[]): string {
  const safeName = escapeHtml(recipientName);
  const rowsHtml = items
    .map((item) => {
      const safeRoomName = escapeHtml(item.roomName);
      const safeRoomCode = escapeHtml(item.roomCode);
      const safeSummary = escapeHtml(item.summary);
      const safeUrl = isSafeHttpUrl(item.actionUrl) ? escapeHtml(item.actionUrl) : '';
      const badgeLabel =
        item.type === 'vice_captain_assigned' ? 'VICE CAPTAIN' : 'PENDING REVIEW';
      return `<div style="margin:0 0 14px;padding:14px 16px;background-color:#16233c;border:1px solid #374c78;border-radius:12px;">
        <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
          ${badgeLabel} &middot; ${safeRoomName} (${safeRoomCode})
        </p>
        <p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#fbf6ea;">
          ${safeSummary}
        </p>
        ${
          safeUrl
            ? `<a href="${safeUrl}" style="display:inline-block;padding:8px 14px;background-color:#e4bd62;color:#0b1221;font-size:12px;font-weight:700;text-decoration:none;border-radius:10px;">Review in ${safeRoomName}</a>`
            : ''
        }
      </div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Bells Bingo: Daily Digest</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#0b1221;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fbf6ea;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#121c31;border:1px solid #374c78;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 16px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
            BELLS BINGO &middot; DAILY CAPTAIN DIGEST
          </p>
          <h1 style="margin:0 0 12px;font-size:22px;line-height:1.25;color:#fbf6ea;">
            Hey ${safeName}, here&rsquo;s what needs your review
          </h1>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#d0c8b8;">
            We pooled updates from all your Bells Bingo groups into one quick summary so your inbox stays calm.
          </p>
          ${rowsHtml}
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px 20px;border-top:1px solid #253454;font-size:12px;color:#99a3b8;line-height:1.45;">
          You&rsquo;re receiving this because you&rsquo;re an active Group Captain or Vice Captain with pending approvals.
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildDigestText(recipientName: string, items: OutboxDocRecord[]): string {
  const lines = [
    `Hey ${recipientName},`,
    '',
    'Here is your daily Bells Bingo summary across your groups:',
    '',
  ];
  for (const item of items) {
    lines.push(`- ${item.roomName} (${item.roomCode}): ${item.summary}`);
    if (isSafeHttpUrl(item.actionUrl)) {
      lines.push(`  Open: ${item.actionUrl}`);
    }
  }
  return lines.join('\n');
}

function buildReminderHtml(item: OutboxDocRecord): string {
  const safeName = escapeHtml(item.recipientName);
  const safeRoomName = escapeHtml(item.roomName);
  const safeRoomCode = escapeHtml(item.roomCode);
  const safeSummary = escapeHtml(item.summary);
  const safeUrl = isSafeHttpUrl(item.actionUrl) ? escapeHtml(item.actionUrl) : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Bells Bingo: Card Submission Reminder</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#0b1221;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#fbf6ea;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#121c31;border:1px solid #374c78;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 20px;">
          <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#e4bd62;font-weight:700;">
            BELLS BINGO &middot; CARD REMINDER
          </p>
          <h1 style="margin:0 0 12px;font-size:23px;line-height:1.25;color:#fbf6ea;">
            Hey ${safeName}, submit your card for ${safeRoomName}!
          </h1>
          <div style="margin:0 0 18px;padding:14px 16px;background-color:#0f172a;border:1px solid #e4bd62;border-radius:12px;">
            <p style="margin:0;font-size:14px;line-height:1.55;color:#fbf6ea;">
              ${safeSummary}
            </p>
          </div>
          ${
            safeUrl
              ? `<a href="${safeUrl}" style="display:inline-block;padding:13px 22px;background-color:#e4bd62;color:#0b1221;font-size:14px;font-weight:700;text-decoration:none;border-radius:12px;">Open ${safeRoomName}</a>`
              : ''
          }
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px 22px;border-top:1px solid #253454;font-size:12px;color:#99a3b8;line-height:1.45;">
          Room code: <strong style="color:#e4bd62;">${safeRoomCode}</strong><br />
          ${safeUrl ? `Direct link: <a href="${safeUrl}" style="color:#e4bd62;word-break:break-all;">${safeUrl}</a>` : ''}
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buildReminderText(item: OutboxDocRecord): string {
  const lines = [
    `Bells Bingo — Card Submission Reminder`,
    '',
    `Hey ${item.recipientName},`,
    item.summary,
  ];
  if (isSafeHttpUrl(item.actionUrl)) {
    lines.push('', `Open ${item.roomName} (${item.roomCode}):`, item.actionUrl);
  }
  return lines.join('\n');
}

function extractRequestedRoomCodes(req: ApiRequest): string[] {
  const codes = new Set<string>();
  const addCode = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const cleaned = raw.trim().toUpperCase();
    if (ROOM_CODE_PATTERN.test(cleaned)) codes.add(cleaned);
  };

  if (req.query?.rooms && typeof req.query.rooms === 'string') {
    for (const part of req.query.rooms.split(',')) addCode(part);
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const rawList = (body as Record<string, unknown>).roomCodes;
    if (Array.isArray(rawList)) {
      for (const item of rawList) addCode(item);
    }
  }

  return Array.from(codes).slice(0, 50);
}

function resolveBaseUrl(req: ApiRequest): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && isSafeHttpUrl(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const host = getHeaderValue(req.headers, 'x-forwarded-host') || getHeaderValue(req.headers, 'host');
  const proto = getHeaderValue(req.headers, 'x-forwarded-proto') || 'https';
  if (host) {
    const candidate = `${proto === 'http' ? 'http' : 'https'}://${host}`;
    if (isSafeHttpUrl(candidate)) return candidate.replace(/\/+$/, '');
  }
  return 'https://ais-pre-nnlmq3o4afdi25u5diacld-462595165378.europe-west2.run.app';
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (configuredSecret) {
    const authHeader = getHeaderValue(req.headers, 'authorization');
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const headerSecret = getHeaderValue(req.headers, 'x-cron-secret');
    const supplied = bearerToken || headerSecret;
    if (!supplied || !timingSafeEquals(supplied, configuredSecret)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
  }

  const db = getServerFirestore();
  if (!db) {
    res.status(503).json({ error: 'Firebase is not configured on the server.' });
    return;
  }

  const todayIso = getTodayUtcIsoDate();
  const baseUrl = resolveBaseUrl(req);
  const requestedRoomCodes = extractRequestedRoomCodes(req);
  let queuedCaptainAlerts = 0;
  let queuedSubmissionReminders = 0;

  // Step 1: Refresh Captain pending action alerts for any explicitly requested room codes.
  // (Rooms collection stays non-listable for privacy; client activity also keeps emailOutbox synced.)
  for (const roomCode of requestedRoomCodes) {
    try {
      const roomSnap = await getDoc(doc(db, 'rooms', roomCode));
      if (!roomSnap.exists()) continue;
      const roomData = roomSnap.data();
      const roomName =
        typeof roomData.name === 'string' && roomData.name.trim()
          ? roomData.name.trim().slice(0, 80)
          : roomCode;

      const [playersSnap, disputesSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'rooms', roomCode, 'players'),
            where('status', 'in', ['pending', 'approved']),
            limit(100),
          ),
        ),
        getDocs(
          query(
            collection(db, 'rooms', roomCode, 'disputes'),
            where('status', 'in', ['open', 'awaiting_captain', 'resolved']),
            limit(100),
          ),
        ),
      ]);

      const players: EmailParticipantLike[] = playersSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: typeof data.name === 'string' ? data.name : 'Player',
          email: typeof data.email === 'string' ? data.email : '',
          status: typeof data.status === 'string' ? data.status : 'approved',
          role: typeof data.role === 'string' ? data.role : 'member',
          isCoordinator: data.isCoordinator === true,
          boardLocked: data.boardLocked === true,
          guesses: Array.isArray(data.guesses) ? data.guesses : [],
        };
      });
      const disputes: EmailDisputeLike[] = disputesSnap.docs.map((d) => ({
        status: typeof d.data().status === 'string' ? d.data().status : 'open',
      }));

      const squareCount =
        typeof roomData.squareCount === 'number' &&
        Number.isInteger(roomData.squareCount) &&
        roomData.squareCount >= 3 &&
        roomData.squareCount <= 10
          ? roomData.squareCount
          : 6;
      const deadlineLabel = formatDateTimeLabel(
        typeof roomData.submissionDeadlineAt === 'string' ? roomData.submissionDeadlineAt : null,
      );

      // Queue card submission reminders for approved players with email who haven't locked their card yet.
      if (roomData.gameFinalised !== true) {
        const reminderTargets = findUnsubmittedApprovedPlayersWithEmail(players);
        for (const target of reminderTargets) {
          const outboxId = buildSubmissionReminderOutboxDocId(roomCode, todayIso, target.id);
          const outboxRef = doc(db, 'emailOutbox', outboxId);
          const existingRem = await getDoc(outboxRef);
          const filled = countFilledSquaresSimple(target.guesses);
          const remSummary = deadlineLabel
            ? `You've filled ${filled} of ${squareCount} squares in ${roomName}. Submission deadline: ${deadlineLabel}. Lock in your card before time runs out!`
            : `You've filled ${filled} of ${squareCount} squares in ${roomName}. Submit your bingo card to lock it in!`;
          const remSubject = `Bells Bingo: Submit your card for ${roomName} (${roomCode})`.slice(0, 160);
          const personalUrl = `${baseUrl}/?room=${encodeURIComponent(roomCode)}&player=${encodeURIComponent(target.id)}`.slice(
            0,
            ACTION_URL_MAX,
          );
          if (!existingRem.exists()) {
            await setDoc(outboxRef, {
              recipientEmail: target.email.trim().toLowerCase(),
              recipientName: target.name.trim().slice(0, 80) || 'Player',
              type: 'card_submission_reminder',
              roomCode,
              roomName,
              subject: remSubject,
              summary: remSummary.slice(0, 400),
              actionUrl: personalUrl,
              status: 'pending',
              digestDate: todayIso,
              createdAt: serverTimestamp(),
              sentAt: null,
            });
            queuedSubmissionReminders += 1;
          } else if (existingRem.data().status === 'pending') {
            await updateDoc(outboxRef, {
              recipientEmail: target.email.trim().toLowerCase(),
              recipientName: target.name.trim().slice(0, 80) || 'Player',
              roomName,
              subject: remSubject,
              summary: remSummary.slice(0, 400),
              actionUrl: personalUrl,
            });
          }
        }
      }

      const counts = computePendingCaptainCounts(players, disputes);
      if (counts.total === 0) continue;

      const { player: leader } = resolveActiveLeaderForEmail(
        {
          code: roomCode,
          name: roomName,
          captainId: typeof roomData.captainId === 'string' ? roomData.captainId : null,
          viceCaptainId: typeof roomData.viceCaptainId === 'string' ? roomData.viceCaptainId : null,
          delegatedToVice: roomData.delegatedToVice === true,
        },
        players,
      );
      if (!leader || !isBasicValidEmail(leader.email)) continue;

      const outboxId = buildCaptainOutboxDocId(roomCode, todayIso);
      const outboxRef = doc(db, 'emailOutbox', outboxId);
      const existingSnap = await getDoc(outboxRef);
      const summary = formatPendingActionsSummary(counts, roomName).slice(0, 400);
      const actionUrl = `${baseUrl}/?room=${encodeURIComponent(roomCode)}`.slice(0, ACTION_URL_MAX);
      const subject = `Bells Bingo: ${counts.total} pending ${counts.total === 1 ? 'review' : 'reviews'} in ${roomName}`.slice(
        0,
        160,
      );
      const pendingCountsPayload = {
        playersWaiting: counts.playersWaiting,
        boardsWaiting: counts.boardsWaiting,
        claimsWaiting: counts.claimsWaiting,
        tiedDisputes: counts.tiedDisputes,
        replacementsWaiting: counts.replacementsWaiting,
        total: counts.total,
      };

      if (!existingSnap.exists()) {
        await setDoc(outboxRef, {
          recipientEmail: leader.email.trim().toLowerCase(),
          recipientName: leader.name.trim().slice(0, 80) || 'Captain',
          type: 'captain_pending_actions',
          roomCode,
          roomName,
          subject,
          summary,
          actionUrl,
          status: 'pending',
          digestDate: todayIso,
          pendingCounts: pendingCountsPayload,
          createdAt: serverTimestamp(),
          sentAt: null,
        });
        queuedCaptainAlerts += 1;
      } else if (existingSnap.data().status === 'pending') {
        await updateDoc(outboxRef, {
          recipientEmail: leader.email.trim().toLowerCase(),
          recipientName: leader.name.trim().slice(0, 80) || 'Captain',
          roomName,
          subject,
          summary,
          actionUrl,
          pendingCounts: pendingCountsPayload,
        });
      }
    } catch (err) {
      console.error(`[daily-emails] Failed scanning room ${roomCode}:`, err);
    }
  }

  // Step 2: Query all pending outbox items.
  // Captain/VC items are pooled into one daily digest per email; card_submission_reminder items send individually with tailored copy.
  const pendingSnap = await getDocs(
    query(collection(db, 'emailOutbox'), where('status', '==', 'pending'), limit(100)),
  );
  const pooled = new Map<string, { recipientName: string; items: OutboxDocRecord[] }>();
  const reminders: OutboxDocRecord[] = [];

  for (const snap of pendingSnap.docs) {
    const data = snap.data();
    const recipientEmail =
      typeof data.recipientEmail === 'string' ? data.recipientEmail.trim().toLowerCase() : '';
    if (!isBasicValidEmail(recipientEmail)) continue;
    const itemType: OutboxDocRecord['type'] =
      data.type === 'vice_captain_assigned'
        ? 'vice_captain_assigned'
        : data.type === 'card_submission_reminder'
          ? 'card_submission_reminder'
          : 'captain_pending_actions';
    const item: OutboxDocRecord = {
      id: snap.id,
      recipientEmail,
      recipientName:
        typeof data.recipientName === 'string' && data.recipientName.trim()
          ? data.recipientName.trim().slice(0, 80)
          : itemType === 'card_submission_reminder'
            ? 'Player'
            : 'Captain',
      type: itemType,
      roomCode: typeof data.roomCode === 'string' ? data.roomCode : '',
      roomName: typeof data.roomName === 'string' ? data.roomName : 'Bells Bingo',
      subject:
        typeof data.subject === 'string'
          ? data.subject.startsWith('Bells Bingo:')
            ? data.subject
            : `Bells Bingo: ${data.subject}`
          : itemType === 'card_submission_reminder'
            ? 'Bells Bingo: Submit your card'
            : 'Bells Bingo: Pending review',
      summary: typeof data.summary === 'string' ? data.summary : '',
      actionUrl: typeof data.actionUrl === 'string' ? data.actionUrl : baseUrl,
      status: 'pending',
      digestDate: typeof data.digestDate === 'string' ? data.digestDate : todayIso,
    };
    if (itemType === 'card_submission_reminder') {
      reminders.push(item);
      continue;
    }
    const existing = pooled.get(recipientEmail);
    if (existing) {
      existing.items.push(item);
    } else {
      pooled.set(recipientEmail, {
        recipientName: item.recipientName,
        items: [item],
      });
    }
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      queuedCaptainAlerts,
      queuedSubmissionReminders,
      pendingOutboxItems: pendingSnap.size,
      digestsSent: 0,
      remindersSent: 0,
      error: 'Email delivery is not configured (missing RESEND_API_KEY).',
    });
    return;
  }

  const fromAddress =
    process.env.EMAIL_FROM?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
  let digestsSent = 0;
  let remindersSent = 0;
  let itemsMarkedSent = 0;
  let itemsMarkedFailed = 0;

  for (const [recipientEmail, group] of pooled.entries()) {
    const subject =
      group.items.length === 1
        ? group.items[0].subject
        : `Bells Bingo: ${group.items.length} group updates waiting`;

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
          to: [recipientEmail],
          subject,
          html: buildDigestHtml(group.recipientName, group.items),
          text: buildDigestText(group.recipientName, group.items),
        }),
        signal: controller.signal,
      });

      const nextStatus: 'sent' | 'failed' = response.ok ? 'sent' : 'failed';
      if (response.ok) digestsSent += 1;

      await Promise.all(
        group.items.map(async (item) => {
          try {
            await updateDoc(doc(db, 'emailOutbox', item.id), {
              status: nextStatus,
              sentAt: nextStatus === 'sent' ? serverTimestamp() : null,
            });
            if (nextStatus === 'sent') itemsMarkedSent += 1;
            else itemsMarkedFailed += 1;
          } catch (updateErr) {
            console.error(`[daily-emails] Failed updating outbox doc ${item.id}:`, updateErr);
          }
        }),
      );
    } catch (sendErr) {
      console.error('[daily-emails] Digest send failed:', sendErr);
      itemsMarkedFailed += group.items.length;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  for (const item of reminders) {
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
          to: [item.recipientEmail],
          subject: item.subject,
          html: buildReminderHtml(item),
          text: buildReminderText(item),
        }),
        signal: controller.signal,
      });
      const nextStatus: 'sent' | 'failed' = response.ok ? 'sent' : 'failed';
      if (response.ok) remindersSent += 1;
      try {
        await updateDoc(doc(db, 'emailOutbox', item.id), {
          status: nextStatus,
          sentAt: nextStatus === 'sent' ? serverTimestamp() : null,
        });
        if (nextStatus === 'sent') itemsMarkedSent += 1;
        else itemsMarkedFailed += 1;
      } catch (updateErr) {
        console.error(`[daily-emails] Failed updating reminder doc ${item.id}:`, updateErr);
      }
    } catch (sendErr) {
      console.error('[daily-emails] Reminder send failed:', sendErr);
      itemsMarkedFailed += 1;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  const allFailed =
    (pooled.size > 0 || reminders.length > 0) && digestsSent === 0 && remindersSent === 0;
  res.status(allFailed ? 502 : 200).json({
    queuedCaptainAlerts,
    queuedSubmissionReminders,
    pendingOutboxItems: pendingSnap.size,
    digestsSent,
    remindersSent,
    itemsMarkedSent,
    itemsMarkedFailed,
    ...(allFailed ? { error: 'Failed to send queued emails via Resend.' } : {}),
  });
}
