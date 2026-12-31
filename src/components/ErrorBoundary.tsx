import { Component, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Непредвиденная ошибка' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen flex flex-col items-center justify-center p-6 text-center gap-4"
          style={{ backgroundColor: '#0B0B0D', color: '#F4F4F5' }}
        >
          <div className="text-3xl font-black tracking-tight">
            VELO<span style={{ color: '#E63946' }}>PRUSHKA</span>
          </div>
          <p className="text-sm text-zinc-400 max-w-xs leading-relaxed">
            Произошла ошибка интерфейса: {this.state.message}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-3 rounded-2xl bg-[#E63946] text-white text-xs font-bold"
          >
            Перезагрузить приложение
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
