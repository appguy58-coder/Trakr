import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Trakr UI Error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen flex-col items-center justify-center bg-[#121214] p-6 text-center text-[#F2F1EE]">
          <h1 className="font-display text-2xl">Something went wrong</h1>
          <p className="mt-2 max-w-md text-sm text-[#9A9AA2]">
            Your local data is safely stored in IndexedDB. Reload to recover.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 min-h-[48px] rounded-full bg-[#FA4A21] px-6 text-sm font-bold text-[#111111]"
          >
            Reload Trakr
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}
