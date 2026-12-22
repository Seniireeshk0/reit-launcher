import React from 'react';
import ReactDOM from 'react-dom/client';
import { installTauriBridge } from './lib/tauriBridge';
import App from './App';
import './styles/tokens.css';
import './styles/app.css';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class RootErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error || 'Unexpected UI error')
    };
  }

  componentDidCatch(error: unknown) {
    console.error('[Reit] Root UI ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            background: '#0b0b0d',
            color: '#ededef',
            textAlign: 'center'
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700 }}>Reit Launcher — Ошибка интерфейса</div>
          <div style={{ fontSize: 12.5, color: '#a1a1aa', maxWidth: 520, wordBreak: 'break-word' }}>
            {this.state.errorMessage}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              this.setState({ hasError: false, errorMessage: '' });
              window.location.reload();
            }}
          >
            Перезагрузить интерфейс
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

installTauriBridge();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>
);
