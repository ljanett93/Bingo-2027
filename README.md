# 2027 Bingo

A clean, mobile-friendly, festive group prediction app built with React, Vite, Tailwind CSS, and Firebase Firestore. No passwords or AI features — create a single reusable profile (optionally synced with Google Sign-In), join via a room link, fill out six 2027 predictions, and manually stamp each square with a date as the year unfolds.

## Firebase Environment Variables

Create a `.env` file in the project root (see `.env.example`) with your Firebase Web App credentials:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

*(Optional: set `VITE_FIREBASE_DATABASE_ID` if you use a named Firestore database instead of `(default)`. When running inside an environment that provides `firebase-applet-config.json` and the variables above are unset, the app falls back to that config automatically.)*

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Firestore Data Structure

- `user_profiles/{userId}` *(authenticated users only — strictly owner-scoped)*
  - `userId` (`string`, matches Firebase Auth UID)
  - `name` (`string`)
  - `email` (`string`, optional — empty string when skipped)
  - `photoUrl` (`string | null`, optional 256×256 compressed JPEG data URL)
  - `createdAt` (`timestamp`, set via `serverTimestamp()`)
  - `updatedAt` (`timestamp`, set via `serverTimestamp()`)
- `rooms/{roomCode}`
  - `name` (`string`)
  - `createdAt` (`timestamp`, set via `serverTimestamp()`)
  - `adminPin` (`string`, 4 digits)
  - `locked` (`boolean`, starts `false`)
  - `creatorUserId` (`string | null`, optional Firebase Auth UID of the creator)
- `rooms/{roomCode}/players/{playerId}`
  - `name` (`string`)
  - `email` (`string`, optional — empty string when skipped)
  - `status` (`"pending" | "approved" | "rejected"`)
  - `role` (`"coordinator" | "member"`)
  - `isCoordinator` (`boolean`, `true` for the group coordinator)
  - `userId` (`string | null`, optional Firebase Auth UID linking to `user_profiles`)
  - `createdAt` (`timestamp`, set via `serverTimestamp()`)
  - `guesses` (`Array` of 6 objects: `{ id, text, crossedOff, crossedDate }`)
  - `photoUrl` (`string | null`, optional 256×256 compressed JPEG data URL)

## Firestore Security Rules Note

The included `firestore.rules` file enforces strict schema validation, blocks listing `/rooms` and `/user_profiles`, restricts `/user_profiles/{userId}` writes to the verified owner, prevents self-approval on join, protects coordinator records from rejection or deletion, validates all 6 guess slots, and prevents editing prediction text while `locked` is `true` (while allowing manual cross-off).

Because this app supports lightweight passwordless invite links alongside optional Google Sign-In, `adminPin` and player `email` fields remain on room/player documents. Please review and harden `firestore.rules` (for example, requiring Firebase Authentication for all room writes and moving PIN verification/emails to a private backend or split subcollection) before sharing broadly or storing sensitive information.
