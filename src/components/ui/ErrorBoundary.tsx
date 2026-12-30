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
        <main className="neon-app-canvas flex min-h-screen flex-col items-center justify-center p-6 text-center text-[#F5F4F1]">
          <div className="neon-glow-orange max-w-md rounded-[28px] p-6 sm:p-8">
            <h1 className="font-display text-2xl">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#A5A3AA]">
              Your local data is safely stored in IndexedDB. Reload to recover.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 min-h-[48px] rounded-full bg-[#FF4B1F] px-6 text-sm font-bold text-[#111114] hover:bg-[#FF633B]"
            >
              Reload Trakr
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
