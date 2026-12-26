import { REQUIRED_ENV_VARS } from '../types/bingo';

export function FirebaseSetupNotice() {
  return (
    <div className="min-h-screen bg-canvas text-ink flex items-center justify-center px-6 py-16">
      <div className="max-w-lg w-full bg-surface border border-line rounded-2xl p-6 sm:p-8">
        <p className="text-xs font-medium text-gold-bright mb-2">Bells Bingo</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-ink headline-balance mb-3">
          Connect Firebase to start
        </h1>
        <p className="text-sm text-ink-muted leading-relaxed mb-5">
          Add the six Firebase Web App environment variables to a local{' '}
          <code className="font-mono text-xs bg-surface-muted px-1.5 py-0.5 rounded">.env</code>{' '}
          file (or your hosting provider&apos;s environment settings) and restart the server:
        </p>
        <ul className="space-y-1.5 font-mono text-xs bg-canvas border border-line rounded-xl p-4 text-ink mb-5">
          {REQUIRED_ENV_VARS.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <p className="text-xs text-ink-subtle leading-relaxed">
          See <code className="font-mono">README.md</code> and{' '}
          <code className="font-mono">.env.example</code> for the Firestore structure and setup
          steps.
        </p>
      </div>
    </div>
  );
}
