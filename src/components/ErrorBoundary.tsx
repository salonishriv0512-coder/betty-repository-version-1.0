import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected system interruption' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0E13] text-[#ECEFF4] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#11161F] border border-[#1E2633] rounded-xl p-8 space-y-4">
            <h1 className="text-xl font-semibold">Betty System Interruption</h1>
            <p className="text-sm text-[#8B95A5] leading-relaxed">
              Your persistent memory remains intact. Reload to re-establish the console link.
            </p>
            <pre className="text-xs font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg p-3 overflow-x-auto text-[#ECEFF4]">
              {this.state.message}
            </pre>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] transition-colors whitespace-nowrap"
            >
              Reinitialize Console
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
