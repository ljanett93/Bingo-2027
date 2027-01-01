import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  LIMITS,
  SQUARE_IDS,
  type FactCheckFlag,
  type LiveSquareWarning,
} from '../types/bingo';
import { db } from './firebase';

export interface FactCheckApiItem {
  text: string;
  possiblyAlreadyHappened: boolean;
  alreadyHappened?: boolean;
  reason: string | null;
  similarToTeammate?: boolean;
  duplicateReason?: string | null;
}

interface CachedPastCheck {
  possiblyAlreadyHappened: boolean;
  reason: string | null;
  checkedDate: string;
}

const LOCAL_CACHE_KEY = 'bingo_factcheck_cache_v1';
const LOCAL_STALE_IDEAS_KEY = 'bingo_stale_ideas_v1';
const CLIENT_TIMEOUT_MS = 18_000;
const MAX_LOCAL_CACHE_ENTRIES = 250;

function todayUtcIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function normalizeIdeaKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function fallbackHexHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const p3 = ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0');
  const p4 = ((h1 + h2) >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}${p3}${p4}`;
}

export async function hashNormalizedText(text: string): Promise<string> {
  const normalized = normalizeIdeaKey(text);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    try {
      const encoded = new TextEncoder().encode(normalized);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      const bytes = Array.from(new Uint8Array(digest));
      return bytes
        .slice(0, 16)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below
    }
  }
  return fallbackHexHash(normalized);
}

function readLocalCache(): Record<string, CachedPastCheck> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, CachedPastCheck>;
  } catch {
    return {};
  }
}

function writeLocalCache(cache: Record<string, CachedPastCheck>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(cache);
    const trimmed =
      entries.length > MAX_LOCAL_CACHE_ENTRIES
        ? Object.fromEntries(entries.slice(entries.length - MAX_LOCAL_CACHE_ENTRIES))
        : cache;
    window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

function getLocalCachedEntry(textHash: string): CachedPastCheck | null {
  const cache = readLocalCache();
  const entry = cache[textHash];
  if (!entry || entry.checkedDate !== todayUtcIso()) return null;
  return entry;
}

function setLocalCachedEntry(textHash: string, entry: CachedPastCheck): void {
  const cache = readLocalCache();
  cache[textHash] = entry;
  writeLocalCache(cache);
}

async function getRemoteCachedEntry(textHash: string): Promise<CachedPastCheck | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(doc(db, 'factCheckCache', textHash));
    if (!snap.exists()) return null;
    const data = snap.data();
    const checkedDate = typeof data.checkedDate === 'string' ? data.checkedDate : '';
    if (checkedDate !== todayUtcIso()) return null;
    const possiblyAlreadyHappened = data.possiblyAlreadyHappened === true;
    const reason =
      possiblyAlreadyHappened && typeof data.reason === 'string'
        ? data.reason.trim().slice(0, LIMITS.FACT_CHECK_REASON_MAX)
        : null;
    const result: CachedPastCheck = {
      possiblyAlreadyHappened: possiblyAlreadyHappened && Boolean(reason),
      reason: possiblyAlreadyHappened && reason ? reason : null,
      checkedDate,
    };
    setLocalCachedEntry(textHash, result);
    return result;
  } catch {
    return null;
  }
}

async function saveRemoteCachedEntry(textHash: string, entry: CachedPastCheck): Promise<void> {
  if (!db) return;
  try {
    await setDoc(doc(db, 'factCheckCache', textHash), {
      textHash,
      possiblyAlreadyHappened: entry.possiblyAlreadyHappened,
      reason: entry.possiblyAlreadyHappened && entry.reason ? entry.reason.slice(0, LIMITS.FACT_CHECK_REASON_MAX) : null,
      checkedDate: entry.checkedDate,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical cache write failure
  }
}

export function readLocalStaleIdeaKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(LOCAL_STALE_IDEAS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Set();
    const record = parsed as { date?: string; stale?: string[]; verified?: string[] };
    if (record.date !== todayUtcIso() || !Array.isArray(record.stale)) return new Set();
    return new Set(record.stale.filter((s): s is string => typeof s === 'string'));
  } catch {
    return new Set();
  }
}

function readLocalStaleIdeaState(): { stale: Set<string>; verified: Set<string> } {
  if (typeof window === 'undefined') return { stale: new Set(), verified: new Set() };
  try {
    const raw = window.localStorage.getItem(LOCAL_STALE_IDEAS_KEY);
    if (!raw) return { stale: new Set(), verified: new Set() };
    const parsed = JSON.parse(raw) as { date?: string; stale?: unknown; verified?: unknown };
    if (parsed.date !== todayUtcIso()) return { stale: new Set(), verified: new Set() };
    const stale = new Set(
      Array.isArray(parsed.stale)
        ? parsed.stale.filter((s): s is string => typeof s === 'string')
        : [],
    );
    const verified = new Set(
      Array.isArray(parsed.verified)
        ? parsed.verified.filter((s): s is string => typeof s === 'string')
        : [],
    );
    return { stale, verified };
  } catch {
    return { stale: new Set(), verified: new Set() };
  }
}

function writeLocalStaleIdeaState(stale: Set<string>, verified: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LOCAL_STALE_IDEAS_KEY,
      JSON.stringify({
        date: todayUtcIso(),
        stale: Array.from(stale).slice(0, 200),
        verified: Array.from(verified).slice(0, 250),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadStaleIdeasFromFirestore(): Promise<{
  stale: Set<string>;
  verified: Set<string>;
}> {
  const local = readLocalStaleIdeaState();
  if (!db) return local;
  try {
    const today = todayUtcIso();
    const q = query(
      collection(db, 'staleIdeas'),
      where('alreadyHappened', 'in', [true, false]),
      limit(100),
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data();
      if (data.checkedDate !== today || typeof data.ideaText !== 'string') continue;
      const key = normalizeIdeaKey(data.ideaText);
      if (!key) continue;
      local.verified.add(key);
      if (data.alreadyHappened === true) {
        local.stale.add(key);
      } else {
        local.stale.delete(key);
      }
    }
    writeLocalStaleIdeaState(local.stale, local.verified);
  } catch {
    // Fail open using local cache
  }
  return local;
}

async function saveStaleIdeaResult(
  ideaText: string,
  alreadyHappened: boolean,
  reason: string | null,
): Promise<void> {
  if (!db) return;
  const cleanText = ideaText.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
  if (!cleanText) return;
  try {
    const hash = await hashNormalizedText(cleanText);
    await setDoc(doc(db, 'staleIdeas', hash), {
      ideaText: cleanText,
      alreadyHappened,
      reason: alreadyHappened && reason ? reason.trim().slice(0, LIMITS.FACT_CHECK_REASON_MAX) : null,
      checkedDate: todayUtcIso(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical cache write failure
  }
}

async function callFactCheckApi(payload: {
  predictions: string[];
  roomCode?: string;
  peerPredictions?: string[];
  skipSearch?: boolean;
}): Promise<FactCheckApiItem[] | null> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const response = await fetch('/api/fact-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return Array.isArray(data) ? (data as FactCheckApiItem[]) : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Checks a single prediction on Done / idle edit for both past-event flags
 * (cached by normalized hash in localStorage + Firestore factCheckCache)
 * and anonymous similarity against teammates in the same room.
 */
export async function checkSinglePredictionLive(input: {
  text: string;
  roomCode: string;
  peerPredictions: string[];
}): Promise<LiveSquareWarning> {
  const cleanText = input.text.trim().slice(0, LIMITS.GUESS_TEXT_MAX);
  if (cleanText.length < 10) {
    return { possiblyAlreadyHappened: false, reason: null, similarToTeammate: false };
  }

  const textHash = await hashNormalizedText(cleanText);
  let cached = getLocalCachedEntry(textHash);
  if (!cached) {
    cached = await getRemoteCachedEntry(textHash);
  }

  const hasFreshPastCache = Boolean(cached);
  const apiResults = await callFactCheckApi({
    predictions: [cleanText],
    roomCode: input.roomCode,
    peerPredictions: input.peerPredictions.slice(0, 150),
    skipSearch: hasFreshPastCache,
  });

  const item = apiResults?.[0];

  if (!hasFreshPastCache && item) {
    const isPast = item.possiblyAlreadyHappened === true && Boolean(item.reason);
    const reason =
      isPast && typeof item.reason === 'string'
        ? item.reason.trim().slice(0, LIMITS.FACT_CHECK_REASON_MAX)
        : null;
    const entry: CachedPastCheck = {
      possiblyAlreadyHappened: isPast && Boolean(reason),
      reason,
      checkedDate: todayUtcIso(),
    };
    setLocalCachedEntry(textHash, entry);
    void saveRemoteCachedEntry(textHash, entry);
    cached = entry;
  }

  const possiblyAlreadyHappened = cached?.possiblyAlreadyHappened ?? false;
  const reason = possiblyAlreadyHappened ? (cached?.reason ?? null) : null;
  const similarToTeammate = item?.similarToTeammate === true;

  return {
    possiblyAlreadyHappened,
    reason,
    similarToTeammate,
  };
}

/**
 * Verifies a batch of built-in 2027 Ideas drawer entries, using local + Firestore
 * staleIdeas cache first and only querying /api/fact-check for unchecked items.
 */
export async function verifyIdeasBatch(ideas: string[]): Promise<Set<string>> {
  const cleanIdeas = ideas
    .map((idea) => idea.trim().slice(0, LIMITS.GUESS_TEXT_MAX))
    .filter((idea) => idea.length > 0)
    .slice(0, 10);
  if (cleanIdeas.length === 0) return new Set();

  const { stale, verified } = readLocalStaleIdeaState();
  const unchecked: string[] = [];

  for (const idea of cleanIdeas) {
    const key = normalizeIdeaKey(idea);
    if (!verified.has(key)) {
      unchecked.push(idea);
    }
  }

  if (unchecked.length > 0) {
    const apiResults = await callFactCheckApi({ predictions: unchecked });
    if (apiResults) {
      unchecked.forEach((idea, idx) => {
        const key = normalizeIdeaKey(idea);
        const item = apiResults[idx];
        const isStale = item?.possiblyAlreadyHappened === true || item?.alreadyHappened === true;
        const reason =
          isStale && typeof item?.reason === 'string'
            ? item.reason.trim().slice(0, LIMITS.FACT_CHECK_REASON_MAX)
            : null;
        verified.add(key);
        if (isStale && reason) {
          stale.add(key);
          void saveStaleIdeaResult(idea, true, reason);
        } else {
          stale.delete(key);
          void saveStaleIdeaResult(idea, false, null);
        }
      });
      writeLocalStaleIdeaState(stale, verified);
    }
  }

  return stale;
}

/**
 * Checks all board predictions against POST /api/fact-check on board submit
 * and fails open on any error or timeout.
 */
export async function checkPredictionsForPastEvents(
  predictions: string[],
): Promise<FactCheckFlag[]> {
  const cleanList = predictions.map((p) => p.trim().slice(0, LIMITS.GUESS_TEXT_MAX));
  const data = await callFactCheckApi({ predictions: cleanList });
  if (!data) {
    return [];
  }

  const today = todayUtcIso();
  const flags: FactCheckFlag[] = [];
  for (let i = 0; i < Math.min(cleanList.length, LIMITS.SQUARE_COUNT_MAX); i += 1) {
    const squareId = SQUARE_IDS[i];
    const text = cleanList[i];
    const item = data[i];
    if (!text) continue;

    const isPast =
      item?.possiblyAlreadyHappened === true && typeof item.reason === 'string';
    const reason = isPast && item.reason
      ? item.reason.trim().slice(0, LIMITS.FACT_CHECK_REASON_MAX)
      : null;

    void hashNormalizedText(text).then((hash) => {
      const entry: CachedPastCheck = {
        possiblyAlreadyHappened: Boolean(isPast && reason),
        reason,
        checkedDate: today,
      };
      setLocalCachedEntry(hash, entry);
      void saveRemoteCachedEntry(hash, entry);
    });

    if (!isPast || !reason) continue;
    flags.push({ squareId, text, reason });
  }

  return flags;
}

const OBVIOUS_PLACEHOLDERS = new Set([
  'test',
  'testing',
  'asdf',
  'asdfg',
  'asdfgh',
  'qwerty',
  'lorem ipsum',
  'lorem',
  'tbd',
  'tba',
  'na',
  'n a',
  'none',
  'idk',
  'dunno',
  'maybe',
  'yes',
  'no',
  'stuff',
  'something',
  'something happens',
  'anything',
  'nothing',
  'blah',
  'blah blah',
  'random',
  'placeholder',
  'bingo',
  'abc',
  'xyz',
  'foo',
  'bar',
  'hello',
  'hi',
  'hey',
]);

function normalizeSanityKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface AutomatedSubmissionCheckResult {
  passed: boolean;
  hardErrors: FactCheckFlag[];
  flags: FactCheckFlag[];
}

/**
 * Fast, deterministic rules check run before AI verification:
 * catches blank squares, duplicate squares on the same card, obvious spam/gibberish,
 * URLs, and too-short/non-verifiable placeholders.
 */
export function findAutomatedBoardSanityIssues(predictions: string[]): FactCheckFlag[] {
  const issues: FactCheckFlag[] = [];
  const seen = new Map<string, number>();

  for (let i = 0; i < Math.min(predictions.length, LIMITS.SQUARE_COUNT_MAX); i += 1) {
    const squareId = SQUARE_IDS[i];
    const raw = (predictions[i] ?? '').trim();
    if (!raw) {
      issues.push({
        squareId,
        text: '(Blank square)',
        reason: `Square ${String(i + 1).padStart(2, '0')} is blank — add a prediction first.`,
      });
      continue;
    }

    const norm = normalizeSanityKey(raw);
    if (norm.length < 3 || !/[a-z]/.test(norm)) {
      issues.push({
        squareId,
        text: raw,
        reason: 'Unclear wording — make it specific and checkable.',
      });
      continue;
    }
    if (/https?:\/\/|www\./i.test(raw)) {
      issues.push({
        squareId,
        text: raw,
        reason: 'Contains a link — rewrite as a plain prediction.',
      });
      continue;
    }
    if (/(.)\1{4,}/i.test(raw.replace(/\s+/g, ''))) {
      issues.push({
        squareId,
        text: raw,
        reason: 'Unclear wording — looks like repeated characters.',
      });
      continue;
    }
    if (OBVIOUS_PLACEHOLDERS.has(norm)) {
      issues.push({
        squareId,
        text: raw,
        reason: 'Uncheckable placeholder — add a specific event.',
      });
      continue;
    }

    const prevIdx = seen.get(norm);
    if (prevIdx !== undefined) {
      issues.push({
        squareId,
        text: raw,
        reason: `Duplicate of Square ${String(prevIdx + 1).padStart(2, '0')}.`,
      });
    } else {
      seen.set(norm, i);
    }
  }

  return issues;
}

/**
 * Full automated submission check: only blank squares are hard blockers.
 * Deterministic rules (duplicate, unclear, placeholder, URL) and AI past-event
 * flags are returned as soft flags so players can Edit, Submit Anyway, or Ask Admin.
 * Fails open on AI network errors so players are never blocked behind a wait.
 */
export async function runAutomatedSubmissionCheck(
  predictions: string[],
): Promise<AutomatedSubmissionCheckResult> {
  const sanityIssues = findAutomatedBoardSanityIssues(predictions);
  const blankErrors = sanityIssues.filter((issue) => issue.text === '(Blank square)');
  const ruleFlags = sanityIssues.filter((issue) => issue.text !== '(Blank square)');
  if (blankErrors.length > 0) {
    return { passed: false, hardErrors: blankErrors, flags: ruleFlags };
  }
  const aiFlags = await checkPredictionsForPastEvents(predictions);
  const mergedBySquare = new Map<string, FactCheckFlag>();
  for (const flag of ruleFlags) {
    mergedBySquare.set(flag.squareId, flag);
  }
  for (const flag of aiFlags) {
    if (!mergedBySquare.has(flag.squareId)) {
      mergedBySquare.set(flag.squareId, flag);
    }
  }
  const flags = SQUARE_IDS.map((id) => mergedBySquare.get(id)).filter(
    (item): item is FactCheckFlag => Boolean(item),
  );
  return {
    passed: flags.length === 0,
    hardErrors: [],
    flags,
  };
}

