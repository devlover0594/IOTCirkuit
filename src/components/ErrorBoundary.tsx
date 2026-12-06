import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FIREBASE_QUOTA_UPGRADE_URL } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'Terjadi kesalahan aplikasi yang tidak terduga.';
    let isQuota = false;

    try {
      const parsed = JSON.parse(readable) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        readable = parsed.error;
      }
    } catch {
      // plain error message
    }

    if (
      readable.includes('Quota exceeded') ||
      readable.includes('Free daily') ||
      readable.includes('resource-exhausted')
    ) {
      isQuota = true;
    }

    return {
      hasError: true,
      message: readable,
      isQuotaError: isQuota,
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-screen bg-[#0B0E14] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-slate-800 bg-[#0D1119] p-6 space-y-4 shadow-2xl">
          <div className="flex items-center gap-3 text-rose-400">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h1 className="text-base font-semibold text-slate-100">
              Terjadi Gangguan pada Aplikasi
            </h1>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {this.state.isQuotaError
              ? 'Kuota harian Firestore telah tercapai. Kuota gratis akan direset otomatis besok (tengah malam waktu Pasifik), atau Anda dapat meninjau paket di Firebase Console.'
              : this.state.message}
          </p>

          {this.state.isQuotaError && (
            <a
              href={FIREBASE_QUOTA_UPGRADE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-xs text-cyan-400 hover:text-cyan-300 underline"
            >
              Buka Pengaturan Database Firebase
            </a>
          )}

          <div className="pt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      </div>
    );
  }
}
