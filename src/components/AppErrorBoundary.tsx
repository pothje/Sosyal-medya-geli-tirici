import React from 'react';
import { RefreshCw } from 'lucide-react';
import { isDynamicImportError } from '../utils/lazyWithRetry';

const CHUNK_RELOAD_GUARD_KEY = 'parca_chunk_reload_ts';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return { hasError: true, isChunkError: isDynamicImportError(error) };
  }

  componentDidCatch(error: unknown) {
    if (isDynamicImportError(error) && typeof window !== 'undefined') {
      try {
        const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0');
        const now = Date.now();
        // Auto-reload once if more than 15s since the last chunk-recovery reload
        if (!lastReload || now - lastReload > 15_000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
          window.location.reload();
        }
      } catch {
        // Ignore storage restrictions and show manual recovery button
      }
    }
  }

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[var(--color-shell)] text-[var(--color-ink)] p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#F2E8D5]/[0.12] bg-[#1A1511] p-6 text-center space-y-4 shadow-2xl">
          <h1 className="font-display text-lg font-semibold text-[#F5F1E8]">
            {this.state.isChunkError ? 'Uygulama modülü güncellendi' : 'Beklenmeyen bir görünüm hatası oluştu'}
          </h1>
          <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">
            {this.state.isChunkError
              ? 'Sunucu yeni sürümle yenilendiği için bu modülün tekrar yüklenmesi gerekiyor. Çalışmanız kaydedilmiştir.'
              : 'Sayfayı yenileyerek kaldığınız yerden güvenle devam edebilirsiniz.'}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#F5F1E8] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sayfayı Yenile</span>
          </button>
        </div>
      </div>
    );
  }
}
