import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error ?? 'Lỗi không xác định'),
    };
  }

  componentDidCatch(error: unknown) {
    console.error('App render error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: '#f8f5ee',
            color: '#1f2421',
            fontFamily: "'Be Vietnam Pro', sans-serif",
          }}
        >
          <div
            style={{
              maxWidth: 460,
              width: '100%',
              background: '#ffffff',
              border: '1px solid #e5dfd2',
              borderRadius: 18,
              padding: 24,
              textAlign: 'center',
            }}
          >
            <h2 style={{ margin: '0 0 8px', color: '#1b4d3e' }}>
              Ứng dụng vừa gặp sự cố hiển thị
            </h2>
            <p style={{ margin: '0 0 16px', fontSize: '0.9rem', color: '#5b635d', wordBreak: 'break-word' }}>
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                background: '#1b4d3e',
                color: '#ffffff',
                border: 'none',
                borderRadius: 10,
                padding: '10px 20px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Tải lại ứng dụng
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration is optional
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
