import type { Timestamp } from 'firebase/firestore';

export type PlayerStatus = 'pending' | 'approved' | 'rejected';
export type PlayerRole = 'coordinator' | 'member';

export interface UserProfile {
  userId: string | null;
  name: string;
  email: string;
  photoUrl: string | null;
  updatedAt: number | null;
}

export interface ProfileDraft {
  name: string;
  email: string;
  photoUrl: string | null;
}

export interface Guess {
  id: string;
  text: string;
  crossedOff: boolean;
  crossedDate: string | null;
}

export interface Room {
  code: string;
  name: string;
  createdAt: Timestamp | null;
  adminPin: string;
  locked: boolean;
  creatorUserId: string | null;
}

export interface Player {
  id: string;
  name: string;
  email: string;
  status: PlayerStatus;
  role: PlayerRole;
  createdAt: Timestamp | null;
  guesses: Guess[];
  photoUrl: string | null;
  isCoordinator: boolean;
  userId: string | null;
  boardLocked: boolean;
}

export type ActiveTab = 'board' | 'wall';

export interface AppRoute {
  roomCode: string | null;
  playerId: string | null;
}

export interface RecentGroup {
  roomCode: string;
  roomName: string;
  playerId: string | null;
  playerName: string | null;
  isCoordinator: boolean;
  lastVisitedAt: number;
}

// Validation limits synced verbatim with firebase-blueprint.json and firestore.rules
export const LIMITS = {
  USER_ID_MIN: 1,
  USER_ID_MAX: 128,
  USER_ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
  ROOM_CODE_MIN: 4,
  ROOM_CODE_MAX: 12,
  ROOM_CODE_PATTERN: /^[A-Z0-9]{4,12}$/,
  PLAYER_ID_MIN: 8,
  PLAYER_ID_MAX: 64,
  PLAYER_ID_PATTERN: /^[a-zA-Z0-9_-]{8,64}$/,
  ROOM_NAME_MAX: 80,
  ADMIN_PIN_LENGTH: 4,
  ADMIN_PIN_PATTERN: /^[0-9]{4}$/,
  PLAYER_NAME_MAX: 80,
  PLAYER_EMAIL_MIN: 3,
  PLAYER_EMAIL_MAX: 160,
  GUESS_COUNT: 6,
  GUESS_TEXT_MAX: 140,
  ISO_DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  PHOTO_URL_MAX_LENGTH: 60000,
  PHOTO_URL_PATTERN: /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/,
  MAX_PLAYERS_QUERY: 100,
} as const;

export const SQUARE_IDS = ['sq-1', 'sq-2', 'sq-3', 'sq-4', 'sq-5', 'sq-6'] as const;

export const REQUIRED_ENV_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;
