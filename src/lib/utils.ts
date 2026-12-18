import confetti from 'canvas-confetti';
import {
  LIMITS,
  SQUARE_IDS,
  type AppRoute,
  type Guess,
  type Player,
  type RecentGroup,
  type UserProfile,
} from '../types/bingo';

const FESTIVE_WORDS = [
  'XMAS',
  'PINE',
  'SNOW',
  'STAR',
  'GOLD',
  'GLOW',
  'FIZZ',
  'WISH',
  'BELL',
  'NOEL',
  'MINT',
  'YULE',
  'GIFT',
  'HOPE',
  'JOYX',
  'EVER',
  'MIST',
  'FIRE',
  'COCO',
  'SLEI',
];

const CLEAN_FESTIVE_WORDS = FESTIVE_WORDS.filter((w) => w !== 'JOYX' && w !== 'SLEI').concat([
  'WREN',
  'DOVE',
  'PLUM',
  'SAGE',
  'COZY',
  'HALO',
]);

export function generateRoomCode(): string {
  const word = CLEAN_FESTIVE_WORDS[Math.floor(Math.random() * CLEAN_FESTIVE_WORDS.length)];
  const digits = String(Math.floor(10 + Math.random() * 90));
  return `${word}${digits}`;
}

export function generatePlayerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let result = '';
  for (let i = 0; i < 24; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

export function createEmptyGuesses(): Guess[] {
  return SQUARE_IDS.map((id) => ({
    id,
    text: '',
    crossedOff: false,
    crossedDate: null,
  }));
}

export function normalizeRoomCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('room=')) {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed.replace(/^\/+/, '')}`);
      const param = parsed.searchParams.get('room');
      if (param) {
        return param.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      }
    } catch {
      const match = trimmed.match(/room=([a-zA-Z0-9]+)/i);
      if (match?.[1]) return match[1].toUpperCase();
    }
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function readRouteFromLocation(): AppRoute {
  if (typeof window === 'undefined') {
    return { roomCode: null, playerId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawRoom = params.get('room');
  const rawPlayer = params.get('player');
  const roomCode = rawRoom ? rawRoom.trim().toUpperCase() : null;
  const playerId = rawPlayer ? rawPlayer.trim() : null;
  return {
    roomCode: roomCode && LIMITS.ROOM_CODE_PATTERN.test(roomCode) ? roomCode : null,
    playerId: playerId && LIMITS.PLAYER_ID_PATTERN.test(playerId) ? playerId : null,
  };
}

function getBaseUrl(): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}`;
}

export function buildInviteUrl(roomCode: string): string {
  const params = new URLSearchParams({ room: roomCode });
  return `${getBaseUrl()}?${params.toString()}`;
}

export function buildPlayerUrl(roomCode: string, playerId: string): string {
  const params = new URLSearchParams({ room: roomCode, player: playerId });
  return `${getBaseUrl()}?${params.toString()}`;
}

export function buildRelativeUrl(roomCode: string | null, playerId?: string | null): string {
  const base = window.location.pathname || '/';
  if (!roomCode) return base;
  const params = new URLSearchParams({ room: roomCode });
  if (playerId) params.set('player', playerId);
  return `${base}?${params.toString()}`;
}

export function buildMailtoUrl(params: {
  email: string;
  groupName: string;
  roomCode: string;
  personalUrl: string;
  guesses: Guess[];
}): string {
  const subject = `My 2027 Bingo Card – ${params.groupName}`;
  const predictionLines = SQUARE_IDS.map((_, index) => {
    const guess = params.guesses[index];
    const text = guess?.text.trim() ? guess.text.trim() : '[blank]';
    const suffix = guess?.crossedOff
      ? guess.crossedDate
        ? ` (Bingo, ${formatCrossedDate(guess.crossedDate)})`
        : ' (Bingo)'
      : '';
    return `${index + 1}. ${text}${suffix}`;
  });

  const body = [
    `Group: ${params.groupName}`,
    `Room Code: ${params.roomCode}`,
    '',
    'Personal return link (open anytime to view or update your card):',
    params.personalUrl,
    '',
    'My 2027 predictions:',
    ...predictionLines,
  ].join('\r\n');

  return `mailto:${encodeURIComponent(params.email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildA3PdfFilename(groupName: string, roomCode: string): string {
  const safe = groupName
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `2027-Bingo-${safe || roomCode}-A3.pdf`;
}

export function buildA3ExportMailtoUrl(params: {
  email: string;
  groupName: string;
  roomCode: string;
  playerCount: number;
  pageCount: number;
  filename: string;
  groupUrl: string;
}): string {
  const subject = `2027 Bingo A3 Printable Sheet – ${params.groupName}`;
  const playerLabel = params.playerCount === 1 ? '1 approved player' : `${params.playerCount} approved players`;
  const sheetLabel = params.pageCount === 1 ? '1 A3 landscape sheet' : `${params.pageCount} A3 landscape sheets`;
  const body = [
    `Hi! Here is our finished 2027 Bingo printable board.`,
    '',
    `Group: ${params.groupName}`,
    `Room Code: ${params.roomCode}`,
    `Players: ${playerLabel} (${sheetLabel})`,
    '',
    `Reminder: Please attach the downloaded PDF (${params.filename}) to this email before sending or printing.`,
    '',
    'Open the live group board anytime:',
    params.groupUrl,
  ].join('\r\n');

  return `mailto:${encodeURIComponent(params.email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to textarea copy for restricted iframe contexts.
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.className = 'fixed -top-full left-0 opacity-0 pointer-events-none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatCrossedDate(isoDate: string | null): string {
  if (!isoDate || !LIMITS.ISO_DATE_PATTERN.test(isoDate)) return '';
  const [yearStr, monthStr, dayStr] = isoDate.split('-');
  const date = new Date(Number(yearStr), Number(monthStr) - 1, Number(dayStr));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function countCrossedOff(guesses: Guess[]): number {
  return guesses.reduce((sum, g) => sum + (g.crossedOff ? 1 : 0), 0);
}

export function countWritten(guesses: Guess[]): number {
  return guesses.reduce((sum, g) => sum + (g.text.trim().length > 0 ? 1 : 0), 0);
}

export function sortPlayersForLeaderboard(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const scoreDiff = countCrossedOff(b.guesses) - countCrossedOff(a.guesses);
    if (scoreDiff !== 0) return scoreDiff;
    const writtenDiff = countWritten(b.guesses) - countWritten(a.guesses);
    if (writtenDiff !== 0) return writtenDiff;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export function sortPlayersByNewest(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const aMs = a.createdAt ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
    const bMs = b.createdAt ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
    if (aMs !== bMs) return aMs - bMs;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

const CONFETTI_COLORS = ['#F5D88E', '#E4BD62', '#FFF8E7', '#C99F45', '#F2A3B0', '#8CD4BE'];

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function fireSquareConfetti(originEl?: HTMLElement | null): void {
  if (prefersReducedMotion()) return;
  let origin = { x: 0.5, y: 0.55 };
  if (originEl) {
    const rect = originEl.getBoundingClientRect();
    origin = {
      x: Math.min(0.92, Math.max(0.08, (rect.left + rect.width / 2) / window.innerWidth)),
      y: Math.min(0.88, Math.max(0.12, (rect.top + rect.height / 2) / window.innerHeight)),
    };
  }
  // Radial Hogmanay firework pop
  void confetti({
    particleCount: 30,
    spread: 360,
    startVelocity: 22,
    decay: 0.9,
    gravity: 0.55,
    scalar: 0.72,
    ticks: 130,
    shapes: ['star', 'circle'],
    colors: ['#F5D88E', '#FFF8E7', '#E4BD62'],
    origin,
    disableForReducedMotion: true,
  });
  // Crisp upward confetti spray
  void confetti({
    particleCount: 32,
    spread: 68,
    startVelocity: 28,
    gravity: 0.92,
    scalar: 0.85,
    ticks: 165,
    colors: CONFETTI_COLORS,
    origin,
    disableForReducedMotion: true,
  });
}

export function fireFullCardConfetti(): void {
  if (prefersReducedMotion()) return;
  const burst = (angle: number, x: number) =>
    confetti({
      particleCount: 44,
      angle,
      spread: 58,
      startVelocity: 40,
      colors: CONFETTI_COLORS,
      origin: { x, y: 0.74 },
      disableForReducedMotion: true,
    });
  const skyFirework = (x: number, y: number) =>
    confetti({
      particleCount: 40,
      spread: 360,
      startVelocity: 28,
      decay: 0.91,
      gravity: 0.5,
      scalar: 0.82,
      ticks: 150,
      shapes: ['star', 'circle'],
      colors: ['#F5D88E', '#FFF8E7', '#E4BD62', '#F2A3B0'],
      origin: { x, y },
      disableForReducedMotion: true,
    });
  void burst(60, 0.08);
  void burst(120, 0.92);
  window.setTimeout(() => {
    void skyFirework(0.28, 0.32);
    void skyFirework(0.72, 0.28);
  }, 190);
  window.setTimeout(() => {
    void skyFirework(0.5, 0.24);
  }, 420);
}

export function playStampChime(isFullCard: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = isFullCard ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.28);
    });
    window.setTimeout(() => {
      void ctx.close();
    }, 650);
  } catch {
    // Audio playback is optional and may be blocked before user gesture.
  }
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (trimmed.length < LIMITS.PLAYER_EMAIL_MIN || trimmed.length > LIMITS.PLAYER_EMAIL_MAX) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isSafePhotoUrl(url: string | null | undefined): url is string {
  if (typeof url !== 'string') return false;
  return (
    url.length >= 28 &&
    url.length <= LIMITS.PHOTO_URL_MAX_LENGTH &&
    LIMITS.PHOTO_URL_PATTERN.test(url)
  );
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function validateProfileImageFile(file: File): string | null {
  if (!file.type.startsWith('image/')) {
    return 'Please choose an image file (JPG, PNG, or WebP).';
  }
  if (file.size > 25 * 1024 * 1024) {
    return 'That image is too large. Please pick a photo under 25 MB.';
  }
  return null;
}

export function exportCroppedProfileCanvas(
  img: HTMLImageElement,
  crop: { sx: number; sy: number; sw: number; sh: number },
  size = 256,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Your browser could not process that image.');
  }

  // Fill behind transparent PNGs with deep midnight navy
  ctx.fillStyle = '#121c31';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, size, size);

  const targetMax = LIMITS.PHOTO_URL_MAX_LENGTH - 4000;
  // Prefer JPEG for broadest compatibility; fall back to WebP if available and smaller
  for (const quality of [0.84, 0.74, 0.64, 0.52, 0.42]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (isSafePhotoUrl(dataUrl) && dataUrl.length <= targetMax) {
      return dataUrl;
    }
  }
  for (const quality of [0.8, 0.68, 0.55, 0.42]) {
    const dataUrl = canvas.toDataURL('image/webp', quality);
    if (isSafePhotoUrl(dataUrl) && dataUrl.length <= targetMax) {
      return dataUrl;
    }
  }

  throw new Error('Could not compress that photo small enough. Try a simpler image.');
}

export async function processProfileImage(file: File): Promise<string> {
  const validationError = validateProfileImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image. Try another photo.'));
      el.src = objectUrl;
    });

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    if (!srcWidth || !srcHeight) {
      throw new Error('Could not read that image. Try another photo.');
    }

    const cropSize = Math.min(srcWidth, srcHeight);
    return exportCroppedProfileCanvas(
      img,
      {
        sx: (srcWidth - cropSize) / 2,
        sy: (srcHeight - cropSize) / 2,
        sw: cropSize,
        sh: cropSize,
      },
      256,
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const RECENT_GROUPS_KEY = 'bingo2027:recentGroups';
const MAX_RECENT_GROUPS = 6;

function coordStorageKey(roomCode: string): string {
  return `bingo2027:coord:${roomCode}`;
}

export function readCoordinatorUnlocked(roomCode: string | null): boolean {
  if (!roomCode || typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(coordStorageKey(roomCode)) === '1') {
      return true;
    }
    return window.sessionStorage.getItem(coordStorageKey(roomCode)) === '1';
  } catch {
    return false;
  }
}

export function writeCoordinatorUnlocked(roomCode: string, unlocked: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (unlocked) {
      window.localStorage.setItem(coordStorageKey(roomCode), '1');
    } else {
      window.localStorage.removeItem(coordStorageKey(roomCode));
      window.sessionStorage.removeItem(coordStorageKey(roomCode));
    }
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function loadRecentGroups(): RecentGroup[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_GROUPS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: RecentGroup[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<RecentGroup>;
      const roomCode = typeof rec.roomCode === 'string' ? rec.roomCode.trim().toUpperCase() : '';
      const roomName = typeof rec.roomName === 'string' ? rec.roomName.trim().slice(0, LIMITS.ROOM_NAME_MAX) : '';
      if (!LIMITS.ROOM_CODE_PATTERN.test(roomCode) || !roomName) continue;
      const rawPlayerId = typeof rec.playerId === 'string' ? rec.playerId.trim() : null;
      const playerId = rawPlayerId && LIMITS.PLAYER_ID_PATTERN.test(rawPlayerId) ? rawPlayerId : null;
      const playerName =
        playerId && typeof rec.playerName === 'string'
          ? rec.playerName.trim().slice(0, LIMITS.PLAYER_NAME_MAX) || null
          : null;
      const isCoordinator = Boolean(rec.isCoordinator);
      const lastVisitedAt =
        typeof rec.lastVisitedAt === 'number' && Number.isFinite(rec.lastVisitedAt)
          ? rec.lastVisitedAt
          : 0;
      valid.push({ roomCode, roomName, playerId, playerName, isCoordinator, lastVisitedAt });
    }
    return valid
      .sort((a, b) => b.lastVisitedAt - a.lastVisitedAt)
      .slice(0, MAX_RECENT_GROUPS);
  } catch {
    return [];
  }
}

export function findRecentGroup(roomCode: string): RecentGroup | null {
  return loadRecentGroups().find((g) => g.roomCode === roomCode) ?? null;
}

function persistRecentGroups(groups: RecentGroup[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      RECENT_GROUPS_KEY,
      JSON.stringify(groups.slice(0, MAX_RECENT_GROUPS)),
    );
  } catch {
    // Ignore storage quota or restricted-context failures.
  }
}

export function upsertRecentGroup(entry: {
  roomCode: string;
  roomName: string;
  playerId?: string | null;
  playerName?: string | null;
  isCoordinator?: boolean;
}): RecentGroup[] {
  const existing = loadRecentGroups();
  const prev = existing.find((g) => g.roomCode === entry.roomCode);
  const nextItem: RecentGroup = {
    roomCode: entry.roomCode,
    roomName: entry.roomName.trim().slice(0, LIMITS.ROOM_NAME_MAX),
    playerId: entry.playerId !== undefined ? entry.playerId : (prev?.playerId ?? null),
    playerName: entry.playerName !== undefined ? entry.playerName : (prev?.playerName ?? null),
    isCoordinator:
      entry.isCoordinator !== undefined
        ? entry.isCoordinator
        : (prev?.isCoordinator ?? false),
    lastVisitedAt: Date.now(),
  };
  const updated = [
    nextItem,
    ...existing.filter((g) => g.roomCode !== entry.roomCode),
  ].slice(0, MAX_RECENT_GROUPS);
  persistRecentGroups(updated);
  return updated;
}

export function clearRecentGroupPlayer(roomCode: string, playerId: string): RecentGroup[] {
  const existing = loadRecentGroups();
  const updated = existing.map((g) =>
    g.roomCode === roomCode && g.playerId === playerId
      ? { ...g, playerId: null, playerName: null }
      : g,
  );
  persistRecentGroups(updated);
  return updated;
}

export function removeRecentGroup(roomCode: string): RecentGroup[] {
  const updated = loadRecentGroups().filter((g) => g.roomCode !== roomCode);
  persistRecentGroups(updated);
  return updated;
}

export function updateRecentGroupPlayerName(
  playerName: string,
  playerIds: string[],
): RecentGroup[] {
  if (playerIds.length === 0) return loadRecentGroups();
  const idSet = new Set(playerIds);
  const cleanName = playerName.trim().slice(0, LIMITS.PLAYER_NAME_MAX);
  const updated = loadRecentGroups().map((g) =>
    g.playerId && idSet.has(g.playerId) ? { ...g, playerName: cleanName } : g,
  );
  persistRecentGroups(updated);
  return updated;
}

const USER_PROFILE_KEY = 'bingo2027:userProfile';

export const EMPTY_USER_PROFILE: UserProfile = {
  userId: null,
  name: '',
  email: '',
  photoUrl: null,
  updatedAt: null,
};

export function loadLocalUserProfile(): UserProfile {
  if (typeof window === 'undefined') return EMPTY_USER_PROFILE;
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_KEY);
    if (!raw) return EMPTY_USER_PROFILE;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return EMPTY_USER_PROFILE;
    const rec = parsed as Partial<UserProfile>;
    const rawUid = typeof rec.userId === 'string' ? rec.userId.trim() : null;
    const userId = rawUid && LIMITS.USER_ID_PATTERN.test(rawUid) ? rawUid : null;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX) : '';
    const email =
      typeof rec.email === 'string'
        ? rec.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX)
        : '';
    const photoUrl = isSafePhotoUrl(rec.photoUrl) ? rec.photoUrl : null;
    const updatedAt =
      typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
        ? rec.updatedAt
        : null;
    return { userId, name, email, photoUrl, updatedAt };
  } catch {
    return EMPTY_USER_PROFILE;
  }
}

export function saveLocalUserProfile(input: {
  userId?: string | null;
  name: string;
  email: string;
  photoUrl: string | null;
  updatedAt?: number | null;
}): UserProfile {
  const rawUid = typeof input.userId === 'string' ? input.userId.trim() : null;
  const profile: UserProfile = {
    userId: rawUid && LIMITS.USER_ID_PATTERN.test(rawUid) ? rawUid : null,
    name: input.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX),
    email: input.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX),
    photoUrl: isSafePhotoUrl(input.photoUrl) ? input.photoUrl : null,
    updatedAt: input.updatedAt !== undefined ? input.updatedAt : Date.now(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore storage quota or restricted-context failures.
    }
  }
  return profile;
}

export function clearLocalUserProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(USER_PROFILE_KEY);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function isCoordinatorPlayer(player: Pick<Player, 'isCoordinator' | 'role'>): boolean {
  return player.isCoordinator || player.role === 'coordinator';
}
