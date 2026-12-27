import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Unsubscribe as AuthUnsubscribe,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { LIMITS, type ProfileDraft, type UserProfile } from '../types/bingo';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { isSafePhotoUrl, normalizeNotificationPreferences } from './utils';

const BOOTSTRAPPED_ADMIN_EMAIL = 'ljanett93@gmail.com';

export function isBootstrappedAdmin(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
}

export function subscribeAuthState(onChange: (user: User | null) => void): AuthUnsubscribe {
  if (!auth) {
    onChange(null);
    return () => {};
  }
  return onAuthStateChanged(auth, onChange);
}

export async function signInWithGoogle(): Promise<User | null> {
  if (!auth) {
    throw new Error('Firebase authentication is not configured.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Sign-in popup was blocked by your browser. Allow popups and try again.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error('This domain is not authorized for Google Sign-In in Firebase yet.');
    }
    throw new Error('Could not sign in with Google right now. Please try again.');
  }
}

export async function signOutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

function mapUserProfile(userId: string, data: DocumentData): UserProfile {
  const updatedTs = data.updatedAt as Timestamp | undefined;
  return {
    userId,
    name: typeof data.name === 'string' ? data.name : '',
    email: typeof data.email === 'string' ? data.email : '',
    photoUrl: isSafePhotoUrl(data.photoUrl) ? data.photoUrl : null,
    notifications: normalizeNotificationPreferences(data.notifications),
    updatedAt: updatedTs && typeof updatedTs.toMillis === 'function' ? updatedTs.toMillis() : null,
  };
}

export function subscribeUserProfile(
  userId: string,
  onData: (profile: UserProfile | null) => void,
  onError: (error: unknown) => void,
): Unsubscribe {
  if (!db) {
    onData(null);
    return () => {};
  }
  const path = `user_profiles/${userId}`;
  return onSnapshot(
    doc(db, 'user_profiles', userId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapUserProfile(snap.id, snap.data()));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    },
  );
}

export async function saveRemoteUserProfile(
  userId: string,
  input: ProfileDraft,
  existsHint?: boolean,
): Promise<UserProfile> {
  if (!db) {
    throw new Error('Firebase is not configured.');
  }
  const cleanName = input.name.trim().slice(0, LIMITS.PLAYER_NAME_MAX);
  const cleanEmail = input.email.trim().toLowerCase().slice(0, LIMITS.PLAYER_EMAIL_MAX);
  const cleanPhotoUrl = isSafePhotoUrl(input.photoUrl) ? input.photoUrl : null;

  if (!cleanName) {
    throw new Error('Please enter your name.');
  }

  const path = `user_profiles/${userId}`;
  const ref = doc(db, 'user_profiles', userId);
  let exists = existsHint;

  if (exists === undefined) {
    try {
      const snap = await getDoc(ref);
      exists = snap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  const cleanNotifications =
    input.notifications !== undefined
      ? normalizeNotificationPreferences(input.notifications)
      : undefined;

  if (exists) {
    try {
      const updatePayload: Record<string, unknown> = {
        name: cleanName,
        email: cleanEmail,
        photoUrl: cleanPhotoUrl,
        updatedAt: serverTimestamp(),
      };
      if (cleanNotifications) {
        updatePayload.notifications = cleanNotifications;
      }
      await updateDoc(ref, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    try {
      const createPayload: Record<string, unknown> = {
        userId,
        name: cleanName,
        email: cleanEmail,
        photoUrl: cleanPhotoUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanNotifications) {
        createPayload.notifications = cleanNotifications;
      }
      await setDoc(ref, createPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  return {
    userId,
    name: cleanName,
    email: cleanEmail,
    photoUrl: cleanPhotoUrl,
    ...(cleanNotifications ? { notifications: cleanNotifications } : {}),
    updatedAt: Date.now(),
  };
}
