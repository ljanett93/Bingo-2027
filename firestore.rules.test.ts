/**
 * Firestore Security Rules test specification for 2027 Bingo ("Dirty Dozen").
 *
 * Run against a local Firestore emulator after installing `@firebase/rules-unit-testing`
 * and `vitest` (not bundled in production dependencies):
 *   npm install --save-dev vitest @firebase/rules-unit-testing
 *   firebase emulators:exec "npx vitest run firestore.rules.test.ts"
 */
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'bingo-2027-rules-test';

function makeGuesses(overrides: Record<number, Record<string, unknown>> = {}) {
  return Array.from({ length: 6 }, (_, i) => ({
    id: `sq-${i + 1}`,
    text: '',
    crossedOff: false,
    crossedDate: null,
    ...(overrides[i] ?? {}),
  }));
}

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe('2027 Bingo Firestore rules — Dirty Dozen', () => {
  const unauthDb = () => testEnv.unauthenticatedContext().firestore();

  async function seedRoom(code = 'PINE27', locked = false) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'rooms', code), {
        name: 'Winter Crew',
        adminPin: '2027',
        locked,
        createdAt: serverTimestamp(),
      });
    });
  }

  async function seedPlayer(
    roomCode = 'PINE27',
    playerId = 'player-1234-abcd',
    status: 'pending' | 'approved' | 'rejected' = 'pending',
    guesses = makeGuesses(),
  ) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'rooms', roomCode, 'players', playerId), {
        name: 'Alex',
        email: 'alex@example.com',
        status,
        createdAt: serverTimestamp(),
        guesses,
      });
    });
  }

  it('1. Denies listing all rooms', async () => {
    await seedRoom();
    await assertFails(getDocs(collection(unauthDb(), 'rooms')));
  });

  it('2. Denies oversized room code on create', async () => {
    const longCode = 'A'.repeat(32);
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', longCode), {
        name: 'Crew',
        adminPin: '1234',
        locked: false,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('3. Denies creating a room already locked', async () => {
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'PINE27'), {
        name: 'Crew',
        adminPin: '1234',
        locked: true,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('4. Denies non-numeric or wrong-length adminPin', async () => {
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'PINE27'), {
        name: 'Crew',
        adminPin: 'abcd',
        locked: false,
        createdAt: serverTimestamp(),
      }),
    );
  });

  it('5. Denies ghost field on room create', async () => {
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'PINE27'), {
        name: 'Crew',
        adminPin: '1234',
        locked: false,
        createdAt: serverTimestamp(),
        isOfficial: true,
      }),
    );
  });

  it('6. Denies mutating adminPin or name on room update', async () => {
    await seedRoom();
    await assertFails(updateDoc(doc(unauthDb(), 'rooms', 'PINE27'), { adminPin: '9999' }));
  });

  it('7. Denies creating a player in a nonexistent room', async () => {
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'NOPE99', 'players', 'player-1234-abcd'), {
        name: 'Alex',
        email: 'alex@example.com',
        status: 'pending',
        createdAt: serverTimestamp(),
        guesses: makeGuesses(),
      }),
    );
  });

  it('8. Denies self-approving a player on join', async () => {
    await seedRoom();
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'PINE27', 'players', 'player-1234-abcd'), {
        name: 'Alex',
        email: 'alex@example.com',
        status: 'approved',
        createdAt: serverTimestamp(),
        guesses: makeGuesses(),
      }),
    );
  });

  it('9. Denies client-spoofed createdAt timestamp', async () => {
    await seedRoom();
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'PINE27', 'players', 'player-1234-abcd'), {
        name: 'Alex',
        email: 'alex@example.com',
        status: 'pending',
        createdAt: new Date('2020-01-01T00:00:00Z'),
        guesses: makeGuesses(),
      }),
    );
  });

  it('10. Denies guesses list with wrong length or mismatched slot ID', async () => {
    await seedRoom();
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'PINE27', 'players', 'player-1234-abcd'), {
        name: 'Alex',
        email: 'alex@example.com',
        status: 'pending',
        createdAt: serverTimestamp(),
        guesses: [...makeGuesses(), { id: 'sq-7', text: '', crossedOff: false, crossedDate: null }],
      }),
    );
    await assertFails(
      setDoc(doc(unauthDb(), 'rooms', 'PINE27', 'players', 'player-5678-abcd'), {
        name: 'Alex',
        email: 'alex@example.com',
        status: 'pending',
        createdAt: serverTimestamp(),
        guesses: makeGuesses({ 5: { id: 'sq-9' } }),
      }),
    );
  });

  it('11. Denies editing prediction text while locked, allows manual cross-off', async () => {
    const initial = makeGuesses({ 0: { text: 'Learn to bake sourdough' } });
    await seedRoom('PINE27', true);
    await seedPlayer('PINE27', 'player-1234-abcd', 'approved', initial);

    await assertFails(
      updateDoc(doc(unauthDb(), 'rooms', 'PINE27', 'players', 'player-1234-abcd'), {
        guesses: makeGuesses({ 0: { text: 'Sneaky edit' } }),
      }),
    );

    await assertSucceeds(
      updateDoc(doc(unauthDb(), 'rooms', 'PINE27', 'players', 'player-1234-abcd'), {
        guesses: makeGuesses({
          0: { text: 'Learn to bake sourdough', crossedOff: true, crossedDate: '2027-02-14' },
        }),
      }),
    );
  });

  it('12. Denies changing guesses and status together in one update', async () => {
    await seedRoom();
    await seedPlayer('PINE27', 'player-1234-abcd', 'pending');
    await assertFails(
      updateDoc(doc(unauthDb(), 'rooms', 'PINE27', 'players', 'player-1234-abcd'), {
        guesses: makeGuesses({ 0: { text: 'Visit Tokyo' } }),
        status: 'approved',
      }),
    );
  });

  it('Allows valid create, scoped list, approve, and remove', async () => {
    await assertSucceeds(
      setDoc(doc(unauthDb(), 'rooms', 'STAR27'), {
        name: 'Holiday Table',
        adminPin: '4321',
        locked: false,
        createdAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDoc(doc(unauthDb(), 'rooms', 'STAR27')));
    await assertSucceeds(
      setDoc(doc(unauthDb(), 'rooms', 'STAR27', 'players', 'player-valid-1234'), {
        name: 'Sam',
        email: 'sam@example.com',
        status: 'pending',
        createdAt: serverTimestamp(),
        guesses: makeGuesses(),
      }),
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(unauthDb(), 'rooms', 'STAR27', 'players'),
          where('status', '==', 'approved'),
          limit(100),
        ),
      ),
    );
    await assertSucceeds(
      updateDoc(doc(unauthDb(), 'rooms', 'STAR27', 'players', 'player-valid-1234'), {
        status: 'approved',
      }),
    );
    await assertSucceeds(
      deleteDoc(doc(unauthDb(), 'rooms', 'STAR27', 'players', 'player-valid-1234')),
    );
  });

  it('13. Validates bounded JPEG photoUrl and blocks non-image or oversized data URLs', async () => {
    await seedRoom('GOLD27', true);
    await seedPlayer('GOLD27', 'player-photo-1234', 'approved');
    const validTinyJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

    await assertFails(
      updateDoc(doc(unauthDb(), 'rooms', 'GOLD27', 'players', 'player-photo-1234'), {
        photoUrl: 'https://example.com/evil.jpg',
      }),
    );
    await assertFails(
      updateDoc(doc(unauthDb(), 'rooms', 'GOLD27', 'players', 'player-photo-1234'), {
        photoUrl: `data:image/jpeg;base64,${'A'.repeat(30000)}`,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(unauthDb(), 'rooms', 'GOLD27', 'players', 'player-photo-1234'), {
        photoUrl: validTinyJpeg,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(unauthDb(), 'rooms', 'GOLD27', 'players', 'player-photo-1234'), {
        photoUrl: null,
      }),
    );
  });
});
