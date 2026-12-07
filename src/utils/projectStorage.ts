import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, auth, db, handleFirestoreError } from '../firebase';
import {
  BoardConfig,
  BoardTextAnnotation,
  PlacedComponent,
  SavedPcbProject,
  SimulationScenario,
  TraceSegment,
  ViaPoint,
} from '../types/pcb';

const LOCAL_PROJECTS_KEY = 'traceforge_pcb_saved_projects_v1';
const AUTO_DRAFT_KEY = 'traceforge_pcb_autodraft_v1';
const PROJECT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export interface ProjectDraftInput {
  name: string;
  config: BoardConfig;
  placed: PlacedComponent[];
  editedTraces: Record<string, TraceSegment>;
  deletedTraceIds: string[];
  customTraces: TraceSegment[];
  customVias: ViaPoint[];
  boardTexts?: BoardTextAnnotation[];
  sketchCode: string;
  simScenario?: SimulationScenario;
  traceCount: number;
}

export function makeSafeProjectId(prefix = 'pcb'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'pcb';
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}_${ts}_${rand}`.slice(0, 128);
}

export function isValidProjectId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && PROJECT_ID_REGEX.test(id);
}

/**
 * Recursively removes undefined values and non-finite numbers so Firestore
 * never receives unsupported `undefined` or `NaN` fields while keeping native Maps & Lists.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = sanitizeForFirestore(v);
    }
    return out as T;
  }
  return value;
}

function normalizeBoardConfig(cfg: BoardConfig, fallbackName: string): BoardConfig {
  const safeName = (cfg.projectName || fallbackName || 'Untitled_PCB').trim().slice(0, 120) || 'Untitled_PCB';
  const clamp = (val: number, min: number, max: number, def: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : def;

  const copperMode = cfg.copperMode === '2-layer' ? '2-layer' : '1-layer';
  const visibleLayer =
    cfg.visibleLayer === 'F.Cu' || cfg.visibleLayer === 'B.Cu' ? cfg.visibleLayer : 'all';
  const printLayerMode =
    cfg.printLayerMode === 'bottom' || cfg.printLayerMode === 'top' ? cfg.printLayerMode : 'both';
  const solderMask =
    cfg.solderMask === 'black' || cfg.solderMask === 'blue' || cfg.solderMask === 'red'
      ? cfg.solderMask
      : 'green';

  return {
    projectName: safeName,
    widthMm: clamp(cfg.widthMm, 40, 240, 90),
    heightMm: clamp(cfg.heightMm, 40, 240, 70),
    copperMode,
    visibleLayer,
    printLayerMode,
    traceWidthMm: clamp(cfg.traceWidthMm, 0.15, 5.0, 0.6),
    ...(typeof cfg.powerTraceWidthMm === 'number' && Number.isFinite(cfg.powerTraceWidthMm)
      ? { powerTraceWidthMm: clamp(cfg.powerTraceWidthMm, 0.15, 5.0, 0.8) }
      : {}),
    solderMask,
    mirrorToner: Boolean(cfg.mirrorToner),
    showDrillGuides: Boolean(cfg.showDrillGuides),
    showSilkscreen: Boolean(cfg.showSilkscreen),
    mountingHoles: Boolean(cfg.mountingHoles),
    groundPlane: Boolean(cfg.groundPlane),
    connectGndToPlane: Boolean(cfg.connectGndToPlane),
  };
}

function normalizeSimScenario(s?: SimulationScenario): SimulationScenario | undefined {
  if (!s) return undefined;
  const clamp = (val: number, min: number, max: number, def: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : def;
  return {
    supplyVoltageV: clamp(s.supplyVoltageV, 0, 60, 5.0),
    loadActive: Boolean(s.loadActive),
    buttonPressed: Boolean(s.buttonPressed),
    reversePolarityTest: Boolean(s.reversePolarityTest),
    ambientTempC: clamp(s.ambientTempC, -50, 150, 27),
  };
}

function normalizeBoardTexts(raw?: unknown): BoardTextAnnotation[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardTextAnnotation[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = String(obj.text ?? '').trim().slice(0, 60);
    if (!text) continue;
    const id = String(obj.id ?? makeSafeProjectId('txt')).trim().slice(0, 64) || makeSafeProjectId('txt');
    const xMm = typeof obj.xMm === 'number' && Number.isFinite(obj.xMm) ? Math.max(0, Math.min(240, obj.xMm)) : 10;
    const yMm = typeof obj.yMm === 'number' && Number.isFinite(obj.yMm) ? Math.max(0, Math.min(240, obj.yMm)) : 10;
    const fontSizeMm =
      typeof obj.fontSizeMm === 'number' && Number.isFinite(obj.fontSizeMm)
        ? Math.max(1.2, Math.min(10, obj.fontSizeMm))
        : 2.4;
    const rawRot = Number(obj.rotation);
    const rotation: 0 | 90 | 180 | 270 =
      rawRot === 90 || rawRot === 180 || rawRot === 270 ? rawRot : 0;
    const color =
      obj.color === 'cyan' || obj.color === 'amber' || obj.color === 'white'
        ? obj.color
        : 'white';
    out.push({ id, text, xMm, yMm, fontSizeMm, rotation, color });
  }
  return out;
}

function buildBoundedCoreFields(input: ProjectDraftInput) {
  const safeName =
    (input.name || input.config.projectName || 'Proyek_PCB_Baru').trim().slice(0, 120) ||
    'Proyek_PCB_Baru';
  const safeConfig = normalizeBoardConfig(input.config, safeName);
  const safePlaced = sanitizeForFirestore(input.placed.slice(0, 120));

  const limitedEditedEntries = Object.entries(input.editedTraces || {}).slice(0, 300);
  const safeEditedTraces = sanitizeForFirestore(Object.fromEntries(limitedEditedEntries));

  const safeDeletedTraceIds = (input.deletedTraceIds || [])
    .slice(0, 300)
    .map((id) => String(id).slice(0, 128))
    .filter((id) => id.length > 0);

  const safeCustomTraces = sanitizeForFirestore((input.customTraces || []).slice(0, 300));
  const safeCustomVias = sanitizeForFirestore((input.customVias || []).slice(0, 200));
  const safeBoardTexts = sanitizeForFirestore(normalizeBoardTexts(input.boardTexts));
  const safeSketchCode = String(input.sketchCode ?? '').slice(0, 40000);
  const safeSimScenario = normalizeSimScenario(input.simScenario);
  const componentCount = Math.min(200, Math.max(0, Math.round(safePlaced.length)));
  const traceCount = Math.min(1000, Math.max(0, Math.round(input.traceCount || 0)));

  return {
    name: safeName,
    config: safeConfig,
    placed: safePlaced,
    editedTraces: safeEditedTraces,
    deletedTraceIds: safeDeletedTraceIds,
    customTraces: safeCustomTraces,
    customVias: safeCustomVias,
    boardTexts: safeBoardTexts,
    sketchCode: safeSketchCode,
    simScenario: safeSimScenario,
    componentCount,
    traceCount,
  };
}

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function listLocalProjects(): SavedPcbProject[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SavedPcbProject[])
      .filter((item) => item && typeof item.id === 'string' && Array.isArray(item.placed))
      .map((item) => ({ ...item, source: 'local' as const }))
      .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
  } catch {
    return [];
  }
}

export function saveLocalProject(
  input: ProjectDraftInput,
  existingId?: string
): SavedPcbProject {
  const existingList = listLocalProjects();
  const matched =
    existingId && isValidProjectId(existingId)
      ? existingList.find((p) => p.id === existingId)
      : undefined;

  const now = Date.now();
  const id = matched ? matched.id : makeSafeProjectId('local');
  const core = buildBoundedCoreFields(input);

  const project: SavedPcbProject = {
    id,
    source: 'local',
    ...core,
    createdAtMs: matched ? matched.createdAtMs : now,
    updatedAtMs: now,
  };

  const nextList = [project, ...existingList.filter((p) => p.id !== id)].slice(0, 50);
  if (hasLocalStorage()) {
    window.localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(nextList));
  }
  return project;
}

export function deleteLocalProject(projectId: string): SavedPcbProject[] {
  const nextList = listLocalProjects().filter((p) => p.id !== projectId);
  if (hasLocalStorage()) {
    window.localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(nextList));
  }
  return nextList;
}

export function saveAutoDraft(input: ProjectDraftInput): void {
  if (!hasLocalStorage()) return;
  try {
    const core = buildBoundedCoreFields(input);
    const payload: SavedPcbProject = {
      id: 'autodraft',
      source: 'local',
      ...core,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    window.localStorage.setItem(AUTO_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues for auto-draft
  }
}

export function loadAutoDraft(): SavedPcbProject | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = window.localStorage.getItem(AUTO_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPcbProject;
    if (!parsed || !parsed.config || !Array.isArray(parsed.placed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearAutoDraft(): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.removeItem(AUTO_DRAFT_KEY);
  } catch {
    // Ignore
  }
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

export async function listCloudProjects(): Promise<SavedPcbProject[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];

  const path = 'projects';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snapshot = await getDocs(q);
    const items: SavedPcbProject[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      items.push({
        id: docSnap.id,
        source: 'cloud',
        ownerId: String(data.ownerId || uid),
        name: String(data.name || data.config?.projectName || 'Proyek Cloud'),
        config: normalizeBoardConfig(data.config as BoardConfig, String(data.name || 'Proyek Cloud')),
        placed: Array.isArray(data.placed) ? (data.placed as PlacedComponent[]) : [],
        editedTraces:
          data.editedTraces && typeof data.editedTraces === 'object'
            ? (data.editedTraces as Record<string, TraceSegment>)
            : {},
        deletedTraceIds: Array.isArray(data.deletedTraceIds)
          ? (data.deletedTraceIds as string[])
          : [],
        customTraces: Array.isArray(data.customTraces) ? (data.customTraces as TraceSegment[]) : [],
        customVias: Array.isArray(data.customVias) ? (data.customVias as ViaPoint[]) : [],
        boardTexts: normalizeBoardTexts(data.boardTexts),
        sketchCode: typeof data.sketchCode === 'string' ? data.sketchCode : '',
        simScenario: data.simScenario
          ? normalizeSimScenario(data.simScenario as SimulationScenario)
          : undefined,
        componentCount: Number(data.componentCount ?? 0),
        traceCount: Number(data.traceCount ?? 0),
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      });
    });
    return items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudProject(
  input: ProjectDraftInput,
  existingCloudProject?: SavedPcbProject | null
): Promise<SavedPcbProject> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan masuk dengan akun Google terlebih dahulu untuk menyimpan ke Cloud.');
  }
  if (!user.emailVerified) {
    throw new Error('Email akun Google belum terverifikasi untuk menyimpan ke Cloud.');
  }

  const core = buildBoundedCoreFields(input);
  const { simScenario, ...requiredCore } = core;
  const nowMs = Date.now();

  const canUpdateExisting =
    Boolean(existingCloudProject) &&
    existingCloudProject?.source === 'cloud' &&
    existingCloudProject.ownerId === user.uid &&
    isValidProjectId(existingCloudProject.id);

  if (canUpdateExisting && existingCloudProject) {
    const projectId = existingCloudProject.id;
    const path = `projects/${projectId}`;
    const updatePayload: Record<string, unknown> = {
      ...requiredCore,
      ...(simScenario ? { simScenario } : {}),
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(doc(db, 'projects', projectId), updatePayload);
      return {
        id: projectId,
        source: 'cloud',
        ownerId: user.uid,
        ...core,
        createdAtMs: existingCloudProject.createdAtMs,
        updatedAtMs: nowMs,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const newId = makeSafeProjectId('pcb');
  const path = `projects/${newId}`;
  const createPayload: Record<string, unknown> = {
    id: newId,
    ownerId: user.uid,
    ...requiredCore,
    ...(simScenario ? { simScenario } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'projects', newId), createPayload);
    return {
      id: newId,
      source: 'cloud',
      ownerId: user.uid,
      ...core,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudProject(projectId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  }
  if (!isValidProjectId(projectId)) {
    throw new Error('ID proyek tidak valid.');
  }
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function exportProjectJsonFile(input: ProjectDraftInput): void {
  const core = buildBoundedCoreFields(input);
  const exportPayload = {
    format: 'traceforge-pcb-project-v1',
    exportedAt: new Date().toISOString(),
    ...core,
  };
  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const safeFile = core.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeFile || 'traceforge_project'}.tfpcb.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function parseProjectJsonFile(rawText: string): SavedPcbProject {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('File proyek bukan JSON yang valid.');
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.config || !Array.isArray(parsed.placed)) {
    throw new Error('Format file .tfpcb.json tidak dikenali.');
  }

  const core = buildBoundedCoreFields({
    name: String(parsed.name || (parsed.config as BoardConfig)?.projectName || 'Proyek_Impor'),
    config: parsed.config as BoardConfig,
    placed: parsed.placed as PlacedComponent[],
    editedTraces:
      parsed.editedTraces && typeof parsed.editedTraces === 'object'
        ? (parsed.editedTraces as Record<string, TraceSegment>)
        : {},
    deletedTraceIds: Array.isArray(parsed.deletedTraceIds)
      ? (parsed.deletedTraceIds as string[])
      : [],
    customTraces: Array.isArray(parsed.customTraces)
      ? (parsed.customTraces as TraceSegment[])
      : [],
    customVias: Array.isArray(parsed.customVias) ? (parsed.customVias as ViaPoint[]) : [],
    boardTexts: normalizeBoardTexts(parsed.boardTexts),
    sketchCode: typeof parsed.sketchCode === 'string' ? parsed.sketchCode : '',
    simScenario: parsed.simScenario as SimulationScenario | undefined,
    traceCount: Number(parsed.traceCount ?? 0),
  });

  const now = Date.now();
  return {
    id: makeSafeProjectId('file'),
    source: 'local',
    ...core,
    createdAtMs: now,
    updatedAtMs: now,
  };
}
