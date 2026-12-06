import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  Cloud,
  Download,
  FolderOpen,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FIREBASE_QUOTA_UPGRADE_URL, isQuotaExceededError } from '../firebase';
import { SavedPcbProject } from '../types/pcb';

interface ProjectStorageModalProps {
  isOpen: boolean;
  initialTab?: 'save' | 'load';
  currentProjectName: string;
  activeProject: SavedPcbProject | null;
  authReady: boolean;
  authUser: User | null;
  localProjects: SavedPcbProject[];
  cloudProjects: SavedPcbProject[];
  isLoadingCloud: boolean;
  isSavingLocal: boolean;
  isSavingCloud: boolean;
  storageNotice: string | null;
  storageError: string | null;
  onClose: () => void;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onSaveLocal: (name: string, asNew?: boolean) => void;
  onSaveCloud: (name: string, asNew?: boolean) => Promise<void>;
  onDownloadFile: (name: string) => void;
  onImportFile: (file: File) => Promise<void>;
  onLoadProject: (project: SavedPcbProject) => void;
  onDeleteProject: (project: SavedPcbProject) => Promise<void>;
  onRefreshCloud: () => Promise<void>;
}

function formatDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export const ProjectStorageModal: React.FC<ProjectStorageModalProps> = ({
  isOpen,
  initialTab = 'save',
  currentProjectName,
  activeProject,
  authReady,
  authUser,
  localProjects,
  cloudProjects,
  isLoadingCloud,
  isSavingLocal,
  isSavingCloud,
  storageNotice,
  storageError,
  onClose,
  onSignInGoogle,
  onSignOutGoogle,
  onSaveLocal,
  onSaveCloud,
  onDownloadFile,
  onImportFile,
  onLoadProject,
  onDeleteProject,
  onRefreshCloud,
}) => {
  const [projectNameInput, setProjectNameInput] = useState(currentProjectName);
  const [filterSource, setFilterSource] = useState<'all' | 'local' | 'cloud'>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setProjectNameInput(activeProject?.name || currentProjectName || 'Proyek_PCB_Baru');
      if (initialTab === 'load') {
        setFilterSource('all');
      }
    }
  }, [isOpen, initialTab, currentProjectName, activeProject?.name]);

  const combinedProjects = useMemo(() => {
    const items =
      filterSource === 'local'
        ? localProjects
        : filterSource === 'cloud'
        ? cloudProjects
        : [...cloudProjects, ...localProjects];
    return [...items].sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
  }, [filterSource, localProjects, cloudProjects]);

  if (!isOpen) return null;

  const isActiveLocal = activeProject?.source === 'local';
  const isActiveCloud = activeProject?.source === 'cloud';
  const showQuotaLink = storageError ? isQuotaExceededError(storageError) : false;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onImportFile(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-storage-title"
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-xl border border-slate-800 bg-[#0D1119] text-slate-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-800/90 bg-[#0A0E15]">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 id="project-storage-title" className="text-sm font-semibold text-slate-100 truncate">
              Simpan &amp; Lanjutkan Proyek PCB
            </h2>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!authReady ? (
              <span className="text-xs text-slate-500">Memeriksa akun...</span>
            ) : authUser ? (
              <div className="flex items-center gap-2">
                <div className="hidden sm:flex flex-col items-end leading-tight">
                  <span className="text-xs font-medium text-slate-200 max-w-[160px] truncate">
                    {authUser.displayName || 'Akun Google'}
                  </span>
                  <span className="text-[11px] text-slate-400 max-w-[180px] truncate">
                    {authUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void onSignOutGoogle()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Keluar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void onSignInGoogle()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Masuk Google (Cloud)
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
              title="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Save Current Project Card */}
          <section className="rounded-lg border border-slate-800 bg-slate-900/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Simpan Desain Saat Ini
              </span>
              {activeProject && (
                <span className="text-[11px] text-cyan-300 font-mono-tabular truncate">
                  Aktif ({activeProject.source === 'cloud' ? 'Cloud' : 'Lokal'}): {activeProject.name}
                </span>
              )}
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Nama Proyek
              </label>
              <input
                type="text"
                maxLength={120}
                value={projectNameInput}
                onChange={(e) => setProjectNameInput(e.target.value)}
                placeholder="Contoh: ESP32_Smart_Relay_v2"
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-950 border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={isSavingLocal}
                onClick={() => onSaveLocal(projectNameInput, false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <HardDrive className="w-3.5 h-3.5 text-cyan-300" />
                {isActiveLocal ? 'Perbarui Lokal' : 'Simpan ke Lokal'}
              </button>

              {isActiveLocal && (
                <button
                  type="button"
                  disabled={isSavingLocal}
                  onClick={() => onSaveLocal(projectNameInput, true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Simpan Lokal Baru
                </button>
              )}

              <button
                type="button"
                disabled={isSavingCloud}
                onClick={() => void onSaveCloud(projectNameInput, false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Cloud className="w-3.5 h-3.5" />
                {isSavingCloud
                  ? 'Menyimpan ke Cloud...'
                  : isActiveCloud
                  ? 'Perbarui Cloud'
                  : 'Simpan ke Cloud'}
              </button>

              {isActiveCloud && authUser && (
                <button
                  type="button"
                  disabled={isSavingCloud}
                  onClick={() => void onSaveCloud(projectNameInput, true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  Simpan Cloud Baru
                </button>
              )}

              <button
                type="button"
                onClick={() => onDownloadFile(projectNameInput)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-slate-400" />
                Unduh .tfpcb.json
              </button>
            </div>

            {!authUser && (
              <p className="text-[11px] text-slate-400">
                Penyimpanan Lokal &amp; file .tfpcb.json bisa langsung digunakan tanpa login. Masuk dengan Google untuk sinkronisasi Cloud lintas perangkat.
              </p>
            )}

            {storageNotice && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{storageNotice}</span>
              </div>
            )}

            {storageError && (
              <div className="rounded-md border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300 space-y-1">
                <div>{storageError}</div>
                {showQuotaLink && (
                  <a
                    href={FIREBASE_QUOTA_UPGRADE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-cyan-300 underline"
                  >
                    Kelola Database Firestore di Firebase Console
                  </a>
                )}
              </div>
            )}
          </section>

          {/* Saved Projects List */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md p-0.5">
                <button
                  type="button"
                  onClick={() => setFilterSource('all')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    filterSource === 'all'
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Semua ({localProjects.length + cloudProjects.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterSource('local')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    filterSource === 'local'
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Lokal ({localProjects.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterSource('cloud')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    filterSource === 'cloud'
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Cloud ({cloudProjects.length})
                </button>
              </div>

              <div className="flex items-center gap-2">
                {authUser && (
                  <button
                    type="button"
                    disabled={isLoadingCloud}
                    onClick={() => void onRefreshCloud()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCloud ? 'animate-spin' : ''}`} />
                    Segarkan Cloud
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.tfpcb.json,application/json"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-300" />
                  Buka File .tfpcb.json
                </button>
              </div>
            </div>

            {combinedProjects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
                {filterSource === 'cloud' && !authUser
                  ? 'Masuk dengan akun Google untuk melihat proyek yang tersimpan di Cloud.'
                  : 'Belum ada proyek tersimpan di kategori ini. Simpan proyek Anda di atas untuk melanjutkan kapan saja.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/60 overflow-hidden">
                {combinedProjects.map((proj) => {
                  const isCurrent =
                    activeProject?.id === proj.id && activeProject?.source === proj.source;
                  const isCloud = proj.source === 'cloud';
                  return (
                    <div
                      key={`${proj.source}:${proj.id}`}
                      className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        isCurrent ? 'bg-cyan-500/10' : 'hover:bg-slate-900/50'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide ${
                              isCloud
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-slate-800 text-slate-300 border border-slate-700'
                            }`}
                          >
                            {isCloud ? (
                              <Cloud className="w-2.5 h-2.5" />
                            ) : (
                              <HardDrive className="w-2.5 h-2.5" />
                            )}
                            {isCloud ? 'Cloud' : 'Lokal'}
                          </span>
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {proj.name}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-medium text-cyan-300">
                              (Sedang Dibuka)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-slate-400">
                          {proj.config.widthMm}×{proj.config.heightMm}mm · {proj.config.copperMode} ·{' '}
                          {proj.componentCount} Komponen · {proj.traceCount} Jalur · Diperbarui{' '}
                          {formatDateTime(proj.updatedAtMs)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onLoadProject(proj)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Lanjutkan
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === proj.id}
                          onClick={async () => {
                            setDeletingId(proj.id);
                            try {
                              await onDeleteProject(proj);
                            } finally {
                              setDeletingId(null);
                            }
                          }}
                          className="p-1.5 rounded-md bg-slate-900 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 border border-slate-800 disabled:opacity-40 transition-colors"
                          title="Hapus proyek"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
