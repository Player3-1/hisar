import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMsg = 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('permission')) {
          displayMsg = 'Database permission check could not be verified.';
        } else {
          displayMsg = 'A database error occurred while processing your request.';
        }
      }
    } catch {
      if (error.message) {
        displayMsg = error.message;
      }
    }
    return { hasError: true, message: displayMsg };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#1b1a17] text-[#f1efe9] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#272522] border border-white/12 rounded-lg p-6 text-center space-y-4">
            <h1 className="text-lg font-bold text-[#f87171]">Something Went Wrong</h1>
            <p className="text-sm text-[#cfccc4] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-xs font-bold text-[#151811] cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
