import { Component, type ErrorInfo, type ReactNode } from 'react';
import { formatFirestoreUserMessage } from '../lib/firebase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: formatFirestoreUserMessage(error),
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Unhandled application error:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    window.location.href = window.location.pathname || '/';
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-canvas text-ink flex items-center justify-center px-6 py-16">
          <div className="max-w-md w-full bg-surface border border-line rounded-2xl p-8">
            <p className="text-xs font-medium text-ink-subtle mb-2">Bells Bingo</p>
            <h1 className="text-2xl font-semibold text-ink headline-balance mb-3">
              Something went sideways
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed mb-6">
              {this.state.message || 'An unexpected error occurred while loading this page.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={this.handleReload}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover transition-colors whitespace-nowrap"
              >
                Reload page
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-surface border border-line-strong text-ink text-sm font-medium hover:bg-surface-muted transition-colors whitespace-nowrap"
              >
                Back to home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
