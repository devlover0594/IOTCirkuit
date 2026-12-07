import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus2,
  FolderOpen,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Redo2,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Tag,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { AiSimPanel } from './components/AiSimPanel';
import { BomTable } from './components/BomTable';
import { MermaidViewer } from './components/MermaidViewer';
import { PcbCanvas } from './components/PcbCanvas';
import { ProjectStorageModal } from './components/ProjectStorageModal';
import { SketchPanel } from './components/SketchPanel';
import { auth, googleProvider, isQuotaExceededError } from './firebase';
import {
  buildConfiguredComponentDef,
  CATALOG_MAP,
  clampConfigurablePinCount,
  COMPONENT_CATALOG,
  PROJECT_PRESETS,
  resolveComponentDef,
  SAMPLE_SKETCHES,
} from './data/catalog';
import {
  AiRouteValidationResult,
  AiSimulationResult,
  BoardConfig,
  BoardSnapshot,
  BoardTextAnnotation,
  ComponentDef,
  NetConnection,
  PcbToolMode,
  PlacedComponent,
  PointMm,
  RoutedBoard,
  SavedPcbProject,
  SimComponentState,
  SimulationScenario,
  TracePinAnchor,
  TraceSegment,
  ViaPoint,
  ViewMode,
} from './types/pcb';
import {
  applyAiRoutingSuggestions,
  requestAiPowerSimulation,
  requestAiRouteValidation,
  runDeterministicPowerAudit,
} from './utils/aiSimulator';
import {
  arrangeUnlockedComponents,
  autoPlaceComponents,
  detectTraceConflicts,
  placeNewComponentOnBoard,
  reRouteTracesAroundObstacles,
  resolveTraceConflicts,
  routePcb,
  syncCustomTracesAfterComponentChange,
} from './utils/autoRouter';
import {
  exportBoardToJson,
  parseJsonToPcb,
  parseMermaidToPcb,
} from './utils/diagramImporter';
import { exportGerberZip } from './utils/gerberExport';
import { generateMermaidScript } from './utils/mermaidGenerator';
import {
  generateSketchFromBoard,
  parseArduinoSketch,
  ParsedPinSymbol,
} from './utils/sketchParser';
import {
  ProjectDraftInput,
  deleteCloudProject,
  deleteLocalProject,
  exportProjectJsonFile,
  listCloudProjects,
  listLocalProjects,
  loadAutoDraft,
  parseProjectJsonFile,
  saveAutoDraft,
  saveCloudProject,
  saveLocalProject,
} from './utils/projectStorage';

const INITIAL_PRESET = PROJECT_PRESETS[0];

type CatalogSectionId =
  | 'mcu'
  | 'power'
  | 'sensor'
  | 'actuator'
  | 'tactile'
  | 'resistor_cap'
  | 'semiconductor'
  | 'jumper'
  | 'connector';

interface CatalogSectionMeta {
  id: CatalogSectionId;
  label: string;
  shortLabel: string;
}

const CATALOG_SECTIONS: CatalogSectionMeta[] = [
  { id: 'mcu', label: 'Mikrokontroler (MCU)', shortLabel: 'MCU' },
  { id: 'power', label: 'Power Buck, Boost & Charger', shortLabel: 'Power/Buck' },
  { id: 'sensor', label: 'Sensor & Komunikasi', shortLabel: 'Sensor' },
  { id: 'actuator', label: 'Aktuator, Relay & Audio', shortLabel: 'Aktuator' },
  { id: 'tactile', label: 'Tombol, Saklar & LED', shortLabel: 'Tombol/LED' },
  { id: 'resistor_cap', label: 'Resistor, Elco & Kristal', shortLabel: 'Pasif/Kristal' },
  { id: 'semiconductor', label: 'Transistor, MOSFET, IC & Reg', shortLabel: 'Semikonduktor' },
  { id: 'jumper', label: 'Jumper Bridge (J)', shortLabel: 'Jumper (J)' },
  { id: 'connector', label: 'Konektor DIP, DIL, 12V & USB-C', shortLabel: 'Konektor' },
];

const SECTION_LABEL_MAP: Record<CatalogSectionId, string> = Object.fromEntries(
  CATALOG_SECTIONS.map((s) => [s.id, s.shortLabel])
) as Record<CatalogSectionId, string>;

function getCatalogSectionId(item: ComponentDef): CatalogSectionId {
  if (item.symbolType === 'fuse') {
    return 'power';
  }
  if (
    item.symbolType === 'resistor' ||
    item.symbolType === 'elco' ||
    item.symbolType === 'capacitor' ||
    item.symbolType === 'crystal'
  ) {
    return 'resistor_cap';
  }
  if (
    item.symbolType === 'transistor' ||
    item.symbolType === 'mosfet' ||
    item.symbolType === 'diode' ||
    item.symbolType === 'regulator' ||
    item.symbolType === 'ic'
  ) {
    return 'semiconductor';
  }
  if (item.symbolType === 'potentiometer' || item.symbolType === 'switch') {
    return 'tactile';
  }
  switch (item.category) {
    case 'mcu':
      return 'mcu';
    case 'power':
      return 'power';
    case 'sensor':
      return 'sensor';
    case 'actuator':
      return 'actuator';
    case 'tactile':
      return 'tactile';
    case 'jumper':
      return 'jumper';
    case 'connector':
      return 'connector';
    default:
      return 'resistor_cap';
  }
}

const NAV_VIEWS: Array<{ id: ViewMode; label: string }> = [
  { id: 'pcb', label: 'Desain PCB' },
  { id: 'toner', label: 'Toner Transfer' },
  { id: 'wiring', label: 'Jalur Kabel' },
  { id: 'sim', label: 'Simulasi' },
  { id: 'mermaid', label: 'Diagram Mermaid' },
  { id: 'sketch', label: 'Sketch C++' },
  { id: 'bom', label: 'Daftar BOM' },
];

function cloneSnapshot(snap: BoardSnapshot): BoardSnapshot {
  return JSON.parse(JSON.stringify(snap)) as BoardSnapshot;
}

function getTagPresetsForDef(def: ComponentDef): string[] {
  const st = def.symbolType;
  if (st === 'resistor') return ['220Ω', '330Ω', '1kΩ', '4.7kΩ', '10kΩ', '100kΩ'];
  if (st === 'elco') return ['10µF 25V', '100µF 16V', '470µF 16V', '1000µF 25V'];
  if (st === 'capacitor') return ['22pF', '100nF', '1µF', '10µF'];
  if (st === 'diode') return ['1N4007', '1N4148', '1N5819', 'SS34'];
  if (st === 'led') return ['PWR', 'RUN', 'TX/RX', 'ALARM'];
  if (st === 'transistor') return ['BC547', '2N2222', 'S8050', 'BC557'];
  if (st === 'mosfet') return ['IRFZ44N', 'IRLZ44N', '2N7002', 'AO3400'];
  if (st === 'crystal') return ['16 MHz', '8 MHz', '32.768 kHz'];
  if (st === 'fuse') return ['500mA', '1A', '2A', '5A'];
  if (st === 'potentiometer') return ['10kΩ', '50kΩ', '100kΩ'];
  if (def.category === 'power') return ['OUT 5.0V', 'OUT 3.3V', '12V->5V', 'BATT 4.2V'];
  if (def.category === 'connector') return ['12V IN', '5V OUT', 'I2C BUS', 'UART', 'SENSOR'];
  if (def.category === 'actuator') return ['LAMPU', 'POMPA', 'KIPAS', 'BUZZER'];
  if (def.category === 'sensor') return ['SUHU', 'KELEMBABAN', 'ARUS', 'TEGANGAN'];
  return ['MAIN', 'AUX', 'v1.0'];
}

export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('pcb');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CatalogSectionId>('all');
  const [mountFilter, setMountFilter] = useState<'all' | 'THT' | 'SMD'>('all');
  const [collapsedSections, setCollapsedSections] = useState<Set<CatalogSectionId>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');

  const [config, setConfig] = useState<BoardConfig>({
    projectName: 'ESP32_Smart_Relay_Controller',
    widthMm: INITIAL_PRESET.boardWidthMm,
    heightMm: INITIAL_PRESET.boardHeightMm,
    copperMode: '1-layer',
    visibleLayer: 'all',
    printLayerMode: 'both',
    traceWidthMm: 0.6,
    powerTraceWidthMm: 0.8,
    solderMask: 'green',
    mirrorToner: true,
    showDrillGuides: true,
    showSilkscreen: true,
    mountingHoles: true,
    groundPlane: true,
    connectGndToPlane: true,
  });

  const [placed, setPlaced] = useState<PlacedComponent[]>(() =>
    autoPlaceComponents(
      INITIAL_PRESET.componentIds,
      INITIAL_PRESET.boardWidthMm,
      INITIAL_PRESET.boardHeightMm
    )
  );

  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [toolMode, setToolMode] = useState<PcbToolMode>('select');
  const [drawLayer, setDrawLayer] = useState<'F.Cu' | 'B.Cu'>('B.Cu');

  const [editedTraces, setEditedTraces] = useState<Record<string, TraceSegment>>({});
  const [deletedTraceIds, setDeletedTraceIds] = useState<Set<string>>(() => new Set());
  const [customTraces, setCustomTraces] = useState<TraceSegment[]>([]);
  const [customVias, setCustomVias] = useState<ViaPoint[]>([]);
  const [boardTexts, setBoardTexts] = useState<BoardTextAnnotation[]>([]);
  const [fixNotice, setFixNotice] = useState<string | null>(null);

  const [diagramSubTab, setDiagramSubTab] = useState<'mermaid' | 'json'>('mermaid');
  const [sketchCode, setSketchCode] = useState<string>(SAMPLE_SKETCHES[0].code);
  const [extractedPins, setExtractedPins] = useState<ParsedPinSymbol[]>([]);
  const [detectedLibs, setDetectedLibs] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);

  // Undo / Redo history
  const [past, setPast] = useState<BoardSnapshot[]>([]);
  const [future, setFuture] = useState<BoardSnapshot[]>([]);
  const isDraggingRef = useRef(false);
  const dragSnapshotRef = useRef<BoardSnapshot | null>(null);

  // AI Routing & Power Simulation state
  const [simActive, setSimActive] = useState(false);
  const [simScenario, setSimScenario] = useState<SimulationScenario>({
    supplyVoltageV: 5.0,
    loadActive: true,
    buttonPressed: false,
    reversePolarityTest: false,
    ambientTempC: 27,
  });
  const [aiSimResult, setAiSimResult] = useState<AiSimulationResult | null>(null);
  const [aiRouteResult, setAiRouteResult] = useState<AiRouteValidationResult | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isValidatingRoute, setIsValidatingRoute] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Project Persistence (Local + Cloud Firestore)
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [localProjects, setLocalProjects] = useState<SavedPcbProject[]>(() =>
    listLocalProjects()
  );
  const [cloudProjects, setCloudProjects] = useState<SavedPcbProject[]>([]);
  const [activeProject, setActiveProject] = useState<SavedPcbProject | null>(null);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [projectModalTab, setProjectModalTab] = useState<'save' | 'load'>('save');
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [isSavingLocal, setIsSavingLocal] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const draftRestoredRef = useRef(false);

  // Workspace window minimize / maximize / restore controls
  const [leftPanelMinimized, setLeftPanelMinimized] = useState(false);
  const [rightPanelMinimized, setRightPanelMinimized] = useState(false);
  const [workspaceMinimized, setWorkspaceMinimized] = useState(false);
  const [isBoardParamsOpen, setIsBoardParamsOpen] = useState(true);
  const [isMobileInspectorOpen, setIsMobileInspectorOpen] = useState(false);
  const preFocusPanelsRef = useRef<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const isWorkspaceFocused =
    !workspaceMinimized && leftPanelMinimized && rightPanelMinimized;

  const handleToggleFocusWorkspace = () => {
    if (isWorkspaceFocused) {
      setLeftPanelMinimized(preFocusPanelsRef.current.left);
      setRightPanelMinimized(preFocusPanelsRef.current.right);
    } else {
      preFocusPanelsRef.current = {
        left: leftPanelMinimized,
        right: rightPanelMinimized,
      };
      setWorkspaceMinimized(false);
      setLeftPanelMinimized(true);
      setRightPanelMinimized(true);
    }
  };

  const autoRouted = useMemo(() => routePcb(placed, config), [placed, config]);

  const routed: RoutedBoard = useMemo(() => {
    const mergedAutoTraces = autoRouted.traces
      .filter((t) => !deletedTraceIds.has(t.id))
      .map((t) => {
        const edited = editedTraces[t.id];
        if (!edited) return t;
        return config.copperMode === '1-layer' ? { ...edited, layer: 'B.Cu' as const } : edited;
      });

    const normalizedCustom = customTraces.map((t) =>
      config.copperMode === '1-layer' ? { ...t, layer: 'B.Cu' as const } : t
    );

    return {
      ...autoRouted,
      traces: [...mergedAutoTraces, ...normalizedCustom],
      vias: [...autoRouted.vias, ...customVias],
    };
  }, [autoRouted, deletedTraceIds, editedTraces, customTraces, customVias, config.copperMode]);

  const conflicts = useMemo(
    () => detectTraceConflicts(routed.traces, routed.placed, config),
    [routed.traces, routed.placed, config]
  );

  const mermaidScript = useMemo(
    () => generateMermaidScript(routed.placed, routed.connections),
    [routed.placed, routed.connections]
  );
  const jsonString = useMemo(
    () => exportBoardToJson(routed.placed, routed.connections, config),
    [routed.placed, routed.connections, config]
  );

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return COMPONENT_CATALOG.filter((item) => {
      const sectionId = getCatalogSectionId(item);
      if (categoryFilter !== 'all' && sectionId !== categoryFilter) return false;
      const mount = item.mountType ?? 'THT';
      if (mountFilter !== 'all' && mount !== mountFilter) return false;
      if (!q) return true;
      const sectionLabel = SECTION_LABEL_MAP[sectionId].toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.footprint.toLowerCase().includes(q) ||
        mount.toLowerCase().includes(q) ||
        sectionLabel.includes(q)
      );
    });
  }, [categoryFilter, mountFilter, searchQuery]);

  const groupedCatalog = useMemo(() => {
    return CATALOG_SECTIONS.map((sec) => ({
      ...sec,
      items: filteredCatalog.filter((item) => getCatalogSectionId(item) === sec.id),
    })).filter((g) => g.items.length > 0);
  }, [filteredCatalog]);

  const toggleSectionCollapse = (id: CatalogSectionId) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const localPowerAudit = useMemo(
    () => runDeterministicPowerAudit(routed, config, simScenario),
    [routed, config, simScenario]
  );

  const simStatesMap = useMemo<Record<string, SimComponentState>>(() => {
    const map: Record<string, SimComponentState> = { ...localPowerAudit.componentPreview };
    if (aiSimResult?.componentStates) {
      for (const st of aiSimResult.componentStates) {
        map[st.designator] = st;
      }
    }
    return map;
  }, [aiSimResult, localPowerAudit]);

  const currentSnapshot = useMemo<BoardSnapshot>(
    () => ({
      placed,
      config,
      editedTraces,
      deletedTraceIds: Array.from(deletedTraceIds),
      customTraces,
      customVias,
      boardTexts,
    }),
    [placed, config, editedTraces, deletedTraceIds, customTraces, customVias, boardTexts]
  );

  const latestSnapshotRef = useRef<BoardSnapshot>(currentSnapshot);
  latestSnapshotRef.current = currentSnapshot;

  const pushSnapshot = useCallback(() => {
    const snap = cloneSnapshot(latestSnapshotRef.current);
    setPast((prev) => [...prev.slice(-49), snap]);
    setFuture([]);
  }, []);

  const applySnapshot = useCallback((snap: BoardSnapshot) => {
    setPlaced(snap.placed);
    setConfig(snap.config);
    setEditedTraces(snap.editedTraces);
    setDeletedTraceIds(new Set(snap.deletedTraceIds));
    setCustomTraces(snap.customTraces);
    setCustomVias(snap.customVias);
    setBoardTexts(snap.boardTexts ?? []);
    setSelectedUid(null);
    setSelectedTraceId(null);
    setSelectedTextId(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const current = cloneSnapshot(latestSnapshotRef.current);
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [current, ...prev.slice(0, 49)]);
    applySnapshot(previous);
    setFixNotice('Undo diterapkan.');
  }, [past, applySnapshot]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    const current = cloneSnapshot(latestSnapshotRef.current);
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev.slice(-49), current]);
    applySnapshot(next);
    setFixNotice('Redo diterapkan.');
  }, [future, applySnapshot]);

  const handleInteractionStart = useCallback(() => {
    isDraggingRef.current = true;
    dragSnapshotRef.current = cloneSnapshot(latestSnapshotRef.current);
  }, []);

  const handleInteractionEnd = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    const before = dragSnapshotRef.current;
    dragSnapshotRef.current = null;
    if (!before) return;
    window.setTimeout(() => {
      const after = latestSnapshotRef.current;
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        setPast((prev) => [...prev.slice(-49), before]);
        setFuture([]);
      }
    }, 0);
  }, []);

  const resetTraceEdits = () => {
    setEditedTraces({});
    setDeletedTraceIds(new Set());
    setCustomTraces([]);
    setCustomVias([]);
    setSelectedTraceId(null);
    setFixNotice(null);
  };

  useEffect(() => {
    if (config.copperMode === '1-layer' && drawLayer !== 'B.Cu') {
      setDrawLayer('B.Cu');
    }
  }, [config.copperMode, drawLayer]);

  useEffect(() => {
    if (!fixNotice) return;
    const timer = window.setTimeout(() => setFixNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [fixNotice]);

  // Restore last auto-draft on initial mount so unsaved progress survives reload
  useEffect(() => {
    if (draftRestoredRef.current) return;
    draftRestoredRef.current = true;
    const draft = loadAutoDraft();
    if (!draft) return;
    setConfig(draft.config);
    setPlaced(draft.placed);
    setEditedTraces(draft.editedTraces || {});
    setDeletedTraceIds(new Set(draft.deletedTraceIds || []));
    setCustomTraces(draft.customTraces || []);
    setCustomVias(draft.customVias || []);
    setBoardTexts(draft.boardTexts || []);
    if (draft.sketchCode) setSketchCode(draft.sketchCode);
    if (draft.simScenario) setSimScenario(draft.simScenario);
  }, []);

  // Debounced (>= 1.5s) local browser auto-draft save (never writes to Firestore)
  useEffect(() => {
    if (!draftRestoredRef.current) return;
    const timer = window.setTimeout(() => {
      saveAutoDraft({
        name: config.projectName || 'Proyek_PCB_Baru',
        config,
        placed,
        editedTraces,
        deletedTraceIds: Array.from(deletedTraceIds),
        customTraces,
        customVias,
        boardTexts,
        sketchCode,
        simScenario,
        traceCount: routed.traces.length,
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    config,
    placed,
    editedTraces,
    deletedTraceIds,
    customTraces,
    customVias,
    boardTexts,
    sketchCode,
    simScenario,
    routed.traces.length,
  ]);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const refreshCloudProjects = useCallback(async () => {
    if (!auth.currentUser) {
      setCloudProjects([]);
      return;
    }
    setIsLoadingCloud(true);
    setStorageError(null);
    try {
      const items = await listCloudProjects();
      setCloudProjects(items);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setStorageError(
          'Kuota harian Firestore tercapai. Data lokal tetap aman dan tersedia.'
        );
      } else {
        const msg =
          err instanceof Error ? err.message : 'Gagal memuat daftar proyek Cloud.';
        setStorageError(msg);
      }
    } finally {
      setIsLoadingCloud(false);
    }
  }, []);

  // Fetch user cloud projects once when authenticated
  useEffect(() => {
    if (!authReady) return;
    if (!authUser) {
      setCloudProjects([]);
      setActiveProject((prev) => (prev?.source === 'cloud' ? null : prev));
      return;
    }
    void refreshCloudProjects();
  }, [authReady, authUser, refreshCloudProjects]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleUpdateConfig = (patch: Partial<BoardConfig>) => {
    const keys = Object.keys(patch);
    const isViewOnly = keys.every(
      (k) => k === 'visibleLayer' || k === 'printLayerMode' || k === 'projectName'
    );
    if (!isDraggingRef.current && !isViewOnly) {
      pushSnapshot();
    }
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const preserveTracesAfterPlacedChange = (
    nextPlaced: PlacedComponent[],
    nextConfig: BoardConfig,
    options?: {
      newCompUid?: string;
      stripAutoJumpers?: boolean;
      onlyLockedEndpoints?: boolean;
    }
  ) => {
    const connKey = (c: NetConnection) => {
      const ep1 = `${c.fromUid}:${c.fromPinId}`;
      const ep2 = `${c.toUid}:${c.toPinId}`;
      return `${c.netName}::${ep1 < ep2 ? `${ep1}--${ep2}` : `${ep2}--${ep1}`}`;
    };

    const endpointKey = (uid: string, pinId: string) => `${uid}:${pinId}`;

    const tracesEqual = (a: TraceSegment, b: TraceSegment) =>
      a.layer === b.layer &&
      Math.abs(a.widthMm - b.widthMm) < 0.01 &&
      a.points.length === b.points.length &&
      a.points.every(
        (p, i) => Math.abs(p.x - b.points[i].x) < 0.01 && Math.abs(p.y - b.points[i].y) < 0.01
      );

    const traceLength = (t: TraceSegment) => {
      let sum = 0;
      for (let i = 0; i < t.points.length - 1; i++) {
        sum += Math.hypot(t.points[i + 1].x - t.points[i].x, t.points[i + 1].y - t.points[i].y);
      }
      return sum;
    };

    const nextAuto = routePcb(nextPlaced, nextConfig);
    const nextPlacedUids = new Set(nextPlaced.map((p) => p.uid));
    const lockedUids = new Set(nextPlaced.filter((p) => p.locked).map((p) => p.uid));

    const prevSegsByConnIdx = new Map<number, TraceSegment[]>();
    for (const tr of routed.traces) {
      if (tr.id.startsWith('custom-')) continue;
      const m = tr.id.match(/^tr-(\d+)(?:-(?:a|b))?$/);
      if (!m) continue;
      const idx = Number(m[1]);
      const list = prevSegsByConnIdx.get(idx) ?? [];
      list.push(tr);
      prevSegsByConnIdx.set(idx, list);
    }

    const newAutoSegsByConnIdx = new Map<number, TraceSegment[]>();
    for (const tr of nextAuto.traces) {
      const m = tr.id.match(/^tr-(\d+)(?:-(?:a|b))?$/);
      if (!m) continue;
      const idx = Number(m[1]);
      const list = newAutoSegsByConnIdx.get(idx) ?? [];
      list.push(tr);
      newAutoSegsByConnIdx.set(idx, list);
    }

    const isOldConnDeleted = (oldIdx: number) => {
      if (deletedTraceIds.has(`tr-${oldIdx}`)) return true;
      const autoHasSplit = autoRouted.traces.some((t) => t.id === `tr-${oldIdx}-a`);
      if (
        autoHasSplit &&
        deletedTraceIds.has(`tr-${oldIdx}-a`) &&
        deletedTraceIds.has(`tr-${oldIdx}-b`)
      ) {
        return true;
      }
      return false;
    };

    const oldConnByKey = new Map<string, number>();
    autoRouted.connections.forEach((c, idx) => {
      oldConnByKey.set(connKey(c), idx);
    });

    const nextEditedTraces: Record<string, TraceSegment> = {};
    const nextDeletedTraceIds = new Set<string>();
    const baseCustomTraces: TraceSegment[] = options?.stripAutoJumpers
      ? customTraces.filter((t) => !t.id.startsWith('custom-jmp-'))
      : [...customTraces];
    const nextCustomTraces: TraceSegment[] = syncCustomTracesAfterComponentChange(
      baseCustomTraces,
      placed,
      nextPlaced
    );

    const matchedOldIdxs = new Set<number>();
    const matchedNewIdxs = new Set<number>();
    const preservedObstacles: TraceSegment[] = [];

    nextAuto.connections.forEach((newConn, newIdx) => {
      if (
        options?.onlyLockedEndpoints &&
        (!lockedUids.has(newConn.fromUid) || !lockedUids.has(newConn.toUid))
      ) {
        return;
      }
      const oldIdx = oldConnByKey.get(connKey(newConn));
      if (oldIdx === undefined) return;

      matchedOldIdxs.add(oldIdx);
      matchedNewIdxs.add(newIdx);

      const newSegs = newAutoSegsByConnIdx.get(newIdx) ?? [];
      if (isOldConnDeleted(oldIdx)) {
        if (newSegs.length > 0) {
          for (const ns of newSegs) nextDeletedTraceIds.add(ns.id);
        } else {
          nextDeletedTraceIds.add(`tr-${newIdx}`);
        }
        return;
      }

      const prevSegs = prevSegsByConnIdx.get(oldIdx) ?? [];
      if (prevSegs.length === 1 && newSegs.length === 1) {
        const prev = prevSegs[0];
        const curr = newSegs[0];
        if (!tracesEqual(prev, curr) || Boolean(editedTraces[prev.id])) {
          nextEditedTraces[curr.id] = { ...prev, id: curr.id };
        }
        preservedObstacles.push({ ...prev, id: curr.id });
      } else if (prevSegs.length === 1 && newSegs.length === 2) {
        nextEditedTraces[`tr-${newIdx}-a`] = { ...prevSegs[0], id: `tr-${newIdx}-a` };
        nextDeletedTraceIds.add(`tr-${newIdx}-b`);
        preservedObstacles.push({ ...prevSegs[0], id: `tr-${newIdx}-a` });
      } else if (prevSegs.length === 2 && newSegs.length === 2) {
        nextEditedTraces[`tr-${newIdx}-a`] = { ...prevSegs[0], id: `tr-${newIdx}-a` };
        nextEditedTraces[`tr-${newIdx}-b`] = { ...prevSegs[1], id: `tr-${newIdx}-b` };
        preservedObstacles.push(prevSegs[0], prevSegs[1]);
      } else if (prevSegs.length === 2 && newSegs.length === 1) {
        nextEditedTraces[`tr-${newIdx}`] = { ...prevSegs[0], id: `tr-${newIdx}` };
        nextCustomTraces.push({
          ...prevSegs[1],
          id: `custom-pres-${Date.now().toString(36)}-${newIdx}`,
        });
        preservedObstacles.push(prevSegs[0], prevSegs[1]);
      }
    });

    // If adding a new component split an existing MST rail edge (A--B -> A--New & New--B),
    // keep the original (A--B) trace intact and suppress the longer half-edge.
    if (options?.newCompUid) {
      const newUid = options.newCompUid;
      autoRouted.connections.forEach((oldConn, oldIdx) => {
        if (matchedOldIdxs.has(oldIdx)) return;
        if (!nextPlacedUids.has(oldConn.fromUid) || !nextPlacedUids.has(oldConn.toUid)) return;
        if (isOldConnDeleted(oldIdx)) return;
        const prevSegs = prevSegsByConnIdx.get(oldIdx) ?? [];
        if (prevSegs.length === 0) return;

        const epA = endpointKey(oldConn.fromUid, oldConn.fromPinId);
        const epB = endpointKey(oldConn.toUid, oldConn.toPinId);

        let matchAIdx: number | undefined;
        let matchBIdx: number | undefined;
        nextAuto.connections.forEach((nc, nIdx) => {
          if (matchedNewIdxs.has(nIdx) || nc.netName !== oldConn.netName) return;
          const nEp1 = endpointKey(nc.fromUid, nc.fromPinId);
          const nEp2 = endpointKey(nc.toUid, nc.toPinId);
          const involvesNew = nc.fromUid === newUid || nc.toUid === newUid;
          if (!involvesNew) return;
          if (nEp1 === epA || nEp2 === epA) matchAIdx = nIdx;
          if (nEp1 === epB || nEp2 === epB) matchBIdx = nIdx;
        });

        if (matchAIdx !== undefined && matchBIdx !== undefined && matchAIdx !== matchBIdx) {
          prevSegs.forEach((ps, pIdx) => {
            const preserved: TraceSegment = {
              ...ps,
              id: `custom-pres-${oldIdx}-${pIdx}-${Date.now().toString(36).slice(-3)}`,
            };
            nextCustomTraces.push(preserved);
            preservedObstacles.push(preserved);
          });

          const segsA = newAutoSegsByConnIdx.get(matchAIdx) ?? [];
          const segsB = newAutoSegsByConnIdx.get(matchBIdx) ?? [];
          const lenA = segsA.reduce((acc, s) => acc + traceLength(s), 0);
          const lenB = segsB.reduce((acc, s) => acc + traceLength(s), 0);
          const suppressIdx = lenA <= lenB ? matchBIdx : matchAIdx;
          const suppressSegs = lenA <= lenB ? segsB : segsA;
          matchedNewIdxs.add(suppressIdx);
          if (suppressSegs.length > 0) {
            for (const ss of suppressSegs) nextDeletedTraceIds.add(ss.id);
          } else {
            nextDeletedTraceIds.add(`tr-${suppressIdx}`);
          }
        }
      });
    }

    // Route newly added / unmatched traces around all preserved existing & custom traces
    const newTracesToRoute: TraceSegment[] = [];
    nextAuto.connections.forEach((_, newIdx) => {
      if (matchedNewIdxs.has(newIdx)) return;
      const segs = newAutoSegsByConnIdx.get(newIdx) ?? [];
      for (const s of segs) {
        if (!nextDeletedTraceIds.has(s.id)) {
          newTracesToRoute.push(s);
        }
      }
    });

    if (newTracesToRoute.length > 0) {
      const rerouted = reRouteTracesAroundObstacles(
        newTracesToRoute,
        [...preservedObstacles, ...nextCustomTraces],
        nextPlaced,
        nextConfig
      );
      for (const rTr of rerouted) {
        const origAuto = nextAuto.traces.find((t) => t.id === rTr.id);
        if (!origAuto || !tracesEqual(rTr, origAuto)) {
          nextEditedTraces[rTr.id] = rTr;
        }
      }
    }

    setEditedTraces(nextEditedTraces);
    setDeletedTraceIds(nextDeletedTraceIds);
    setCustomTraces(nextCustomTraces);
  };

  const handleAddComponent = (defId: string) => {
    const placement = placeNewComponentOnBoard(
      placed,
      defId,
      config.widthMm,
      config.heightMm,
      routed.traces
    );
    if (!placement) return;

    pushSnapshot();
    const nextConfig: BoardConfig =
      placement.boardWidthMm !== config.widthMm || placement.boardHeightMm !== config.heightMm
        ? {
            ...config,
            widthMm: placement.boardWidthMm,
            heightMm: placement.boardHeightMm,
          }
        : config;

    if (nextConfig !== config) {
      setConfig(nextConfig);
    }

    const nextPlaced = [...placed, placement.component];
    setPlaced(nextPlaced);
    preserveTracesAfterPlacedChange(nextPlaced, nextConfig, {
      newCompUid: placement.component.uid,
    });
    setSelectedUid(placement.component.uid);
    setSelectedTraceId(null);
    setSelectedTextId(null);
  };

  const handleRemoveComponent = (uid: string) => {
    pushSnapshot();
    const targetComp = placed.find((p) => p.uid === uid);
    const targetDef = targetComp ? CATALOG_MAP[targetComp.defId] : undefined;
    const nextPlaced = placed.filter((p) => p.uid !== uid);
    setPlaced(nextPlaced);
    preserveTracesAfterPlacedChange(nextPlaced, config, {
      stripAutoJumpers: targetDef?.category === 'jumper',
    });
    if (selectedUid === uid) setSelectedUid(null);
  };

  const handleMoveComponent = (uid: string, xMm: number, yMm: number) => {
    const prevPlaced = latestSnapshotRef.current.placed;
    const target = prevPlaced.find((p) => p.uid === uid);
    if (!target || target.locked) return;
    const nextPlaced = prevPlaced.map((p) =>
      p.uid === uid && !p.locked ? { ...p, xMm, yMm } : p
    );
    latestSnapshotRef.current = {
      ...latestSnapshotRef.current,
      placed: nextPlaced,
    };
    setPlaced(nextPlaced);
    setCustomTraces((prev) =>
      syncCustomTracesAfterComponentChange(prev, prevPlaced, nextPlaced)
    );
    // Clear edited trace overrides attached to the moved component so auto-traces stay snapped to its pads
    setEditedTraces((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const next = { ...prev };
      autoRouted.connections.forEach((conn, idx) => {
        if (conn.fromUid === uid || conn.toUid === uid) {
          delete next[`tr-${idx}`];
          delete next[`tr-${idx}-a`];
          delete next[`tr-${idx}-b`];
        }
      });
      return next;
    });
  };

  const handleRotateComponent = (uid: string) => {
    const prevPlaced = latestSnapshotRef.current.placed;
    const target = prevPlaced.find((p) => p.uid === uid);
    if (!target) return;
    if (target.locked) {
      setFixNotice(
        `${target.designator} sedang terkunci. Buka kunci terlebih dahulu untuk memutar.`
      );
      return;
    }
    pushSnapshot();
    const nextPlaced = prevPlaced.map((p) =>
      p.uid === uid && !p.locked
        ? { ...p, rotation: ((p.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
        : p
    );
    latestSnapshotRef.current = {
      ...latestSnapshotRef.current,
      placed: nextPlaced,
    };
    setPlaced(nextPlaced);
    setCustomTraces((prev) =>
      syncCustomTracesAfterComponentChange(prev, prevPlaced, nextPlaced)
    );
    setEditedTraces((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const next = { ...prev };
      autoRouted.connections.forEach((conn, idx) => {
        if (conn.fromUid === uid || conn.toUid === uid) {
          delete next[`tr-${idx}`];
          delete next[`tr-${idx}-a`];
          delete next[`tr-${idx}-b`];
        }
      });
      return next;
    });
  };

  const handleToggleLockComponent = useCallback(
    (uid: string) => {
      const target = placed.find((p) => p.uid === uid);
      if (!target) return;
      pushSnapshot();
      const nextLocked = !target.locked;
      setPlaced((prev) =>
        prev.map((p) =>
          p.uid === uid ? { ...p, locked: nextLocked ? true : undefined } : p
        )
      );
      setFixNotice(
        nextLocked
          ? `Posisi ${target.designator} dikunci agar tidak bergeser.`
          : `Kunci posisi ${target.designator} dibuka.`
      );
    },
    [placed, pushSnapshot]
  );

  const handleToggleLockAll = (lockAll: boolean) => {
    if (placed.length === 0) return;
    pushSnapshot();
    setPlaced((prev) =>
      prev.map((p) => ({ ...p, locked: lockAll ? true : undefined }))
    );
    setFixNotice(
      lockAll
        ? `Semua ${placed.length} komponen dikunci posisinya.`
        : 'Semua kunci posisi komponen dibuka.'
    );
  };

  const handleAutoArrange = () => {
    const keptPlaced = placed.filter((p) => !p.uid.startsWith('jumper-auto-'));
    if (keptPlaced.length > 0 && keptPlaced.every((p) => p.locked)) {
      setFixNotice(
        'Semua komponen sedang terkunci. Buka kunci komponen yang ingin disusun ulang.'
      );
      return;
    }
    pushSnapshot();
    const nextPlaced = arrangeUnlockedComponents(
      keptPlaced,
      config.widthMm,
      config.heightMm
    );
    setPlaced(nextPlaced);
    preserveTracesAfterPlacedChange(nextPlaced, config, {
      stripAutoJumpers: true,
      onlyLockedEndpoints: true,
    });
    setSelectedTraceId(null);
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = PROJECT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    pushSnapshot();
    setConfig((prev) => ({
      ...prev,
      projectName: preset.name.replace(/[^a-zA-Z0-9]+/g, '_'),
      widthMm: preset.boardWidthMm,
      heightMm: preset.boardHeightMm,
    }));
    setPlaced(
      autoPlaceComponents(
        preset.componentIds,
        preset.boardWidthMm,
        preset.boardHeightMm
      )
    );
    setBoardTexts([]);
    resetTraceEdits();
    setSelectedUid(null);
    setSelectedTextId(null);
  };

  const handleAnalyzeSketchAndBuild = (code: string) => {
    pushSnapshot();
    const res = parseArduinoSketch(code);
    setExtractedPins(res.extractedPins);
    setDetectedLibs(res.detectedLibraries);

    const isWideBoard = res.mcuId === 'arduino-uno';
    const neededW = isWideBoard
      ? Math.max(122, res.componentIds.length > 6 ? 132 : 122)
      : res.componentIds.length > 7
      ? 115
      : 98;
    const neededH = isWideBoard
      ? Math.max(86, res.componentIds.length > 6 ? 94 : 86)
      : res.componentIds.length > 7
      ? 82
      : 74;

    setConfig((prev) => ({
      ...prev,
      widthMm: neededW,
      heightMm: neededH,
    }));

    const nextPlaced = autoPlaceComponents(
      res.componentIds,
      neededW,
      neededH,
      res.pinOverridesList
    );
    setPlaced(nextPlaced);
    setBoardTexts([]);
    resetTraceEdits();
    setSelectedUid(null);
    setSelectedTextId(null);
    setViewMode('pcb');
  };

  const handleGenerateSketchFromPcb = () => {
    const generated = generateSketchFromBoard(routed.placed, routed.connections);
    setSketchCode(generated);
  };

  const handleNewBoard = () => {
    pushSnapshot();
    setPlaced([]);
    setBoardTexts([]);
    setSelectedUid(null);
    setSelectedTextId(null);
    resetTraceEdits();
    setExtractedPins([]);
    setDetectedLibs([]);
    setActiveProject(null);
    setConfig((prev) => ({
      ...prev,
      projectName: 'New_PCB_Project',
      widthMm: 90,
      heightMm: 70,
    }));
    setViewMode('pcb');
  };

  const handleImportMermaid = (mermaidText: string) => {
    const res = parseMermaidToPcb(mermaidText, config.widthMm, config.heightMm);
    if (res.placed.length === 0) {
      throw new Error(
        'Tidak ada komponen yang dikenali dari script Mermaid. Sertakan nama komponen seperti ESP32, Relay, DHT22, OLED, Button, LED, atau Terminal.'
      );
    }
    pushSnapshot();
    setConfig((prev) => ({
      ...prev,
      widthMm: res.boardWidthMm ?? prev.widthMm,
      heightMm: res.boardHeightMm ?? prev.heightMm,
    }));
    setPlaced(res.placed);
    setBoardTexts([]);
    resetTraceEdits();
    setSelectedUid(null);
    setSelectedTextId(null);
    setViewMode('pcb');
  };

  const handleImportJson = (jsonText: string) => {
    const res = parseJsonToPcb(jsonText, config.widthMm, config.heightMm);
    pushSnapshot();
    setConfig((prev) => ({
      ...prev,
      projectName: res.projectName || prev.projectName,
      widthMm: res.boardWidthMm ?? prev.widthMm,
      heightMm: res.boardHeightMm ?? prev.heightMm,
      copperMode: res.copperMode ?? prev.copperMode,
    }));
    setPlaced(res.placed);
    setBoardTexts([]);
    resetTraceEdits();
    setSelectedUid(null);
    setSelectedTextId(null);
    setViewMode('pcb');
  };

  const isPowerNetType = (netType?: NetConnection['netType']) =>
    netType === 'power_12v' ||
    netType === 'power_5v' ||
    netType === 'power_3v3' ||
    netType === 'gnd';

  const handleAddCustomTrace = (
    points: PointMm[],
    layer: 'F.Cu' | 'B.Cu',
    netName?: string,
    netType?: NetConnection['netType'],
    anchors?: { startAnchor?: TracePinAnchor; endAnchor?: TracePinAnchor }
  ) => {
    if (points.length < 2) return;
    pushSnapshot();
    const effectiveLayer: 'F.Cu' | 'B.Cu' =
      config.copperMode === '1-layer' ? 'B.Cu' : layer;
    const effectiveNetType = netType || 'signal';
    const powerW = config.powerTraceWidthMm ?? Math.max(config.traceWidthMm, 0.8);
    const widthMm = isPowerNetType(effectiveNetType) ? powerW : config.traceWidthMm;
    const id = `custom-tr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const newTrace: TraceSegment = {
      id,
      netName: netName || `MANUAL_${customTraces.length + 1}`,
      netType: effectiveNetType,
      layer: effectiveLayer,
      widthMm,
      points,
      ...(anchors?.startAnchor ? { startAnchor: anchors.startAnchor } : {}),
      ...(anchors?.endAnchor ? { endAnchor: anchors.endAnchor } : {}),
    };
    setCustomTraces((prev) => [...prev, newTrace]);
    setSelectedTraceId(id);
    setSelectedUid(null);
  };

  const handleApplyTraceWidthsToAll = () => {
    pushSnapshot();
    const sigW = Number(Math.max(0.15, Math.min(5.0, config.traceWidthMm)).toFixed(2));
    const pwrW = Number(
      Math.max(0.15, Math.min(5.0, config.powerTraceWidthMm ?? Math.max(sigW, 0.8))).toFixed(2)
    );
    setEditedTraces((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const next: Record<string, TraceSegment> = {};
      for (const [k, tr] of Object.entries(prev)) {
        next[k] = {
          ...tr,
          widthMm: isPowerNetType(tr.netType) ? pwrW : sigW,
        };
      }
      return next;
    });
    setCustomTraces((prev) =>
      prev.map((tr) => ({
        ...tr,
        widthMm: isPowerNetType(tr.netType) ? pwrW : sigW,
      }))
    );
    setFixNotice(`Ketebalan jalur diterapkan ke semua jalur (Sinyal ${sigW}mm · Daya ${pwrW}mm).`);
  };

  const mergeTracePatch = (t: TraceSegment, patch: Partial<TraceSegment>): TraceSegment => {
    const next: TraceSegment = { ...t, ...patch };
    if ('startAnchor' in patch && !patch.startAnchor) {
      delete next.startAnchor;
    }
    if ('endAnchor' in patch && !patch.endAnchor) {
      delete next.endAnchor;
    }
    return next;
  };

  const handleUpdateTrace = (
    traceId: string,
    patch: Partial<TraceSegment>
  ) => {
    if (!isDraggingRef.current) {
      pushSnapshot();
    }
    if (traceId.startsWith('custom-')) {
      setCustomTraces((prev) =>
        prev.map((t) => (t.id === traceId ? mergeTracePatch(t, patch) : t))
      );
      return;
    }
    const baseTrace =
      editedTraces[traceId] ?? autoRouted.traces.find((t) => t.id === traceId);
    if (!baseTrace) return;
    setEditedTraces((prev) => ({
      ...prev,
      [traceId]: mergeTracePatch(baseTrace, patch),
    }));
  };

  const handleDeleteTrace = (traceId: string) => {
    pushSnapshot();
    if (traceId.startsWith('custom-')) {
      setCustomTraces((prev) => prev.filter((t) => t.id !== traceId));
    } else {
      setDeletedTraceIds((prev) => {
        const next = new Set(prev);
        next.add(traceId);
        return next;
      });
      setEditedTraces((prev) => {
        if (!(traceId in prev)) return prev;
        const next = { ...prev };
        delete next[traceId];
        return next;
      });
    }
    if (selectedTraceId === traceId) setSelectedTraceId(null);
  };

  const handleFixTraceConflicts = () => {
    if (conflicts.length === 0) {
      setFixNotice('Semua jalur PCB sudah bebas persinggungan.');
      return;
    }
    pushSnapshot();

    const res = resolveTraceConflicts(
      routed.traces,
      routed.vias,
      routed.placed,
      config
    );

    const nextCustom: TraceSegment[] = [];
    const nextEdited: Record<string, TraceSegment> = { ...editedTraces };

    for (const tr of res.traces) {
      if (tr.id.startsWith('custom-')) {
        nextCustom.push(tr);
      } else {
        const orig = autoRouted.traces.find((a) => a.id === tr.id);
        const changed =
          !orig ||
          orig.layer !== tr.layer ||
          orig.points.length !== tr.points.length ||
          orig.points.some(
            (p, idx) =>
              Math.abs(p.x - tr.points[idx].x) > 0.01 ||
              Math.abs(p.y - tr.points[idx].y) > 0.01
          );
        if (changed) {
          nextEdited[tr.id] = tr;
        }
      }
    }

    if (res.addedJumpersCount > 0) {
      setPlaced(res.placed);
    }
    setCustomTraces(nextCustom);
    setEditedTraces(nextEdited);

    const jumperMsg =
      res.addedJumpersCount > 0
        ? ` (ditambahkan ${res.addedJumpersCount} Jumper J)`
        : '';

    if (res.remainingConflicts.length === 0) {
      setFixNotice(
        `Berhasil memperbaiki ${conflicts.length} titik persinggungan secara otomatis${jumperMsg}.`
      );
    } else {
      setFixNotice(
        `${Math.max(0, conflicts.length - res.remainingConflicts.length)} diperbaiki${jumperMsg}, ${res.remainingConflicts.length} tersisa (aktifkan Dual Layer atau tambah Jumper J manual).`
      );
    }
  };

  const handleJumpToView = (view: ViewMode, subTab?: 'mermaid' | 'json') => {
    if (subTab) setDiagramSubTab(subTab);
    setViewMode(view);
  };

  const handleExportGerber = async () => {
    if (routed.placed.length === 0) return;
    setIsExporting(true);
    try {
      await exportGerberZip(routed, config);
    } finally {
      setIsExporting(false);
    }
  };

  const selectedComp = placed.find((p) => p.uid === selectedUid) ?? null;
  const selectedDef = selectedComp ? resolveComponentDef(selectedComp) ?? null : null;
  const selectedTrace = routed.traces.find((t) => t.id === selectedTraceId) ?? null;
  const selectedBoardText = boardTexts.find((t) => t.id === selectedTextId) ?? null;
  const activeMcu = placed.find((p) => resolveComponentDef(p)?.category === 'mcu');
  const activeMcuDef = activeMcu ? resolveComponentDef(activeMcu) ?? null : null;

  const handleChangeScenario = (patch: Partial<SimulationScenario>) => {
    setSimScenario((prev) => ({ ...prev, ...patch }));
    setAiSimResult(null);
  };

  const handleRunAiRouteValidation = async () => {
    if (routed.placed.length === 0) return;
    setIsValidatingRoute(true);
    setAiError(null);
    try {
      const result = await requestAiRouteValidation(routed, config, conflicts);
      setAiRouteResult(result);
      setFixNotice(
        `AI Routing selesai: Skor ${result.routingScore}/100 (${result.overallStatus}).`
      );
      setViewMode('sim');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menjalankan AI Routing & Validasi.';
      setAiError(msg);
      setViewMode('sim');
    } finally {
      setIsValidatingRoute(false);
    }
  };

  const handleApplyAiRouting = () => {
    if (!aiRouteResult) return;
    pushSnapshot();
    const { nextPlaced, nextConfig, appliedMoves, appliedPins } =
      applyAiRoutingSuggestions(placed, config, aiRouteResult);
    const rerouted = routePcb(nextPlaced, nextConfig);
    const nextConflicts = detectTraceConflicts(
      rerouted.traces,
      rerouted.placed,
      nextConfig
    );
    let finalPlaced = nextPlaced;
    let nextCustom: TraceSegment[] = [];
    if (nextConflicts.length > 0) {
      const resolved = resolveTraceConflicts(
        rerouted.traces,
        rerouted.vias,
        rerouted.placed,
        nextConfig
      );
      finalPlaced = resolved.placed;
      nextCustom = resolved.traces.filter((t) => t.id.startsWith('custom-'));
    }
    setPlaced(finalPlaced);
    setConfig(nextConfig);
    setEditedTraces({});
    setDeletedTraceIds(new Set());
    setCustomTraces(nextCustom);
    setFixNotice(
      `Optimasi AI diterapkan: ${appliedPins} pin di-remap, ${appliedMoves} posisi dioptimalkan, layer ${nextConfig.copperMode}.`
    );
    setViewMode('pcb');
  };

  const handleRunAiSimulation = async () => {
    if (routed.placed.length === 0) return;
    setIsSimulating(true);
    setAiError(null);
    try {
      const result = await requestAiPowerSimulation(routed, config, simScenario);
      setAiSimResult(result);
      setSimActive(true);
      setFixNotice(
        `Simulasi tegangan AI selesai: ${result.verdict} (${result.totalCurrentMa} mA).`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menjalankan Simulasi Tegangan AI.';
      setAiError(msg);
    } finally {
      setIsSimulating(false);
    }
  };

  const handlePinOverrideChange = (compUid: string, pinId: string, mcuPinStr: string) => {
    pushSnapshot();
    const nextPlaced = placed.map((c) => {
      if (c.uid !== compUid) return c;
      const nextOverrides = { ...(c.pinOverrides || {}) };
      if (!mcuPinStr) {
        delete nextOverrides[pinId];
      } else {
        nextOverrides[pinId] = mcuPinStr;
      }
      return { ...c, pinOverrides: nextOverrides };
    });
    setPlaced(nextPlaced);
    preserveTracesAfterPlacedChange(nextPlaced, config);
  };

  const handleChangePinCount = (compUid: string, requestedCount: number) => {
    const target = placed.find((p) => p.uid === compUid);
    const baseDef = target ? CATALOG_MAP[target.defId] : undefined;
    if (!target || !baseDef?.configurablePins) return;
    const clampedCount = clampConfigurablePinCount(baseDef.configurablePins, requestedCount);
    const nextDef = buildConfiguredComponentDef(baseDef, clampedCount);
    const validPinIds = new Set(nextDef.pins.map((p) => p.id));

    pushSnapshot();
    const isRot90 = target.rotation === 90 || target.rotation === 270;
    const nextW = isRot90 ? nextDef.heightMm : nextDef.widthMm;
    const nextH = isRot90 ? nextDef.widthMm : nextDef.heightMm;

    const nextConfig: BoardConfig =
      nextH + 10 > config.heightMm || nextW + 10 > config.widthMm
        ? {
            ...config,
            widthMm: Math.max(config.widthMm, Math.ceil(nextW + 16)),
            heightMm: Math.max(config.heightMm, Math.ceil(nextH + 16)),
          }
        : config;

    if (nextConfig !== config) {
      setConfig(nextConfig);
    }

    const nextPlaced = placed.map((c) => {
      if (c.uid !== compUid) return c;
      const cleanedOverrides: Record<string, string> = {};
      if (c.pinOverrides) {
        for (const [k, v] of Object.entries(c.pinOverrides)) {
          if (validPinIds.has(k)) cleanedOverrides[k] = v;
        }
      }
      const maxX = Math.max(2, nextConfig.widthMm - nextW - 2);
      const maxY = Math.max(2, nextConfig.heightMm - nextH - 2);
      return {
        ...c,
        customPinCount: clampedCount,
        label: nextDef.shortName,
        xMm: c.locked ? c.xMm : Math.min(c.xMm, maxX),
        yMm: c.locked ? c.yMm : Math.min(c.yMm, maxY),
        pinOverrides:
          Object.keys(cleanedOverrides).length > 0 ? cleanedOverrides : undefined,
      };
    });
    setPlaced(nextPlaced);
    preserveTracesAfterPlacedChange(nextPlaced, nextConfig);
  };

  const handleUpdateComponentTag = (compUid: string, rawTag: string) => {
    if (!isDraggingRef.current) {
      pushSnapshot();
    }
    const clean = rawTag.slice(0, 40);
    setPlaced((prev) =>
      prev.map((c) =>
        c.uid === compUid
          ? { ...c, customTag: clean.trim().length > 0 ? clean : undefined }
          : c
      )
    );
  };

  const handleAddBoardText = (xMm: number, yMm: number, rawText: string) => {
    const clean = rawText.trim().slice(0, 60);
    if (!clean) return;
    pushSnapshot();
    const id = `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const nextItem: BoardTextAnnotation = {
      id,
      text: clean,
      xMm,
      yMm,
      fontSizeMm: 2.4,
      rotation: 0,
      color: 'white',
    };
    setBoardTexts((prev) => [...prev.slice(0, 99), nextItem]);
    setSelectedTextId(id);
    setSelectedUid(null);
    setSelectedTraceId(null);
    setFixNotice(`Teks "${clean}" ditambahkan ke PCB.`);
  };

  const handleUpdateBoardText = (id: string, patch: Partial<BoardTextAnnotation>) => {
    if (!isDraggingRef.current) {
      pushSnapshot();
    }
    setBoardTexts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t))
    );
  };

  const handleDeleteBoardText = (id: string) => {
    pushSnapshot();
    setBoardTexts((prev) => prev.filter((t) => t.id !== id));
    if (selectedTextId === id) setSelectedTextId(null);
  };

  const buildDraftInput = useCallback(
    (overrideName?: string): ProjectDraftInput => {
      const cleanName =
        (overrideName ?? config.projectName).trim().slice(0, 120) || 'Proyek_PCB_Baru';
      return {
        name: cleanName,
        config: {
          ...config,
          projectName: cleanName,
        },
        placed,
        editedTraces,
        deletedTraceIds: Array.from(deletedTraceIds),
        customTraces,
        customVias,
        boardTexts,
        sketchCode,
        simScenario,
        traceCount: routed.traces.length,
      };
    },
    [
      config,
      placed,
      editedTraces,
      deletedTraceIds,
      customTraces,
      customVias,
      boardTexts,
      sketchCode,
      simScenario,
      routed.traces.length,
    ]
  );

  const openProjectModal = (tab: 'save' | 'load') => {
    setStorageNotice(null);
    setStorageError(null);
    setProjectModalTab(tab);
    setLocalProjects(listLocalProjects());
    setIsProjectModalOpen(true);
  };

  const handleSignInGoogle = async () => {
    setStorageError(null);
    setStorageNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setStorageNotice('Berhasil masuk dengan akun Google.');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setStorageNotice('Login Google dibatalkan.');
        return;
      }
      setStorageError(
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.'
      );
    }
  };

  const handleSignOutGoogle = async () => {
    setStorageError(null);
    setStorageNotice(null);
    try {
      await signOut(auth);
      setCloudProjects([]);
      setStorageNotice('Anda telah keluar dari akun Google.');
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Gagal keluar dari akun.');
    }
  };

  const handleSaveLocalProject = (name: string, asNew = false) => {
    setStorageError(null);
    setStorageNotice(null);
    setIsSavingLocal(true);
    try {
      const draft = buildDraftInput(name);
      const existingId =
        !asNew && activeProject?.source === 'local' ? activeProject.id : undefined;
      const saved = saveLocalProject(draft, existingId);
      setLocalProjects(listLocalProjects());
      setActiveProject(saved);
      setConfig((prev) => ({ ...prev, projectName: saved.name }));
      setStorageNotice(`Proyek "${saved.name}" tersimpan di penyimpanan Lokal browser.`);
      setFixNotice(`Tersimpan Lokal: ${saved.name}`);
    } catch (err) {
      setStorageError(
        err instanceof Error ? err.message : 'Gagal menyimpan ke penyimpanan lokal browser.'
      );
    } finally {
      setIsSavingLocal(false);
    }
  };

  const handleSaveCloudProject = async (name: string, asNew = false) => {
    setStorageError(null);
    setStorageNotice(null);
    if (!auth.currentUser) {
      try {
        await signInWithPopup(auth, googleProvider);
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          setStorageNotice('Masuk Google dibatalkan. Anda tetap bisa menyimpan ke Lokal.');
          return;
        }
        setStorageError(
          err instanceof Error ? err.message : 'Gagal masuk Google untuk Cloud Save.'
        );
        return;
      }
    }

    setIsSavingCloud(true);
    try {
      const draft = buildDraftInput(name);
      const targetExisting =
        !asNew && activeProject?.source === 'cloud' ? activeProject : null;
      const saved = await saveCloudProject(draft, targetExisting);
      setCloudProjects((prev) => [
        saved,
        ...prev.filter((p) => p.id !== saved.id),
      ]);
      setActiveProject(saved);
      setConfig((prev) => ({ ...prev, projectName: saved.name }));
      setStorageNotice(
        targetExisting
          ? `Proyek "${saved.name}" diperbarui di Cloud.`
          : `Proyek "${saved.name}" berhasil disimpan ke Cloud.`
      );
      setFixNotice(`Tersimpan Cloud: ${saved.name}`);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setStorageError(
          'Kuota harian Firestore telah tercapai. Silakan simpan ke Lokal atau unduh file .tfpcb.json.'
        );
      } else {
        setStorageError(
          err instanceof Error ? err.message : 'Gagal menyimpan proyek ke Cloud.'
        );
      }
    } finally {
      setIsSavingCloud(false);
    }
  };

  const handleDownloadProjectFile = (name: string) => {
    setStorageError(null);
    const draft = buildDraftInput(name);
    exportProjectJsonFile(draft);
    setStorageNotice(`File "${draft.name}.tfpcb.json" berhasil diunduh.`);
  };

  const handleLoadProject = (proj: SavedPcbProject, markAsActive = true) => {
    pushSnapshot();
    setConfig(proj.config);
    setPlaced(proj.placed);
    setEditedTraces(proj.editedTraces || {});
    setDeletedTraceIds(new Set(proj.deletedTraceIds || []));
    setCustomTraces(proj.customTraces || []);
    setCustomVias(proj.customVias || []);
    setBoardTexts(proj.boardTexts || []);
    if (proj.sketchCode) {
      setSketchCode(proj.sketchCode);
    }
    if (proj.simScenario) {
      setSimScenario(proj.simScenario);
    }
    setSelectedUid(null);
    setSelectedTraceId(null);
    setSelectedTextId(null);
    setAiSimResult(null);
    setAiRouteResult(null);
    setActiveProject(markAsActive ? proj : null);
    setIsProjectModalOpen(false);
    setFixNotice(`Proyek "${proj.name}" berhasil dimuat.`);
  };

  const handleImportProjectFile = async (file: File) => {
    setStorageError(null);
    setStorageNotice(null);
    try {
      const text = await file.text();
      const parsed = parseProjectJsonFile(text);
      handleLoadProject(parsed, false);
    } catch (err) {
      setStorageError(
        err instanceof Error ? err.message : 'Gagal membaca file proyek.'
      );
    }
  };

  const handleDeleteSavedProject = async (proj: SavedPcbProject) => {
    setStorageError(null);
    setStorageNotice(null);
    try {
      if (proj.source === 'local') {
        const next = deleteLocalProject(proj.id);
        setLocalProjects(next);
      } else {
        await deleteCloudProject(proj.id);
        setCloudProjects((prev) => prev.filter((p) => p.id !== proj.id));
      }
      if (activeProject?.id === proj.id && activeProject?.source === proj.source) {
        setActiveProject(null);
      }
      setStorageNotice(`Proyek "${proj.name}" telah dihapus.`);
    } catch (err) {
      setStorageError(
        err instanceof Error ? err.message : 'Gagal menghapus proyek.'
      );
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0B0E14] text-slate-100">
      {/* Top Bar Contract: 3 Zones separated by gap-6 */}
      <header className="no-print flex items-center justify-between gap-4 lg:gap-6 px-4 lg:px-5 h-13 border-b border-slate-800/90 bg-[#0D1119] shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <div className="text-base font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
          TraceForge PCB
        </div>

        {/* Zone 2: Clean single-line view navigation */}
        <nav className="flex items-center gap-4 lg:gap-5 overflow-x-auto no-scrollbar">
          {NAV_VIEWS.map((nav) => {
            const active = viewMode === nav.id;
            return (
              <button
                key={nav.id}
                onClick={() => {
                  setViewMode(nav.id);
                  if (workspaceMinimized) setWorkspaceMinimized(false);
                }}
                className={`py-3.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-cyan-400 text-cyan-300'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {nav.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Grouped Actions — History | Project | Export */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-slate-900/90 border border-slate-800 rounded-md p-0.5">
            <button
              onClick={handleUndo}
              disabled={past.length === 0}
              title="Undo (Ctrl+Z)"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded text-slate-200 hover:bg-slate-800 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Undo</span>
            </button>
            <button
              onClick={handleRedo}
              disabled={future.length === 0}
              title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded text-slate-200 hover:bg-slate-800 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Redo</span>
            </button>
          </div>

          <span className="w-px h-5 bg-slate-800 mx-0.5" aria-hidden="true" />

          <button
            onClick={() => openProjectModal('save')}
            title="Simpan proyek ke Lokal atau Cloud"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800/90 hover:bg-slate-700 text-emerald-300 border border-emerald-500/35 transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Simpan</span>
          </button>
          <button
            onClick={() => openProjectModal('load')}
            title="Buka & lanjutkan proyek tersimpan (Lokal / Cloud)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800/90 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5 text-cyan-300" />
            <span className="hidden md:inline">Proyek</span>
          </button>
          <button
            onClick={handleNewBoard}
            title="Buat papan PCB kosong baru"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-800/90 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-cyan-300" />
            <span className="hidden sm:inline">New</span>
          </button>

          <span className="w-px h-5 bg-slate-800 mx-0.5" aria-hidden="true" />

          <button
            onClick={handleExportGerber}
            disabled={isExporting || routed.placed.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            {isExporting ? 'Membuat ZIP...' : 'Ekspor Gerber .ZIP'}
          </button>
        </div>
      </header>

      {/* Main 3-Column CAD Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Column: Component & Preset Library (Minimizable & Restorable) */}
        {leftPanelMinimized ? (
          <aside className="no-print w-10 flex flex-col items-center py-2.5 gap-3 border-r border-slate-800/80 bg-[#0D1119] shrink-0">
            <button
              type="button"
              onClick={() => setLeftPanelMinimized(false)}
              title="Restore Panel Katalog Komponen"
              className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 [writing-mode:vertical-rl] rotate-180 select-none">
              Katalog
            </span>
          </aside>
        ) : (
          <aside className="no-print w-[290px] xl:w-[310px] flex flex-col border-r border-slate-800/80 bg-[#0D1119] shrink-0">
            <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-800/80 bg-[#0A0E15] shrink-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Katalog Komponen
              </span>
              <button
                type="button"
                onClick={() => setLeftPanelMinimized(true)}
                title="Minimize Panel Katalog"
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Quick Presets */}
            <div className="p-3.5 border-b border-slate-800/80">
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Template Proyek Cepat
              </label>
            <select
              onChange={(e) => handleApplyPreset(e.target.value)}
              defaultValue={INITIAL_PRESET.id}
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-900 border border-slate-700/80 text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              {PROJECT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Search & Category / Mount Filter */}
          <div className="p-3 border-b border-slate-800/80 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari ESP32, resistor, elco, SMD, USB-C..."
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md bg-slate-900 border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  title="Bersihkan pencarian"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-100"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter kategori komponen"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | CatalogSectionId)
              }
              className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-900 border border-slate-800 text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="all">
                Semua Kategori ({COMPONENT_CATALOG.length})
              </option>
              {CATALOG_SECTIONS.map((sec) => {
                const count = COMPONENT_CATALOG.filter(
                  (c) => getCatalogSectionId(c) === sec.id
                ).length;
                return (
                  <option key={sec.id} value={sec.id}>
                    {sec.label} ({count})
                  </option>
                );
              })}
            </select>

            <div className="grid grid-cols-3 gap-1 bg-slate-900 border border-slate-800 rounded-md p-0.5">
              {(['all', 'THT', 'SMD'] as const).map((mt) => (
                <button
                  key={mt}
                  onClick={() => setMountFilter(mt)}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    mountFilter === mt
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mt === 'all' ? 'Semua' : mt === 'THT' ? 'THT' : 'SMD'}
                </button>
              ))}
            </div>
          </div>

          {/* Categorized Component Catalog List */}
          <div className="flex-1 overflow-y-auto">
            {groupedCatalog.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs text-slate-400">
                  Tidak ada komponen yang cocok dengan filter saat ini.
                </p>
                {(searchQuery || categoryFilter !== 'all' || mountFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('all');
                      setMountFilter('all');
                    }}
                    className="px-2.5 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
            ) : (
              groupedCatalog.map((group) => {
                const isCollapsed = collapsedSections.has(group.id);
                return (
                  <div key={group.id} className="border-b border-slate-800/70">
                    <button
                      type="button"
                      onClick={() => toggleSectionCollapse(group.id)}
                      className="sticky top-0 z-10 w-full flex items-center justify-between gap-2 px-3.5 py-2 bg-[#0A0E15] hover:bg-slate-900/90 border-b border-slate-800/80 text-left transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300 truncate">
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        )}
                        {group.label}
                      </span>
                      <span className="text-[11px] font-mono-tabular text-slate-500 shrink-0">
                        {group.items.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y divide-slate-800/50">
                        {group.items.map((item) => (
                          <div
                            key={item.id}
                            className="px-3.5 py-2.5 hover:bg-slate-900/50 transition-colors flex items-start justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-100 truncate">
                                {item.name}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-snug">
                                {item.description}
                              </div>
                              <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular text-slate-500 mt-1.5">
                                <span
                                  className={`px-1 py-px rounded border ${
                                    item.mountType === 'SMD'
                                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                      : 'bg-slate-800/80 border-slate-700/80 text-slate-300'
                                  }`}
                                >
                                  {item.mountType ?? 'THT'}
                                </span>
                                <span>{item.widthMm}×{item.heightMm}mm</span>
                                <span aria-hidden="true">·</span>
                                <span>{item.pins.length} Pin</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{item.voltage}</span>
                              </div>
                            </div>
                            <button
                              onClick={() => handleAddComponent(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 border border-slate-700/80 transition-colors shrink-0 whitespace-nowrap"
                            >
                              <Plus className="w-3 h-3" />
                              Tambah
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            </div>
          </aside>
        )}

        {/* Center Main Viewport (Minimizable, Maximizable & Restorable) */}
        <main className="flex-1 min-w-0 h-full flex flex-col overflow-hidden bg-[#080B10]">
          {workspaceMinimized ? (
            <div className="no-print flex-1 flex items-center justify-center p-6">
              <div className="max-w-md w-full rounded-xl border border-slate-800 bg-[#0D1119] p-5 shadow-2xl space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
                      Area Kerja Diminimalkan
                    </div>
                    <h2 className="text-sm font-semibold text-slate-100 truncate mt-0.5">
                      {config.projectName}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMinimized(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors shrink-0"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Restore
                  </button>
                </div>

                <div className="rounded-lg border border-slate-800/90 bg-slate-950/70 px-3.5 py-2.5 text-xs font-mono-tabular text-slate-300 flex items-center justify-between">
                  <span>
                    {config.widthMm}×{config.heightMm} mm · {config.copperMode}
                  </span>
                  <span>
                    {routed.placed.length} Komponen · {routed.traces.length} Jalur
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(['pcb', 'toner', 'wiring'] as const).map((targetView) => (
                    <button
                      key={targetView}
                      type="button"
                      onClick={() => {
                        setViewMode(targetView);
                        setWorkspaceMinimized(false);
                      }}
                      className="px-2.5 py-1 text-xs rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                    >
                      Buka {NAV_VIEWS.find((v) => v.id === targetView)?.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Workspace Window Control Bar */}
              <div className="no-print flex items-center justify-between gap-3 px-3.5 py-1.5 border-b border-slate-800/80 bg-[#0A0E15] shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 truncate">
                    Area Kerja · {NAV_VIEWS.find((v) => v.id === viewMode)?.label}
                  </span>
                  {leftPanelMinimized && (
                    <button
                      type="button"
                      onClick={() => setLeftPanelMinimized(false)}
                      title="Restore Panel Katalog Komponen"
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors whitespace-nowrap"
                    >
                      <PanelLeftOpen className="w-3 h-3" />
                      Restore Katalog
                    </button>
                  )}
                  {rightPanelMinimized && (
                    <button
                      type="button"
                      onClick={() => setRightPanelMinimized(false)}
                      title="Restore Panel Inspektor PCB"
                      className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors whitespace-nowrap"
                    >
                      <PanelRightOpen className="w-3 h-3" />
                      Restore Inspektor
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsMobileInspectorOpen(true)}
                    title="Buka Panel Inspektor & Parameter PCB"
                    className="lg:hidden inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border bg-slate-900 border-slate-700/80 text-cyan-300 hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <PanelRightOpen className="w-3 h-3" />
                    Inspektor
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleFocusWorkspace}
                    title={
                      isWorkspaceFocused
                        ? 'Restore panel kiri & kanan'
                        : 'Maksimalkan area kerja PCB (tutup panel samping)'
                    }
                    className={`hidden lg:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      isWorkspaceFocused
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300 hover:bg-cyan-500/30'
                        : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {isWorkspaceFocused ? (
                      <>
                        <Minimize2 className="w-3 h-3" />
                        Restore Panel
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3 h-3" />
                        Maksimalkan
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMinimized(true)}
                    title="Minimize Area Kerja"
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <Minus className="w-3 h-3" />
                    Minimize
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {(viewMode === 'pcb' || viewMode === 'toner' || viewMode === 'wiring') && (
                  <PcbCanvas
                    mode={viewMode}
                    config={config}
                    routed={routed}
                    selectedUid={selectedUid}
                    selectedTraceId={selectedTraceId}
                    selectedTextId={selectedTextId}
                    boardTexts={boardTexts}
                    toolMode={toolMode}
                    drawLayer={drawLayer}
                    conflicts={conflicts}
                    fixNotice={fixNotice}
                    simActive={simActive}
                    simScenario={simScenario}
                    simStates={simStatesMap}
                    isValidatingAi={isValidatingRoute}
                    onSelectComponent={(uid) => {
                      setSelectedUid(uid);
                      if (uid) {
                        setSelectedTraceId(null);
                        setSelectedTextId(null);
                      }
                    }}
                    onSelectTrace={(tid) => {
                      setSelectedTraceId(tid);
                      if (tid) {
                        setSelectedUid(null);
                        setSelectedTextId(null);
                      }
                    }}
                    onSelectText={(id) => {
                      setSelectedTextId(id);
                      if (id) {
                        setSelectedUid(null);
                        setSelectedTraceId(null);
                      }
                    }}
                    onChangeToolMode={setToolMode}
                    onChangeDrawLayer={setDrawLayer}
                    onMoveComponent={handleMoveComponent}
                    onRotateComponent={handleRotateComponent}
                    onUpdateConfig={handleUpdateConfig}
                    onAddCustomTrace={handleAddCustomTrace}
                    onUpdateTrace={handleUpdateTrace}
                    onDeleteTrace={handleDeleteTrace}
                    onUpdateComponentTag={handleUpdateComponentTag}
                    onToggleLockComponent={handleToggleLockComponent}
                    onAddBoardText={handleAddBoardText}
                    onUpdateBoardText={handleUpdateBoardText}
                    onDeleteBoardText={handleDeleteBoardText}
                    onFixConflicts={handleFixTraceConflicts}
                    onToggleSim={() => setSimActive((prev) => !prev)}
                    onRunAiRouteValidate={handleRunAiRouteValidation}
                    onInteractionStart={handleInteractionStart}
                    onInteractionEnd={handleInteractionEnd}
                    onJumpToView={handleJumpToView}
                  />
                )}

                {viewMode === 'sim' && (
                  <AiSimPanel
                    routed={routed}
                    config={config}
                    scenario={simScenario}
                    onChangeScenario={handleChangeScenario}
                    aiSimResult={aiSimResult}
                    aiRouteResult={aiRouteResult}
                    isSimulating={isSimulating}
                    isValidatingRoute={isValidatingRoute}
                    aiError={aiError}
                    onRunSimulation={handleRunAiSimulation}
                    onRunRouteValidation={handleRunAiRouteValidation}
                    onApplyAiRouting={handleApplyAiRouting}
                    onPreviewOnBoard={() => {
                      setSimActive(true);
                      setViewMode('pcb');
                    }}
                  />
                )}

                {viewMode === 'mermaid' && (
                  <MermaidViewer
                    script={mermaidScript}
                    jsonString={jsonString}
                    projectName={config.projectName}
                    activeSubTab={diagramSubTab}
                    onChangeSubTab={setDiagramSubTab}
                    onImportMermaid={handleImportMermaid}
                    onImportJson={handleImportJson}
                  />
                )}

                {viewMode === 'sketch' && (
                  <SketchPanel
                    code={sketchCode}
                    onChangeCode={setSketchCode}
                    onAnalyzeAndBuild={handleAnalyzeSketchAndBuild}
                    onGenerateFromCurrentPcb={handleGenerateSketchFromPcb}
                    lastExtractedPins={extractedPins}
                    lastDetectedLibs={detectedLibs}
                  />
                )}

                {viewMode === 'bom' && (
                  <BomTable
                    bom={routed.bom}
                    connections={routed.connections}
                    projectName={config.projectName}
                  />
                )}
              </div>
            </>
          )}
        </main>

        {/* Right Inspector Sidebar (Minimizable & Restorable on lg+, Drawer on <lg) */}
        {(() => {
          const inspectorContent = (
            <>
              {/* 1. Contextual Selected Trace Inspector (Shown FIRST when active) */}
              {selectedTrace && (
                <div className="p-3.5 border-b border-cyan-500/30 bg-cyan-950/20 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                        Jalur Terpilih
                      </div>
                      <div className="text-xs font-semibold text-cyan-200 font-mono-tabular truncate">
                        {selectedTrace.netName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-slate-400">
                        {selectedTrace.points.length} titik · {selectedTrace.id.startsWith('custom-') ? 'Manual' : 'Auto'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleDeleteTrace(selectedTrace.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-800/70 transition-colors whitespace-nowrap"
                        title="Hapus Jalur (Del)"
                      >
                        <Trash2 className="w-3 h-3" />
                        Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedTraceId(null)}
                        className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                        title="Batal pilih jalur"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Layer Tembaga
                      </label>
                      <select
                        value={selectedTrace.layer}
                        disabled={config.copperMode === '1-layer'}
                        onChange={(e) =>
                          handleUpdateTrace(selectedTrace.id, {
                            layer: e.target.value as 'F.Cu' | 'B.Cu',
                          })
                        }
                        className="w-full px-2 py-1 text-xs rounded bg-slate-900 border border-slate-700 text-slate-100 disabled:opacity-60 focus:outline-none"
                      >
                        <option value="B.Cu">Bottom (B.Cu)</option>
                        {config.copperMode === '2-layer' && (
                          <option value="F.Cu">Top (F.Cu)</option>
                        )}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Ketebalan Jalur Terpilih</span>
                        <span className="font-mono-tabular text-cyan-300 font-semibold">
                          {selectedTrace.widthMm.toFixed(2)} mm
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTrace(selectedTrace.id, {
                              widthMm: Number(Math.max(0.15, selectedTrace.widthMm - 0.1).toFixed(2)),
                            })
                          }
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                          title="Perkecil ketebalan jalur (-0.1 mm)"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={0.15}
                          max={5.0}
                          step={0.05}
                          value={selectedTrace.widthMm}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              handleUpdateTrace(selectedTrace.id, {
                                widthMm: Number(Math.max(0.15, Math.min(5.0, val)).toFixed(2)),
                              });
                            }
                          }}
                          className="w-full px-2 py-1 text-center text-xs font-mono-tabular rounded bg-slate-900 border border-slate-700 text-cyan-300 focus:outline-none focus:border-cyan-500"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTrace(selectedTrace.id, {
                              widthMm: Number(Math.min(5.0, selectedTrace.widthMm + 0.1).toFixed(2)),
                            })
                          }
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                          title="Perbesar ketebalan jalur (+0.1 mm)"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {[0.25, 0.4, 0.6, 0.8, 1.2, 2.0].map((w) => (
                          <button
                            key={`sel-w-${w}`}
                            type="button"
                            onClick={() => handleUpdateTrace(selectedTrace.id, { widthMm: w })}
                            className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded border transition-colors ${
                              Math.abs(selectedTrace.widthMm - w) < 0.01
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-semibold'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                            }`}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Seret titik biru pada jalur untuk mengubah rute, klik ikon + di tengah segmen untuk tambah belokan.
                  </p>
                </div>
              )}

              {/* 2. Contextual Selected Board Silkscreen Text Inspector */}
              {selectedBoardText && (
                <div className="p-3.5 border-b border-emerald-500/30 bg-emerald-950/20 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                        <Type className="w-3.5 h-3.5 shrink-0" />
                        Teks Silkscreen PCB
                      </div>
                      <div className="text-[11px] font-mono-tabular text-slate-400">
                        X: {selectedBoardText.xMm.toFixed(1)}mm · Y: {selectedBoardText.yMm.toFixed(1)}mm · {selectedBoardText.rotation}°
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateBoardText(selectedBoardText.id, {
                            rotation: ((selectedBoardText.rotation + 90) % 360) as 0 | 90 | 180 | 270,
                          })
                        }
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                        title="Putar Teks 90°"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBoardText(selectedBoardText.id)}
                        className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/70 text-rose-300"
                        title="Hapus Teks"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedTextId(null)}
                        className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                        title="Batal pilih teks"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Isi Teks
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={selectedBoardText.text}
                      onFocus={handleInteractionStart}
                      onBlur={() => {
                        if (!selectedBoardText.text.trim()) {
                          handleDeleteBoardText(selectedBoardText.id);
                        }
                        handleInteractionEnd();
                      }}
                      onChange={(e) => {
                        const prevDrag = isDraggingRef.current;
                        isDraggingRef.current = true;
                        handleUpdateBoardText(selectedBoardText.id, {
                          text: e.target.value,
                        });
                        isDraggingRef.current = prevDrag;
                      }}
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none focus:border-emerald-400"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Ukuran Font
                      </label>
                      <select
                        value={selectedBoardText.fontSizeMm}
                        onChange={(e) =>
                          handleUpdateBoardText(selectedBoardText.id, {
                            fontSizeMm: Number(e.target.value),
                          })
                        }
                        className="w-full px-2 py-1 text-xs font-mono-tabular rounded bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none"
                      >
                        <option value={1.6}>1.6 mm (Kecil)</option>
                        <option value={2.0}>2.0 mm</option>
                        <option value={2.4}>2.4 mm (Standar)</option>
                        <option value={3.2}>3.2 mm (Besar)</option>
                        <option value={4.5}>4.5 mm (Judul)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Warna Label
                      </label>
                      <select
                        value={selectedBoardText.color ?? 'white'}
                        onChange={(e) =>
                          handleUpdateBoardText(selectedBoardText.id, {
                            color: e.target.value as BoardTextAnnotation['color'],
                          })
                        }
                        className="w-full px-2 py-1 text-xs rounded bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none"
                      >
                        <option value="white">Putih Silkscreen</option>
                        <option value="amber">Kuning Amber</option>
                        <option value="cyan">Biru Cyan</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Contextual Selected Component Pinout Inspector */}
              {selectedComp && selectedDef && (
                <div className="p-3.5 border-b border-cyan-500/30 bg-slate-900/50 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                        Komponen Terpilih
                      </div>
                      <div className="text-xs font-semibold text-slate-100 font-mono-tabular flex items-center gap-1.5 flex-wrap">
                        <span>
                          {selectedComp.designator} · {selectedDef.shortName}
                        </span>
                        {selectedComp.locked && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 border border-amber-500/40 text-amber-200">
                            <Lock className="w-2.5 h-2.5" />
                            Terkunci
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-slate-400">
                        X: {selectedComp.xMm.toFixed(1)}mm · Y: {selectedComp.yMm.toFixed(1)}mm ·{' '}
                        {selectedComp.rotation}°
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleLockComponent(selectedComp.uid)}
                        className={`p-1.5 rounded border transition-colors ${
                          selectedComp.locked
                            ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 hover:bg-amber-500/30'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                        }`}
                        title={
                          selectedComp.locked
                            ? 'Buka Kunci Posisi (L)'
                            : 'Kunci Posisi Komponen (L)'
                        }
                      >
                        {selectedComp.locked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        onClick={() => handleRotateComponent(selectedComp.uid)}
                        disabled={Boolean(selectedComp.locked)}
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed text-slate-200"
                        title={
                          selectedComp.locked
                            ? 'Buka kunci terlebih dahulu untuk memutar'
                            : 'Putar 90°'
                        }
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleRemoveComponent(selectedComp.uid)}
                        className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/70 text-rose-300"
                        title="Hapus Komponen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedUid(null)}
                        className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                        title="Batal pilih komponen"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Custom Component Value / Silkscreen Tag Editor */}
                  <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                        <Tag className="w-3 h-3" />
                        Tag / Nilai Komponen
                      </span>
                      {selectedComp.customTag && (
                        <button
                          type="button"
                          onClick={() => handleUpdateComponentTag(selectedComp.uid, '')}
                          className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-rose-300"
                          title="Hapus tag nilai"
                        >
                          <X className="w-3 h-3" />
                          Reset
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      maxLength={40}
                      value={selectedComp.customTag ?? ''}
                      onFocus={handleInteractionStart}
                      onBlur={handleInteractionEnd}
                      onChange={(e) => {
                        const prevDrag = isDraggingRef.current;
                        isDraggingRef.current = true;
                        handleUpdateComponentTag(selectedComp.uid, e.target.value);
                        isDraggingRef.current = prevDrag;
                      }}
                      placeholder="cth: 10kΩ, 470µF, LED Power..."
                      className="w-full px-2 py-1 text-xs font-mono-tabular rounded bg-slate-900 border border-slate-700 text-amber-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    <div className="flex flex-wrap gap-1">
                      {getTagPresetsForDef(selectedDef).map((presetTag) => (
                        <button
                          key={presetTag}
                          type="button"
                          onClick={() => handleUpdateComponentTag(selectedComp.uid, presetTag)}
                          className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded border transition-colors ${
                            selectedComp.customTag === presetTag
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-semibold'
                              : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                          }`}
                        >
                          {presetTag}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Configurable Pin Count Control (DIP / DIL / SIL) */}
                  {selectedDef.configurablePins && (() => {
                    const spec = selectedDef.configurablePins;
                    const currentCount = selectedDef.pins.length;
                    const presets =
                      spec.kind === 'sil'
                        ? [2, 3, 4, 6, 8, 10, 12, 16, 20, 24]
                        : [4, 6, 8, 10, 14, 16, 20, 24, 28, 40];
                    return (
                      <div className="pt-2 border-t border-slate-800/80 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-cyan-300">
                            Jumlah Pin ({spec.kind.toUpperCase()})
                          </span>
                          <span className="font-mono-tabular text-slate-400">
                            {selectedDef.widthMm.toFixed(1)}×{selectedDef.heightMm.toFixed(1)}mm
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleChangePinCount(selectedComp.uid, currentCount - spec.step)
                            }
                            disabled={currentCount <= spec.minPins}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 border border-slate-700"
                            title={`Kurangi ${spec.step} pin`}
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={spec.minPins}
                            max={spec.maxPins}
                            step={spec.step}
                            value={currentCount}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val) && val >= spec.minPins) {
                                handleChangePinCount(selectedComp.uid, val);
                              }
                            }}
                            className="w-16 px-2 py-1 text-center text-xs font-mono-tabular rounded bg-slate-900 border border-slate-700 text-cyan-300 focus:outline-none focus:border-cyan-500"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleChangePinCount(selectedComp.uid, currentCount + spec.step)
                            }
                            disabled={currentCount >= spec.maxPins}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 border border-slate-700"
                            title={`Tambah ${spec.step} pin`}
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <span className="text-[11px] font-mono-tabular text-slate-400 ml-auto">
                            {spec.minPins}–{spec.maxPins} Pin
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {presets
                            .filter((n) => n >= spec.minPins && n <= spec.maxPins)
                            .map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => handleChangePinCount(selectedComp.uid, n)}
                                className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded border transition-colors ${
                                  currentCount === n
                                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-semibold'
                                    : 'bg-slate-900/80 border-slate-700/80 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                                }`}
                              >
                                {n}P
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Pin Mapping Override for non-MCU components */}
                  {selectedDef.category !== 'mcu' &&
                    selectedDef.pins.some(
                      (p) => p.type === 'gpio' || p.type === 'adc' || p.type === 'pwm'
                    ) && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400">
                        {activeMcu
                          ? `Pemetaan Pin ke ${activeMcu.designator} / Rel Daya`
                          : 'Pemetaan Pin ke Rel Daya / NC'}
                      </div>
                      <div className="max-h-52 overflow-y-auto pr-1 space-y-1.5">
                        {selectedDef.pins
                          .filter(
                            (p) =>
                              p.type === 'gpio' ||
                              p.type === 'adc' ||
                              p.type === 'pwm'
                          )
                          .map((pin) => {
                            const activeConn = routed.connections.find(
                              (c) =>
                                c.toUid === selectedComp.uid &&
                                c.toPinId === pin.id &&
                                (c.netType === 'signal' || c.netType === 'adc')
                            );
                            const mcuSignalOptions = (activeMcuDef?.pins ?? []).filter(
                              (mp) =>
                                mp.type === 'gpio' ||
                                mp.type === 'adc' ||
                                mp.type === 'pwm'
                            );

                            return (
                              <div
                                key={pin.id}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-mono-tabular text-slate-300">
                                  Pin {pin.label}
                                </span>
                                <select
                                  value={selectedComp.pinOverrides?.[pin.id] ?? ''}
                                  onChange={(e) =>
                                    handlePinOverrideChange(
                                      selectedComp.uid,
                                      pin.id,
                                      e.target.value
                                    )
                                  }
                                  className="px-2 py-1 text-[11px] font-mono-tabular rounded bg-slate-900 border border-slate-700 text-cyan-300 focus:outline-none max-w-[165px]"
                                >
                                  <option value="">
                                    Otomatis ({activeConn?.fromPinLabel ?? 'Auto'})
                                  </option>
                                  <option value="NC">NC (Tidak Terhubung)</option>
                                  <option value="GND">GND (Plat Ground)</option>
                                  <option value="+5V">+5V (Rel 5V)</option>
                                  <option value="+3V3">+3.3V (Rel 3.3V)</option>
                                  <option value="+12V">+12V (Rel 12V)</option>
                                  {mcuSignalOptions.map((mp) => (
                                    <option key={mp.id} value={mp.id}>
                                      {mp.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 4. DRC Status & Quick Fix */}
              <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-300">Cek Jalur (DRC)</div>
                  {conflicts.length === 0 ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-mono-tabular">
                      <CheckCircle2 className="w-3 h-3" />
                      0 Persinggungan
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-rose-400 font-semibold font-mono-tabular">
                      <AlertTriangle className="w-3 h-3" />
                      {conflicts.length} Persinggungan
                    </span>
                  )}
                </div>
                <button
                  onClick={handleFixTraceConflicts}
                  disabled={routed.traces.length === 0}
                  title="Perbaiki jalur PCB yang bersinggungan secara otomatis"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                    conflicts.length > 0
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/50 text-amber-300'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  <Wand2 className="w-3 h-3" />
                  Perbaiki
                </button>
              </div>

              {/* Warnings */}
              {routed.warnings.length > 0 && (
                <div className="p-3 border-b border-slate-800/80 bg-amber-950/20 space-y-1">
                  {routed.warnings.map((w, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2 text-[11px] text-amber-300 leading-relaxed"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* 5. Collapsible Board Parameters */}
              <div className="border-b border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setIsBoardParamsOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-slate-900/50 text-left transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    {isBoardParamsOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-cyan-400" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    <Layers className="w-3.5 h-3.5 text-slate-400" />
                    Parameter Papan PCB
                  </span>
                  <span className="text-[10px] font-mono-tabular text-slate-400">
                    {config.widthMm}×{config.heightMm}mm
                  </span>
                </button>

                {isBoardParamsOpen && (
                  <div className="px-3.5 pb-3.5 pt-1 space-y-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Nama Proyek
                      </label>
                      <input
                        type="text"
                        value={config.projectName}
                        onChange={(e) => handleUpdateConfig({ projectName: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded bg-slate-900 border border-slate-800 text-slate-100 focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Lebar (mm)
                        </label>
                        <input
                          type="number"
                          min={40}
                          max={240}
                          value={config.widthMm}
                          onChange={(e) =>
                            handleUpdateConfig({
                              widthMm: Math.max(40, Math.min(240, Number(e.target.value) || 80)),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded bg-slate-900 border border-slate-800 text-slate-100 focus:outline-none focus:border-cyan-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Tinggi (mm)
                        </label>
                        <input
                          type="number"
                          min={40}
                          max={240}
                          value={config.heightMm}
                          onChange={(e) =>
                            handleUpdateConfig({
                              heightMm: Math.max(40, Math.min(240, Number(e.target.value) || 60)),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded bg-slate-900 border border-slate-800 text-slate-100 focus:outline-none focus:border-cyan-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Lapisan Tembaga
                      </label>
                      <select
                        value={config.copperMode}
                        onChange={(e) => {
                          const nextMode = e.target.value as BoardConfig['copperMode'];
                          handleUpdateConfig({
                            copperMode: nextMode,
                            visibleLayer: 'all',
                            printLayerMode: nextMode === '1-layer' ? 'bottom' : 'both',
                          });
                        }}
                        className="w-full px-2 py-1.5 text-xs rounded bg-slate-900 border border-slate-800 text-slate-100 focus:outline-none focus:border-cyan-500"
                      >
                        <option value="1-layer">Single Layer (1-Layer)</option>
                        <option value="2-layer">Dual Layer (2-Layer)</option>
                      </select>
                    </div>

                    {/* Trace Thickness Configuration (Signal + Power/GND) */}
                    <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-200">
                          Ketebalan Jalur
                        </span>
                        <span className="text-[10px] font-mono-tabular text-slate-400">
                          0.15 – 5.0 mm
                        </span>
                      </div>

                      {/* Signal Trace Width */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">Sinyal</span>
                          <span className="font-mono-tabular text-cyan-300 font-semibold">
                            {config.traceWidthMm.toFixed(2)} mm
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateConfig({
                                traceWidthMm: Number(Math.max(0.15, config.traceWidthMm - 0.1).toFixed(2)),
                              })
                            }
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                            title="Perkecil jalur sinyal (-0.1 mm)"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={0.15}
                            max={5.0}
                            step={0.05}
                            value={config.traceWidthMm}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val)) {
                                handleUpdateConfig({
                                  traceWidthMm: Number(Math.max(0.15, Math.min(5.0, val)).toFixed(2)),
                                });
                              }
                            }}
                            className="w-full px-2 py-1 text-center text-xs font-mono-tabular rounded bg-slate-950 border border-slate-700 text-cyan-300 focus:outline-none focus:border-cyan-500"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateConfig({
                                traceWidthMm: Number(Math.min(5.0, config.traceWidthMm + 0.1).toFixed(2)),
                              })
                            }
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                            title="Perbesar jalur sinyal (+0.1 mm)"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          {[0.25, 0.4, 0.6, 1.0, 1.5].map((w) => (
                            <button
                              key={`sig-w-${w}`}
                              type="button"
                              onClick={() => handleUpdateConfig({ traceWidthMm: w })}
                              className={`py-0.5 text-[10px] font-mono-tabular rounded border transition-colors ${
                                Math.abs(config.traceWidthMm - w) < 0.01
                                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-semibold'
                                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                              }`}
                            >
                              {w}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Power / GND Trace Width */}
                      {(() => {
                        const powerW = config.powerTraceWidthMm ?? Math.max(config.traceWidthMm, 0.8);
                        return (
                          <div className="space-y-1 pt-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-400">Daya &amp; GND</span>
                              <span className="font-mono-tabular text-amber-300 font-semibold">
                                {powerW.toFixed(2)} mm
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateConfig({
                                    powerTraceWidthMm: Number(Math.max(0.15, powerW - 0.1).toFixed(2)),
                                  })
                                }
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                                title="Perkecil jalur daya/GND (-0.1 mm)"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                min={0.15}
                                max={5.0}
                                step={0.05}
                                value={powerW}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (Number.isFinite(val)) {
                                    handleUpdateConfig({
                                      powerTraceWidthMm: Number(Math.max(0.15, Math.min(5.0, val)).toFixed(2)),
                                    });
                                  }
                                }}
                                className="w-full px-2 py-1 text-center text-xs font-mono-tabular rounded bg-slate-950 border border-slate-700 text-amber-300 focus:outline-none focus:border-amber-500"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateConfig({
                                    powerTraceWidthMm: Number(Math.min(5.0, powerW + 0.1).toFixed(2)),
                                  })
                                }
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                                title="Perbesar jalur daya/GND (+0.1 mm)"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="grid grid-cols-5 gap-1">
                              {[0.6, 0.8, 1.2, 2.0, 3.0].map((w) => (
                                <button
                                  key={`pwr-w-${w}`}
                                  type="button"
                                  onClick={() => handleUpdateConfig({ powerTraceWidthMm: w })}
                                  className={`py-0.5 text-[10px] font-mono-tabular rounded border transition-colors ${
                                    Math.abs(powerW - w) < 0.01
                                      ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                                  }`}
                                >
                                  {w}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={handleApplyTraceWidthsToAll}
                        disabled={routed.traces.length === 0}
                        title="Terapkan ketebalan sinyal & daya di atas ke seluruh jalur yang sudah ada di papan"
                        className="w-full py-1 px-2 text-[11px] font-medium rounded bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-slate-700 disabled:opacity-40 transition-colors"
                      >
                        Terapkan ke Semua Jalur
                      </button>
                    </div>

                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.mountingHoles}
                          onChange={(e) =>
                            handleUpdateConfig({ mountingHoles: e.target.checked })
                          }
                          className="rounded border-slate-700 bg-slate-900 text-cyan-500"
                        />
                        Lubang Baut M3 di 4 Sudut (3.2mm)
                      </label>

                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.groundPlane}
                          onChange={(e) =>
                            handleUpdateConfig({ groundPlane: e.target.checked })
                          }
                          className="rounded border-slate-700 bg-slate-900 text-cyan-500"
                        />
                        Plat Ground di Sekeliling PCB (Copper Pour)
                      </label>

                      <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer pl-4">
                        <input
                          type="checkbox"
                          checked={config.groundPlane && config.connectGndToPlane}
                          onChange={(e) =>
                            handleUpdateConfig(
                              e.target.checked
                                ? { groundPlane: true, connectGndToPlane: true }
                                : { connectGndToPlane: false }
                            )
                          }
                          className="rounded border-slate-700 bg-slate-900 text-emerald-500 mt-0.5"
                        />
                        <span>Hubungkan Semua Port, Pinout &amp; GPIO GND ke Plat Ground</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={handleAutoArrange}
                        disabled={placed.length === 0}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Susun Otomatis
                      </button>
                      <button
                        onClick={() => {
                          pushSnapshot();
                          setPlaced([]);
                          setBoardTexts([]);
                          setSelectedUid(null);
                          setSelectedTextId(null);
                          resetTraceEdits();
                        }}
                        disabled={placed.length === 0 && customTraces.length === 0 && boardTexts.length === 0}
                        className="px-2.5 py-1.5 text-xs font-medium rounded bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        Bersihkan
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 6. Active Placed Components List */}
              <div className="p-3.5 flex-1">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-semibold text-slate-300">
                    Komponen di Papan ({placed.length})
                  </div>
                  {placed.length > 0 && (() => {
                    const allLocked = placed.every((c) => c.locked);
                    const lockedCount = placed.filter((c) => c.locked).length;
                    return (
                      <button
                        type="button"
                        onClick={() => handleToggleLockAll(!allLocked)}
                        title={
                          allLocked
                            ? 'Buka kunci posisi semua komponen'
                            : 'Kunci posisi semua komponen agar tidak bergeser'
                        }
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded border transition-colors ${
                          allLocked
                            ? 'bg-amber-500/20 border-amber-500/45 text-amber-200 hover:bg-amber-500/30'
                            : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-amber-200'
                        }`}
                      >
                        {allLocked ? (
                          <Unlock className="w-3 h-3" />
                        ) : (
                          <Lock className="w-3 h-3" />
                        )}
                        {allLocked
                          ? 'Buka Semua'
                          : lockedCount > 0
                          ? `Kunci Semua (${lockedCount})`
                          : 'Kunci Semua'}
                      </button>
                    );
                  })()}
                </div>
                {placed.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Papan kosong. Pilih komponen di panel kiri.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800/60 border border-slate-800/80 rounded-md overflow-hidden">
                    {placed.map((comp) => {
                      const isSel = comp.uid === selectedUid;
                      const def = resolveComponentDef(comp);
                      const secLabel = def ? SECTION_LABEL_MAP[getCatalogSectionId(def)] : '';
                      return (
                        <div
                          key={comp.uid}
                          onClick={() => {
                            setSelectedUid(comp.uid);
                            setSelectedTraceId(null);
                            setSelectedTextId(null);
                          }}
                          className={`px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            isSel ? 'bg-cyan-500/12' : 'hover:bg-slate-900/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-100 truncate flex items-center gap-1.5">
                              <span className="font-mono-tabular text-cyan-300">
                                {comp.designator}
                              </span>
                              <span className="truncate">{comp.label}</span>
                              {comp.customTag && (
                                <span className="px-1.5 py-0.2 text-[10px] font-mono-tabular rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 shrink-0">
                                  {comp.customTag}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono-tabular text-slate-500">
                              {secLabel ? `${secLabel} · ` : ''}({comp.xMm.toFixed(0)}, {comp.yMm.toFixed(0)}) mm · {comp.rotation}°
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleLockComponent(comp.uid);
                              }}
                              className={`p-1 rounded transition-colors ${
                                comp.locked
                                  ? 'text-amber-300 bg-amber-500/15 hover:bg-amber-500/25'
                                  : 'text-slate-500 hover:text-amber-200'
                              }`}
                              title={comp.locked ? 'Buka kunci posisi' : 'Kunci posisi komponen'}
                            >
                              {comp.locked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveComponent(comp.uid);
                              }}
                              className="p-1 text-slate-500 hover:text-rose-400 rounded"
                              title="Hapus"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {boardTexts.length > 0 && (
                  <div className="mt-4">
                    <div className="text-xs font-semibold text-slate-300 mb-2">
                      Teks Silkscreen PCB ({boardTexts.length})
                    </div>
                    <div className="divide-y divide-slate-800/60 border border-slate-800/80 rounded-md overflow-hidden">
                      {boardTexts.map((bt) => {
                        const isSelText = bt.id === selectedTextId;
                        return (
                          <div
                            key={bt.id}
                            onClick={() => {
                              setSelectedTextId(bt.id);
                              setSelectedUid(null);
                              setSelectedTraceId(null);
                            }}
                            className={`px-2.5 py-1.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              isSelText ? 'bg-emerald-500/10' : 'hover:bg-slate-900/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-mono-tabular font-medium text-emerald-300 truncate">
                                {bt.text}
                              </div>
                              <div className="text-[10px] font-mono-tabular text-slate-500">
                                ({bt.xMm.toFixed(0)}, {bt.yMm.toFixed(0)}) mm · {bt.fontSizeMm}mm · {bt.rotation}°
                              </div>
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteBoardText(bt.id);
                              }}
                              className="p-1 text-slate-500 hover:text-rose-400 rounded"
                              title="Hapus Teks"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          );

          return (
            <>
              {rightPanelMinimized ? (
                <aside className="no-print hidden lg:flex w-10 flex-col items-center py-2.5 gap-3 border-l border-slate-800/80 bg-[#0D1119] shrink-0">
                  <button
                    type="button"
                    onClick={() => setRightPanelMinimized(false)}
                    title="Restore Panel Inspektor PCB"
                    className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors"
                  >
                    <PanelRightOpen className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 [writing-mode:vertical-rl] select-none">
                    Inspektor
                  </span>
                </aside>
              ) : (
                <aside className="no-print hidden lg:flex w-[280px] xl:w-[300px] flex-col border-l border-slate-800/80 bg-[#0D1119] shrink-0 overflow-y-auto">
                  <div className="sticky top-0 z-10 flex items-center justify-between px-3.5 py-2 border-b border-slate-800/80 bg-[#0A0E15] shrink-0">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Inspektor PCB
                    </span>
                    <button
                      type="button"
                      onClick={() => setRightPanelMinimized(true)}
                      title="Minimize Panel Inspektor"
                      className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                    >
                      <PanelRightClose className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {inspectorContent}
                </aside>
              )}

              {/* Responsive Slide-Over Inspector Drawer for Tablet / Mobile */}
              {isMobileInspectorOpen && (
                <div className="no-print lg:hidden fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-[1px]">
                  <div
                    className="flex-1"
                    onClick={() => setIsMobileInspectorOpen(false)}
                  />
                  <aside className="w-[min(90vw,320px)] h-full flex flex-col border-l border-slate-800 bg-[#0D1119] overflow-y-auto shadow-2xl">
                    <div className="sticky top-0 z-10 flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800 bg-[#0A0E15] shrink-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
                        Inspektor &amp; Parameter PCB
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsMobileInspectorOpen(false)}
                        className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                        title="Tutup Inspektor"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {inspectorContent}
                  </aside>
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* Bottom-Right Corner Watermark */}
      <footer className="no-print flex items-center justify-end px-4 py-1 border-t border-slate-800/80 bg-[#0A0E15] shrink-0 select-none">
        <span className="text-[11px] font-medium tracking-wide text-slate-400/90">
          This App design by{' '}
          <span className="text-cyan-300/90 font-semibold">Yusuf Faisal</span>
        </span>
      </footer>

      <ProjectStorageModal
        isOpen={isProjectModalOpen}
        initialTab={projectModalTab}
        currentProjectName={config.projectName}
        activeProject={activeProject}
        authReady={authReady}
        authUser={authUser}
        localProjects={localProjects}
        cloudProjects={cloudProjects}
        isLoadingCloud={isLoadingCloud}
        isSavingLocal={isSavingLocal}
        isSavingCloud={isSavingCloud}
        storageNotice={storageNotice}
        storageError={storageError}
        onClose={() => setIsProjectModalOpen(false)}
        onSignInGoogle={handleSignInGoogle}
        onSignOutGoogle={handleSignOutGoogle}
        onSaveLocal={handleSaveLocalProject}
        onSaveCloud={handleSaveCloudProject}
        onDownloadFile={handleDownloadProjectFile}
        onImportFile={handleImportProjectFile}
        onLoadProject={(proj) => handleLoadProject(proj, true)}
        onDeleteProject={handleDeleteSavedProject}
        onRefreshCloud={refreshCloudProjects}
      />
    </div>
  );
}
