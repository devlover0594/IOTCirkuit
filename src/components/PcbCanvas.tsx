import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Download,
  Eraser,
  FileJson,
  FlipHorizontal2,
  GitBranch,
  Hand,
  Loader2,
  Lock,
  Minus,
  MousePointer,
  PenTool,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  Scan,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Tag,
  Trash2,
  Type,
  Unlock,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { resolveComponentDef } from '../data/catalog';
import {
  BoardConfig,
  BoardTextAnnotation,
  NetConnection,
  PcbToolMode,
  PinDef,
  PlacedComponent,
  PointMm,
  RoutedBoard,
  SimComponentState,
  SimulationScenario,
  SolderMaskColor,
  TraceConflict,
  TracePinAnchor,
  TraceSegment,
  ViewMode,
} from '../types/pcb';
import { getPinWorldPos, getRotatedDims, isGndPin } from '../utils/autoRouter';
import {
  downloadPngFromSvgString,
  downloadSvgElement,
  downloadSvgString,
  generateTonerTransferSvgString,
} from '../utils/gerberExport';

interface PcbCanvasProps {
  mode: Extract<ViewMode, 'pcb' | 'toner' | 'wiring'>;
  config: BoardConfig;
  routed: RoutedBoard;
  selectedUid: string | null;
  selectedTraceId: string | null;
  toolMode: PcbToolMode;
  drawLayer: 'F.Cu' | 'B.Cu';
  conflicts: TraceConflict[];
  fixNotice: string | null;
  simActive?: boolean;
  simScenario?: SimulationScenario;
  simStates?: Record<string, SimComponentState>;
  isValidatingAi?: boolean;
  onSelectComponent: (uid: string | null) => void;
  onSelectTrace: (traceId: string | null) => void;
  onChangeToolMode: (tool: PcbToolMode) => void;
  onChangeDrawLayer: (layer: 'F.Cu' | 'B.Cu') => void;
  onMoveComponent: (uid: string, xMm: number, yMm: number) => void;
  onRotateComponent: (uid: string) => void;
  onUpdateConfig: (patch: Partial<BoardConfig>) => void;
  onAddCustomTrace: (
    points: PointMm[],
    layer: 'F.Cu' | 'B.Cu',
    netName?: string,
    netType?: NetConnection['netType'],
    anchors?: { startAnchor?: TracePinAnchor; endAnchor?: TracePinAnchor }
  ) => void;
  onUpdateTrace: (traceId: string, patch: Partial<TraceSegment>) => void;
  onDeleteTrace: (traceId: string) => void;
  onFixConflicts: () => void;
  onToggleSim?: () => void;
  onRunAiRouteValidate?: () => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
  onJumpToView: (view: ViewMode, subTab?: 'mermaid' | 'json') => void;
  boardTexts?: BoardTextAnnotation[];
  selectedTextId?: string | null;
  onSelectText?: (id: string | null) => void;
  onUpdateComponentTag?: (uid: string, customTag: string) => void;
  onToggleLockComponent?: (uid: string) => void;
  onAddBoardText?: (xMm: number, yMm: number, text: string) => void;
  onUpdateBoardText?: (id: string, patch: Partial<BoardTextAnnotation>) => void;
  onDeleteBoardText?: (id: string) => void;
}

const MASK_PALETTE: Record<SolderMaskColor, { bg: string; border: string; grid: string }> = {
  green: { bg: '#0c4a2b', border: '#15803d', grid: 'rgba(255,255,255,0.06)' },
  black: { bg: '#131720', border: '#334155', grid: 'rgba(255,255,255,0.05)' },
  blue: { bg: '#102a5c', border: '#2563eb', grid: 'rgba(255,255,255,0.06)' },
  red: { bg: '#5f1119', border: '#dc2626', grid: 'rgba(255,255,255,0.06)' },
};

function getNetColor(netType: string, mode: 'pcb' | 'wiring', layer?: 'F.Cu' | 'B.Cu'): string {
  if (mode === 'pcb') {
    // Strictly distinguish copper layers: Orange = Top (F.Cu), Blue/Cyan = Bottom (B.Cu)
    if (layer === 'F.Cu') return '#f97316';
    return netType === 'gnd' ? '#38bdf8' : '#0ea5e9';
  }
  // Wiring diagram color standard
  switch (netType) {
    case 'power_12v':
      return '#fb7185';
    case 'power_5v':
      return '#ef4444';
    case 'power_3v3':
      return '#f59e0b';
    case 'gnd':
      return '#64748b';
    case 'i2c':
      return '#a855f7';
    case 'adc':
      return '#10b981';
    default:
      return '#06b6d4';
  }
}

function pinTypeToNetType(pinType: PinDef['type']): NetConnection['netType'] {
  switch (pinType) {
    case 'power_12v':
      return 'power_12v';
    case 'power_5v':
      return 'power_5v';
    case 'power_3v3':
      return 'power_3v3';
    case 'gnd':
      return 'gnd';
    case 'i2c_sda':
    case 'i2c_scl':
      return 'i2c';
    case 'adc':
      return 'adc';
    default:
      return 'signal';
  }
}

export const PcbCanvas: React.FC<PcbCanvasProps> = ({
  mode,
  config,
  routed,
  selectedUid,
  selectedTraceId,
  toolMode,
  drawLayer,
  conflicts,
  fixNotice,
  simActive = false,
  simScenario,
  simStates,
  isValidatingAi = false,
  onSelectComponent,
  onSelectTrace,
  onChangeToolMode,
  onChangeDrawLayer,
  onMoveComponent,
  onRotateComponent,
  onUpdateConfig,
  onAddCustomTrace,
  onUpdateTrace,
  onDeleteTrace,
  onFixConflicts,
  onToggleSim,
  onRunAiRouteValidate,
  onInteractionStart,
  onInteractionEnd,
  onJumpToView,
  boardTexts = [],
  selectedTextId = null,
  onSelectText,
  onUpdateComponentTag,
  onToggleLockComponent,
  onAddBoardText,
  onUpdateBoardText,
  onDeleteBoardText,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inlineTextInputRef = useRef<HTMLInputElement | null>(null);
  const appearanceMenuRef = useRef<HTMLDivElement | null>(null);
  const [showAppearanceMenu, setShowAppearanceMenu] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanMode, setIsPanMode] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [cursorMm, setCursorMm] = useState<PointMm>({ x: 0, y: 0 });
  const [hoveredNet, setHoveredNet] = useState<string | null>(null);
  const [hoveredTraceId, setHoveredTraceId] = useState<string | null>(null);

  useEffect(() => {
    if (!showAppearanceMenu) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        appearanceMenuRef.current &&
        !appearanceMenuRef.current.contains(e.target as Node)
      ) {
        setShowAppearanceMenu(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [showAppearanceMenu]);

  // Inline PCB text / component value-tag prompt overlay
  const [editingText, setEditingText] = useState<{
    kind: 'comp' | 'boardText' | 'newBoardText';
    uid?: string;
    id?: string;
    xMm?: number;
    yMm?: number;
    title: string;
    placeholder: string;
    value: string;
  } | null>(null);

  // Interactive polyline drawing state
  const [drawingPoints, setDrawingPoints] = useState<PointMm[]>([]);
  const [drawingNet, setDrawingNet] = useState<{
    netName?: string;
    netType?: NetConnection['netType'];
    startAnchor?: TracePinAnchor;
  } | null>(null);
  const [snapPreview, setSnapPreview] = useState<{
    pt: PointMm;
    isPin: boolean;
    label?: string;
  } | null>(null);

  const [dragState, setDragState] = useState<{
    type: 'comp' | 'board-text' | 'pan' | 'resize-r' | 'resize-b' | 'resize-br' | 'trace-vertex';
    uid?: string;
    textId?: string;
    traceId?: string;
    vertexIdx?: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const isToner = mode === 'toner';
  const isWiring = mode === 'wiring';
  const isDualBothToner =
    isToner && config.copperMode === '2-layer' && config.printLayerMode === 'both';
  const stackTonerVertically = isDualBothToner && config.widthMm > 95;
  const tonerGap = 12;

  const padMargin = isToner ? 8 : 10;
  const viewW =
    isDualBothToner && !stackTonerVertically
      ? config.widthMm * 2 + tonerGap + padMargin * 2
      : config.widthMm + padMargin * 2;
  const viewH =
    isDualBothToner && stackTonerVertically
      ? config.heightMm * 2 + tonerGap + padMargin * 2
      : config.heightMm + padMargin * 2;
  // Constant physical scale so resizing the PCB never shrinks or enlarges parts inside it
  const pxPerMm = 5.4 * zoom;

  const clampZoom = (val: number) => Math.max(0.3, Math.min(4.0, Number(val.toFixed(2))));

  const handleZoomIn = () => {
    setZoom((z) => clampZoom(z + 0.15));
  };

  const handleZoomOut = () => {
    setZoom((z) => clampZoom(z - 0.15));
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleFitToView = () => {
    const el = viewportRef.current;
    if (!el) {
      handleResetView();
      return;
    }
    const availW = Math.max(180, el.clientWidth - 72);
    const availH = Math.max(180, el.clientHeight - 72);
    const baseW = viewW * 5.4;
    const baseH = viewH * 5.4;
    const fitZoom = clampZoom(Math.min(availW / baseW, availH / baseH));
    setZoom(fitZoom);
    setPan({ x: 0, y: 0 });
  };

  const findSnapTarget = (raw: PointMm, allowPinSnap = true) => {
    if (allowPinSnap) {
      let bestDist = 1.45;
      let bestPin: {
        pos: PointMm;
        label: string;
        netName: string;
        netType: NetConnection['netType'];
        uid: string;
        pinId: string;
      } | null = null;

      for (const comp of routed.placed) {
        const def = resolveComponentDef(comp);
        if (!def) continue;
        for (const pin of def.pins) {
          const pos = getPinWorldPos(comp, pin);
          const d = Math.hypot(raw.x - pos.x, raw.y - pos.y);
          if (d < bestDist) {
            bestDist = d;
            const conn = routed.connections.find(
              (c) =>
                (c.fromUid === comp.uid && c.fromPinId === pin.id) ||
                (c.toUid === comp.uid && c.toPinId === pin.id)
            );
            bestPin = {
              pos: { x: Number(pos.x.toFixed(2)), y: Number(pos.y.toFixed(2)) },
              label: `${comp.designator}.${pin.label}`,
              netName: conn?.netName ?? `${comp.designator}_${pin.label.replace(/\s+/g, '')}`,
              netType: conn?.netType ?? pinTypeToNetType(pin.type),
              uid: comp.uid,
              pinId: pin.id,
            };
          }
        }
      }

      if (bestPin) {
        return {
          pt: bestPin.pos,
          isPin: true,
          label: bestPin.label,
          netName: bestPin.netName,
          netType: bestPin.netType,
          uid: bestPin.uid,
          pinId: bestPin.pinId,
        };
      }
    }

    const grid = 1.27;
    const gx = Math.max(1.2, Math.min(config.widthMm - 1.2, Math.round(raw.x / grid) * grid));
    const gy = Math.max(1.2, Math.min(config.heightMm - 1.2, Math.round(raw.y / grid) * grid));
    return {
      pt: { x: Number(gx.toFixed(2)), y: Number(gy.toFixed(2)) },
      isPin: false,
      label: undefined,
      netName: undefined,
      netType: undefined,
      uid: undefined,
      pinId: undefined,
    };
  };

  const finishDrawing = (
    pts: PointMm[],
    endNet?: {
      netName?: string;
      netType?: NetConnection['netType'];
      endAnchor?: TracePinAnchor;
    }
  ) => {
    if (pts.length >= 2) {
      const effectiveLayer: 'F.Cu' | 'B.Cu' =
        config.copperMode === '1-layer' ? 'B.Cu' : drawLayer;
      const anchors =
        drawingNet?.startAnchor || endNet?.endAnchor
          ? {
              ...(drawingNet?.startAnchor ? { startAnchor: drawingNet.startAnchor } : {}),
              ...(endNet?.endAnchor ? { endAnchor: endNet.endAnchor } : {}),
            }
          : undefined;
      onAddCustomTrace(
        pts,
        effectiveLayer,
        drawingNet?.netName ?? endNet?.netName,
        drawingNet?.netType ?? endNet?.netType,
        anchors
      );
    }
    setDrawingPoints([]);
    setDrawingNet(null);
  };

  const cancelDrawing = () => {
    setDrawingPoints([]);
    setDrawingNet(null);
  };

  useEffect(() => {
    if (toolMode !== 'draw' || mode !== 'pcb') {
      setDrawingPoints([]);
      setDrawingNet(null);
      setSnapPreview(null);
    }
  }, [toolMode, mode]);

  // Mouse wheel Zoom In / Zoom Out inside PCB workspace
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.shiftKey) return; // Allow Shift+Wheel for regular scroll if desired
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoom((z) => clampZoom(z + delta));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    if (editingText) {
      window.setTimeout(() => {
        inlineTextInputRef.current?.focus();
        inlineTextInputRef.current?.select();
      }, 0);
    }
  }, [editingText]);

  const openCompTagEditor = (comp: PlacedComponent) => {
    setEditingText({
      kind: 'comp',
      uid: comp.uid,
      title: `Tag / Nilai Komponen ${comp.designator} (${comp.label})`,
      placeholder: 'Contoh: 10kΩ, 470µF 16V, LED Power, Relay Pompa',
      value: comp.customTag ?? '',
    });
  };

  const openBoardTextEditor = (bt: BoardTextAnnotation) => {
    setEditingText({
      kind: 'boardText',
      id: bt.id,
      title: 'Edit Teks Silkscreen PCB',
      placeholder: 'Masukkan label teks PCB...',
      value: bt.text,
    });
  };

  const commitInlineText = () => {
    if (!editingText) return;
    const trimmed = editingText.value.trim();
    if (editingText.kind === 'comp' && editingText.uid) {
      onUpdateComponentTag?.(editingText.uid, trimmed.slice(0, 40));
    } else if (editingText.kind === 'boardText' && editingText.id) {
      if (trimmed) {
        onUpdateBoardText?.(editingText.id, { text: trimmed.slice(0, 60) });
      } else {
        onDeleteBoardText?.(editingText.id);
      }
    } else if (
      editingText.kind === 'newBoardText' &&
      editingText.xMm !== undefined &&
      editingText.yMm !== undefined
    ) {
      if (trimmed) {
        onAddBoardText?.(editingText.xMm, editingText.yMm, trimmed.slice(0, 60));
      }
    }
    setEditingText(null);
  };

  // Keyboard shortcuts for Zoom (+, -, 0), Text tool (T), & temporary Space-Pan across canvas views
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => clampZoom(z + 0.15));
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoom((z) => clampZoom(z - 0.15));
        return;
      }
      if (e.key === '0' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }

      if (mode !== 'pcb') return;
      if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        onChangeToolMode(toolMode === 'text' ? 'select' : 'text');
        return;
      }
      if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey && selectedUid) {
        e.preventDefault();
        onToggleLockComponent?.(selectedUid);
        return;
      }
      if (e.key === 'Escape') {
        if (editingText) {
          setEditingText(null);
        } else if (isPanMode) {
          setIsPanMode(false);
        } else if (drawingPoints.length > 0) {
          cancelDrawing();
        } else if (toolMode !== 'select') {
          onChangeToolMode('select');
        } else {
          onSelectTrace(null);
          onSelectComponent(null);
          onSelectText?.(null);
        }
      } else if (e.key === 'Enter' && toolMode === 'draw' && drawingPoints.length >= 2) {
        e.preventDefault();
        finishDrawing(drawingPoints);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedTraceId) {
        e.preventDefault();
        onDeleteTrace(selectedTraceId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedTextId) {
        e.preventDefault();
        onDeleteBoardText?.(selectedTextId);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    const onBlur = () => setIsSpacePressed(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    mode,
    toolMode,
    drawingPoints,
    selectedUid,
    selectedTraceId,
    selectedTextId,
    drawLayer,
    config.copperMode,
    isPanMode,
    editingText,
    onToggleLockComponent,
  ]);

  const clientToMm = (clientX: number, clientY: number): PointMm => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const scaleX = viewW / rect.width;
    const scaleY = viewH / rect.height;
    const x = (clientX - rect.left) * scaleX - padMargin;
    const y = (clientY - rect.top) * scaleY - padMargin;
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  };

  const handlePointerDownSvg = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || (e.button === 0 && (e.altKey || isPanMode || isSpacePressed))) {
      setDragState({
        type: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      });
      return;
    }

    if (mode === 'pcb' && toolMode === 'draw' && e.button === 0) {
      const rawMm = clientToMm(e.clientX, e.clientY);
      const snapRes = findSnapTarget(rawMm, true);

      if (drawingPoints.length === 0) {
        setDrawingPoints([snapRes.pt]);
        if (snapRes.isPin) {
          setDrawingNet({
            netName: snapRes.netName,
            netType: snapRes.netType,
            startAnchor:
              snapRes.uid && snapRes.pinId
                ? { uid: snapRes.uid, pinId: snapRes.pinId }
                : undefined,
          });
        } else {
          setDrawingNet(null);
        }
        return;
      }

      const last = drawingPoints[drawingPoints.length - 1];
      const distFromLast = Math.hypot(snapRes.pt.x - last.x, snapRes.pt.y - last.y);

      if (e.detail >= 2 && drawingPoints.length >= 2) {
        finishDrawing(
          drawingPoints,
          snapRes.isPin
            ? {
                netName: snapRes.netName,
                netType: snapRes.netType,
                endAnchor:
                  snapRes.uid && snapRes.pinId && distFromLast < 0.5
                    ? { uid: snapRes.uid, pinId: snapRes.pinId }
                    : undefined,
              }
            : undefined
        );
        return;
      }

      if (distFromLast < 0.25) return;

      const nextPts = [...drawingPoints, snapRes.pt];
      if (snapRes.isPin) {
        finishDrawing(nextPts, {
          netName: snapRes.netName,
          netType: snapRes.netType,
          endAnchor:
            snapRes.uid && snapRes.pinId
              ? { uid: snapRes.uid, pinId: snapRes.pinId }
              : undefined,
        });
      } else {
        setDrawingPoints(nextPts);
      }
      return;
    }

    if (mode === 'pcb' && toolMode === 'text' && e.button === 0) {
      const rawMm = clientToMm(e.clientX, e.clientY);
      const sx = Math.max(
        3,
        Math.min(config.widthMm - 3, Math.round(rawMm.x / 0.5) * 0.5)
      );
      const sy = Math.max(
        3,
        Math.min(config.heightMm - 3, Math.round(rawMm.y / 0.5) * 0.5)
      );
      onSelectComponent(null);
      onSelectTrace(null);
      onSelectText?.(null);
      setEditingText({
        kind: 'newBoardText',
        xMm: Number(sx.toFixed(2)),
        yMm: Number(sy.toFixed(2)),
        title: `Tambah Teks di Papan (${sx.toFixed(1)}, ${sy.toFixed(1)} mm)`,
        placeholder: 'Contoh: 12V IN, v1.0, SENSOR A, GND',
        value: '',
      });
      return;
    }

    if (e.target === svgRef.current) {
      onSelectComponent(null);
      onSelectTrace(null);
      onSelectText?.(null);
    }
  };

  const handlePointerDownComponent = (
    e: React.PointerEvent<SVGGElement>,
    comp: PlacedComponent
  ) => {
    if (e.button === 1 || e.altKey || isPanMode || isSpacePressed) {
      // Allow drag-pan even when clicking directly on top of a component
      return;
    }
    if (mode === 'pcb' && toolMode === 'draw') {
      // Let draw clicks bubble to SVG so user can click directly onto component pins
      return;
    }
    if (mode === 'pcb' && toolMode === 'delete') {
      return;
    }
    if (mode === 'pcb' && toolMode === 'text') {
      e.stopPropagation();
      onSelectComponent(comp.uid);
      onSelectTrace(null);
      onSelectText?.(null);
      openCompTagEditor(comp);
      return;
    }
    e.stopPropagation();
    onSelectComponent(comp.uid);
    onSelectText?.(null);
    if (mode !== 'pcb' || toolMode !== 'select') return;
    if (comp.locked) return;
    onInteractionStart?.();
    setDragState({
      type: 'comp',
      uid: comp.uid,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: comp.xMm,
      origY: comp.yMm,
    });
  };

  const handlePointerDownBoardText = (
    e: React.PointerEvent<SVGGElement>,
    bt: BoardTextAnnotation
  ) => {
    if (e.button === 1 || e.altKey || isPanMode || isSpacePressed) {
      return;
    }
    if (mode !== 'pcb' || toolMode === 'draw') return;
    e.stopPropagation();
    if (toolMode === 'delete') {
      onDeleteBoardText?.(bt.id);
      return;
    }
    if (toolMode === 'text') {
      onSelectText?.(bt.id);
      openBoardTextEditor(bt);
      return;
    }
    onSelectText?.(bt.id);
    onSelectComponent(null);
    onSelectTrace(null);
    if (toolMode !== 'select') return;
    onInteractionStart?.();
    setDragState({
      type: 'board-text',
      textId: bt.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: bt.xMm,
      origY: bt.yMm,
    });
  };

  const handlePointerDownTrace = (
    e: React.PointerEvent<SVGPathElement>,
    tr: TraceSegment
  ) => {
    if (e.button === 1 || e.altKey || isPanMode || isSpacePressed) {
      return;
    }
    if (mode !== 'pcb' || toolMode === 'draw') return;
    e.stopPropagation();
    if (toolMode === 'delete') {
      onDeleteTrace(tr.id);
      return;
    }
    onSelectTrace(tr.id);
  };

  const handlePointerDownVertex = (
    e: React.PointerEvent<SVGCircleElement>,
    traceId: string,
    vertexIdx: number,
    pt: PointMm
  ) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    onInteractionStart?.();
    setDragState({
      type: 'trace-vertex',
      traceId,
      vertexIdx,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pt.x,
      origY: pt.y,
    });
  };

  const handlePointerDownMidpoint = (
    e: React.PointerEvent<SVGGElement>,
    tr: TraceSegment,
    afterIdx: number,
    midPt: PointMm
  ) => {
    e.stopPropagation();
    onInteractionStart?.();
    const nextPts = [
      ...tr.points.slice(0, afterIdx + 1),
      midPt,
      ...tr.points.slice(afterIdx + 1),
    ];
    onUpdateTrace(tr.id, { points: nextPts });
    setDragState({
      type: 'trace-vertex',
      traceId: tr.id,
      vertexIdx: afterIdx + 1,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: midPt.x,
      origY: midPt.y,
    });
  };

  const handlePointerDownResize = (
    e: React.PointerEvent<SVGElement>,
    resizeType: 'resize-r' | 'resize-b' | 'resize-br'
  ) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    onInteractionStart?.();
    setDragState({
      type: resizeType,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: config.widthMm,
      origY: config.heightMm,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const mm = clientToMm(e.clientX, e.clientY);
    setCursorMm(mm);

    if (mode === 'pcb' && toolMode === 'draw') {
      const snapRes = findSnapTarget(mm, true);
      setSnapPreview({
        pt: snapRes.pt,
        isPin: snapRes.isPin,
        label: snapRes.label,
      });
    } else if (snapPreview) {
      setSnapPreview(null);
    }

    if (!dragState) return;

    if (dragState.type === 'pan') {
      setPan({
        x: dragState.origX + (e.clientX - dragState.startClientX),
        y: dragState.origY + (e.clientY - dragState.startClientY),
      });
      return;
    }

    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const currentPxPerMm = rect.width / viewW;
    const dxMm = (e.clientX - dragState.startClientX) / currentPxPerMm;
    const dyMm = (e.clientY - dragState.startClientY) / currentPxPerMm;

    if (
      dragState.type === 'resize-r' ||
      dragState.type === 'resize-b' ||
      dragState.type === 'resize-br'
    ) {
      const nextPatch: Partial<BoardConfig> = {};
      if (dragState.type === 'resize-r' || dragState.type === 'resize-br') {
        nextPatch.widthMm = Math.max(40, Math.min(240, Math.round(dragState.origX + dxMm)));
      }
      if (dragState.type === 'resize-b' || dragState.type === 'resize-br') {
        nextPatch.heightMm = Math.max(40, Math.min(240, Math.round(dragState.origY + dyMm)));
      }
      onUpdateConfig(nextPatch);
      return;
    }

    if (
      dragState.type === 'trace-vertex' &&
      dragState.traceId !== undefined &&
      dragState.vertexIdx !== undefined
    ) {
      const tr = routed.traces.find((t) => t.id === dragState.traceId);
      if (!tr) return;
      const isStart = dragState.vertexIdx === 0;
      const isEnd = dragState.vertexIdx === tr.points.length - 1;
      const isEndpoint = isStart || isEnd;
      const snapRes = findSnapTarget(mm, isEndpoint);
      const nextPts = tr.points.map((p, idx) =>
        idx === dragState.vertexIdx ? snapRes.pt : p
      );
      const patch: Partial<TraceSegment> = { points: nextPts };
      if (isStart) {
        patch.startAnchor =
          snapRes.isPin && snapRes.uid && snapRes.pinId
            ? { uid: snapRes.uid, pinId: snapRes.pinId }
            : undefined;
      }
      if (isEnd) {
        patch.endAnchor =
          snapRes.isPin && snapRes.uid && snapRes.pinId
            ? { uid: snapRes.uid, pinId: snapRes.pinId }
            : undefined;
      }
      onUpdateTrace(tr.id, patch);
      return;
    }

    if (dragState.type === 'board-text' && dragState.textId) {
      const nx = Math.round((dragState.origX + dxMm) / 0.5) * 0.5;
      const ny = Math.round((dragState.origY + dyMm) / 0.5) * 0.5;
      const clampedX = Math.max(2, Math.min(config.widthMm - 2, Number(nx.toFixed(2))));
      const clampedY = Math.max(2, Math.min(config.heightMm - 2, Number(ny.toFixed(2))));
      onUpdateBoardText?.(dragState.textId, { xMm: clampedX, yMm: clampedY });
      return;
    }

    if (dragState.type === 'comp' && dragState.uid) {
      const comp = routed.placed.find((c) => c.uid === dragState.uid);
      const def = comp ? resolveComponentDef(comp) : undefined;
      const dims = comp && def ? getRotatedDims(def, comp.rotation) : { widthMm: 10, heightMm: 10 };

      const gridSnap = 1.27;
      const nx = Math.round((dragState.origX + dxMm) / gridSnap) * gridSnap;
      const ny = Math.round((dragState.origY + dyMm) / gridSnap) * gridSnap;

      const clampedX = Math.max(2, Math.min(config.widthMm - dims.widthMm - 2, nx));
      const clampedY = Math.max(2, Math.min(config.heightMm - dims.heightMm - 2, ny));
      onMoveComponent(dragState.uid, clampedX, clampedY);
    }
  };

  const handlePointerUp = () => {
    if (dragState && dragState.type !== 'pan') {
      onInteractionEnd?.();
    }
    setDragState(null);
  };

  const mountingHoles = useMemo(() => {
    if (!config.mountingHoles) return [];
    const inset = 3.5;
    return [
      { x: inset, y: inset },
      { x: config.widthMm - inset, y: inset },
      { x: inset, y: config.heightMm - inset },
      { x: config.widthMm - inset, y: config.heightMm - inset },
    ];
  }, [config.mountingHoles, config.widthMm, config.heightMm]);

  const maskStyle = MASK_PALETTE[config.solderMask];

  const handleDownloadTonerSvg = () => {
    const svgStr = generateTonerTransferSvgString(routed, config);
    const safeName = config.projectName.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'pcb';
    const layerTag =
      config.copperMode === '1-layer'
        ? '1layer_bottom'
        : config.printLayerMode === 'both'
        ? '2layer_top_and_bottom'
        : `2layer_${config.printLayerMode}`;
    downloadSvgString(svgStr, `${safeName}_toner_${layerTag}_1to1.svg`);
  };

  const handleDownloadTonerPng = () => {
    const svgStr = generateTonerTransferSvgString(routed, config);
    const safeName = config.projectName.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'pcb';
    const layerTag =
      config.copperMode === '1-layer'
        ? '1layer_bottom'
        : config.printLayerMode === 'both'
        ? '2layer_top_and_bottom'
        : `2layer_${config.printLayerMode}`;
    downloadPngFromSvgString(svgStr, `${safeName}_toner_${layerTag}_600dpi.png`, 16);
  };

  const handleDownloadWiringSvg = () => {
    const safeName = config.projectName.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'pcb';
    downloadSvgElement(svgRef.current, `${safeName}_layout_jalur_kabel.svg`);
  };

  const handleDownloadWiringPng = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgRef.current);
    const safeName = config.projectName.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'pcb';
    downloadPngFromSvgString(raw, `${safeName}_layout_jalur_kabel.png`, 14);
  };

  return (
    <div className="relative flex flex-col h-full w-full overflow-hidden bg-[#080B10]">
      {/* Viewport Primary Header Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2 border-b border-slate-800/80 bg-[#0D1119]">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="font-mono-tabular text-slate-200 font-medium">
              {config.widthMm}×{config.heightMm} mm
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {routed.placed.length} Part · {routed.traces.length} Jalur
            </span>
          </div>

          {(mode === 'pcb' || mode === 'toner') && (
            <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-800 rounded-md p-0.5">
              <button
                onClick={() =>
                  onUpdateConfig({
                    copperMode: '1-layer',
                    visibleLayer: 'all',
                    printLayerMode: 'bottom',
                  })
                }
                className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap shrink-0 ${
                  config.copperMode === '1-layer'
                    ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                1-Layer
              </button>
              <button
                onClick={() =>
                  onUpdateConfig({
                    copperMode: '2-layer',
                    visibleLayer: 'all',
                    printLayerMode: 'both',
                  })
                }
                className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap shrink-0 ${
                  config.copperMode === '2-layer'
                    ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                2-Layer
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {mode === 'pcb' && (
            <>
              {/* DRC Status + Auto-Fix */}
              <button
                onClick={onFixConflicts}
                disabled={routed.traces.length === 0}
                title="Cek & perbaiki jalur PCB yang bersinggungan secara otomatis"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                  conflicts.length > 0
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 hover:bg-amber-500/30'
                    : 'bg-slate-900 border-slate-800 text-emerald-400 hover:bg-slate-800'
                }`}
              >
                {conflicts.length === 0 ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                )}
                <span className="font-mono-tabular">
                  {conflicts.length === 0
                    ? 'DRC Aman'
                    : `${conflicts.length} Persinggungan · Perbaiki`}
                </span>
              </button>

              {/* Tampilan PCB Popover (Solder Mask, Layer View, Silkscreen, Plat Ground) */}
              <div className="relative" ref={appearanceMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowAppearanceMenu((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    showAppearanceMenu
                      ? 'bg-slate-800 border-cyan-500/50 text-cyan-200'
                      : 'bg-slate-900 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                  }`}
                  title="Atur warna solder mask, layer tampil, silkscreen, dan plat ground"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0"
                    style={{ backgroundColor: maskStyle.border }}
                  />
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  Tampilan
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>

                {showAppearanceMenu && (
                  <div className="absolute right-0 mt-1.5 w-64 rounded-lg border border-slate-700/90 bg-[#0D1119] shadow-2xl p-3 space-y-3 z-30">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                        Warna Solder Mask
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {(['green', 'black', 'blue', 'red'] as SolderMaskColor[]).map((col) => {
                          const label =
                            col === 'green'
                              ? 'Hijau'
                              : col === 'black'
                              ? 'Hitam'
                              : col === 'blue'
                              ? 'Biru'
                              : 'Merah';
                          return (
                            <button
                              key={col}
                              type="button"
                              onClick={() => onUpdateConfig({ solderMask: col })}
                              className={`flex flex-col items-center gap-1 py-1.5 px-1 rounded border text-[10px] transition-colors ${
                                config.solderMask === col
                                  ? 'bg-slate-800 border-cyan-400 text-white font-semibold'
                                  : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-white/25"
                                style={{ backgroundColor: MASK_PALETTE[col].border }}
                              />
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {config.copperMode === '2-layer' && (
                      <div className="pt-2 border-t border-slate-800/80">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                          Filter Layer Tembaga
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          <button
                            type="button"
                            onClick={() => onUpdateConfig({ visibleLayer: 'all' })}
                            className={`px-1.5 py-1 text-[11px] rounded border transition-colors ${
                              config.visibleLayer === 'all'
                                ? 'bg-slate-800 border-cyan-400 text-white font-medium'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Semua
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateConfig({ visibleLayer: 'F.Cu' })}
                            className={`px-1.5 py-1 text-[11px] rounded border transition-colors ${
                              config.visibleLayer === 'F.Cu'
                                ? 'bg-orange-500/20 border-orange-400 text-orange-200 font-medium'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-orange-300'
                            }`}
                          >
                            Top
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateConfig({ visibleLayer: 'B.Cu' })}
                            className={`px-1.5 py-1 text-[11px] rounded border transition-colors ${
                              config.visibleLayer === 'B.Cu'
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-sky-300'
                            }`}
                          >
                            Bottom
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                        <span>Tampilkan Silkscreen</span>
                        <input
                          type="checkbox"
                          checked={config.showSilkscreen}
                          onChange={(e) =>
                            onUpdateConfig({ showSilkscreen: e.target.checked })
                          }
                          className="rounded border-slate-700 bg-slate-900 text-cyan-500"
                        />
                      </label>

                      <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                        <span>Plat Ground (Copper Pour)</span>
                        <input
                          type="checkbox"
                          checked={config.groundPlane}
                          onChange={(e) =>
                            onUpdateConfig({ groundPlane: e.target.checked })
                          }
                          className="rounded border-slate-700 bg-slate-900 text-sky-500"
                        />
                      </label>

                      <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                        <span>Hubungkan GND ke Plat</span>
                        <input
                          type="checkbox"
                          checked={config.groundPlane && config.connectGndToPlane}
                          onChange={(e) =>
                            onUpdateConfig(
                              e.target.checked
                                ? { groundPlane: true, connectGndToPlane: true }
                                : { connectGndToPlane: false }
                            )
                          }
                          className="rounded border-slate-700 bg-slate-900 text-emerald-500"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {onRunAiRouteValidate && (
                <button
                  onClick={onRunAiRouteValidate}
                  disabled={isValidatingAi || routed.placed.length === 0}
                  title="Evaluasi dan optimasi routing PCB menggunakan AI"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border bg-indigo-500/15 border-indigo-500/45 text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  {isValidatingAi ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {isValidatingAi ? 'AI Routing...' : 'AI Routing'}
                </button>
              )}

              {onToggleSim && (
                <button
                  onClick={onToggleSim}
                  disabled={routed.placed.length === 0}
                  title="Aktifkan simulasi aliran arus & tegangan langsung di papan PCB"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                    simActive
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Zap className={`w-3.5 h-3.5 ${simActive ? 'text-amber-300' : ''}`} />
                  {simActive ? 'Simulasi: ON' : 'Simulasi: OFF'}
                </button>
              )}
            </>
          )}

          {mode === 'toner' && (
            <>
              {config.copperMode === '2-layer' && (
                <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md p-0.5">
                  <button
                    onClick={() => onUpdateConfig({ printLayerMode: 'top' })}
                    className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                      config.printLayerMode === 'top'
                        ? 'bg-slate-800 text-orange-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Cetak Top (F.Cu)
                  </button>
                  <button
                    onClick={() => onUpdateConfig({ printLayerMode: 'bottom' })}
                    className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                      config.printLayerMode === 'bottom'
                        ? 'bg-slate-800 text-sky-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Cetak Bottom (B.Cu)
                  </button>
                  <button
                    onClick={() => onUpdateConfig({ printLayerMode: 'both' })}
                    className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                      config.printLayerMode === 'both'
                        ? 'bg-slate-800 text-cyan-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    2 Layer
                  </button>
                </div>
              )}

              <button
                onClick={() => onUpdateConfig({ mirrorToner: !config.mirrorToner })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  config.mirrorToner
                    ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                {config.mirrorToner ? 'Mirror Aktif' : 'Normal'}
              </button>
              <button
                onClick={() => onUpdateConfig({ showDrillGuides: !config.showDrillGuides })}
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  config.showDrillGuides
                    ? 'bg-slate-800 border-slate-700 text-slate-100'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
              >
                Titik Bor
              </button>
              <button
                onClick={() => onUpdateConfig({ groundPlane: !config.groundPlane })}
                title="Sertakan plat ground (copper pour) pada hasil cetak toner"
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  config.groundPlane
                    ? 'bg-sky-500/15 border-sky-500/45 text-sky-300 font-medium'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
              >
                Plat Ground
              </button>
              <button
                onClick={() =>
                  onUpdateConfig(
                    config.groundPlane && config.connectGndToPlane
                      ? { connectGndToPlane: false }
                      : { groundPlane: true, connectGndToPlane: true }
                  )
                }
                title="Hubungkan otomatis semua port, pinout & GPIO berlambang GND langsung ke plat ground"
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  config.groundPlane && config.connectGndToPlane
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300 font-medium'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                GND ke Plat
              </button>
              <button
                onClick={handleDownloadTonerSvg}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                SVG 1:1
              </button>
              <button
                onClick={handleDownloadTonerPng}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                PNG 600DPI
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak 1:1
              </button>
            </>
          )}

          {mode === 'wiring' && (
            <>
              <button
                onClick={handleDownloadWiringSvg}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Layout SVG
              </button>
              <button
                onClick={handleDownloadWiringPng}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh PNG
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tier 2 CAD Tool & Contextual Selection Strip (PCB Design Mode) */}
      {mode === 'pcb' && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-3.5 py-1.5 border-b border-slate-800/80 bg-[#0A0E15]">
          <div className="flex items-center gap-2 flex-wrap">
            {/* Core Drawing & Edit Tools */}
            <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-800 rounded-md p-0.5">
              <button
                onClick={() => onChangeToolMode('select')}
                title="Pilih & geser komponen atau jalur"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  toolMode === 'select'
                    ? 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                Pilih
              </button>
              <button
                onClick={() => onChangeToolMode('draw')}
                title="Draw Lines: gambar jalur PCB secara manual"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  toolMode === 'draw'
                    ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                Draw Lines
              </button>
              <button
                onClick={() => onChangeToolMode('edit')}
                title="Edit Jalur: geser titik atau tambah belokan jalur"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  toolMode === 'edit'
                    ? 'bg-amber-500/20 text-amber-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Spline className="w-3.5 h-3.5" />
                Edit Jalur
              </button>
              <button
                onClick={() => onChangeToolMode('text')}
                title="Input Teks & Tag Komponen (Shortcut: T) — klik komponen untuk tag nilai atau klik papan untuk teks silkscreen"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  toolMode === 'text'
                    ? 'bg-emerald-500/20 text-emerald-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                Teks / Tag
              </button>
              <button
                onClick={() => onChangeToolMode('delete')}
                title="Hapus Jalur / Teks: klik jalur atau teks PCB untuk menghapus"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                  toolMode === 'delete'
                    ? 'bg-rose-500/20 text-rose-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                Hapus
              </button>
            </div>

            {/* Draw Layer Picker (2-layer mode when Draw Lines active) */}
            {toolMode === 'draw' && config.copperMode === '2-layer' && (
              <div className="flex items-center gap-0.5 bg-slate-900 border border-slate-800 rounded-md p-0.5">
                <button
                  onClick={() => onChangeDrawLayer('F.Cu')}
                  className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                    drawLayer === 'F.Cu'
                      ? 'bg-orange-500/20 text-orange-300 font-medium'
                      : 'text-slate-400 hover:text-orange-300'
                  }`}
                >
                  Top
                </button>
                <button
                  onClick={() => onChangeDrawLayer('B.Cu')}
                  className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
                    drawLayer === 'B.Cu'
                      ? 'bg-sky-500/20 text-sky-300 font-medium'
                      : 'text-slate-400 hover:text-sky-300'
                  }`}
                >
                  Bottom
                </button>
              </div>
            )}

            {/* Draw Trace Width Quick Config (when Draw Lines active) */}
            {toolMode === 'draw' && (() => {
              const isPowerDraw =
                drawingNet?.netType === 'power_12v' ||
                drawingNet?.netType === 'power_5v' ||
                drawingNet?.netType === 'power_3v3' ||
                drawingNet?.netType === 'gnd';
              const currentDrawW = isPowerDraw
                ? (config.powerTraceWidthMm ?? Math.max(config.traceWidthMm, 0.8))
                : config.traceWidthMm;
              const updateDrawW = (nextVal: number) => {
                const clamped = Number(Math.max(0.15, Math.min(5.0, nextVal)).toFixed(2));
                onUpdateConfig(
                  isPowerDraw ? { powerTraceWidthMm: clamped } : { traceWidthMm: clamped }
                );
              };
              return (
                <div
                  className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md px-1.5 py-0.5"
                  title={
                    isPowerDraw
                      ? 'Ketebalan jalur daya/GND yang sedang digambar (mm)'
                      : 'Ketebalan jalur yang akan digambar (mm)'
                  }
                >
                  <span className="text-[11px] text-slate-400">Tebal:</span>
                  <button
                    type="button"
                    onClick={() => updateDrawW(currentDrawW - 0.1)}
                    className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-slate-800"
                    title="Perkecil ketebalan jalur (-0.1 mm)"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="text-[11px] font-mono-tabular text-cyan-300 min-w-[44px] text-center">
                    {currentDrawW.toFixed(2)}mm
                  </span>
                  <button
                    type="button"
                    onClick={() => updateDrawW(currentDrawW + 0.1)}
                    className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-slate-800"
                    title="Perbesar ketebalan jalur (+0.1 mm)"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              );
            })()}

            {/* Active Polyline Confirm / Cancel Buttons */}
            {toolMode === 'draw' && drawingPoints.length > 0 && (
              <div className="flex items-center gap-1">
                {drawingPoints.length >= 2 && (
                  <button
                    onClick={() => finishDrawing(drawingPoints)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30 whitespace-nowrap shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Selesai
                  </button>
                )}
                <button
                  onClick={cancelDrawing}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded bg-slate-800 border border-slate-700 text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  Batal
                </button>
              </div>
            )}
          </div>

          {/* Contextual Selection Actions */}
          {(selectedUid || selectedTextId || selectedTraceId) && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {selectedUid && (() => {
                const selectedCompObj = routed.placed.find((c) => c.uid === selectedUid);
                const isLocked = Boolean(selectedCompObj?.locked);
                return (
                  <>
                    <button
                      onClick={() => onToggleLockComponent?.(selectedUid)}
                      title={
                        isLocked
                          ? 'Buka kunci posisi komponen agar bisa digeser (L)'
                          : 'Kunci posisi komponen agar tidak bergeser saat edit atau Susun Otomatis (L)'
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        isLocked
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-amber-200'
                      }`}
                    >
                      {isLocked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                      {isLocked ? 'Terkunci' : 'Kunci'}
                    </button>
                    <button
                      onClick={() => {
                        if (selectedCompObj) openCompTagEditor(selectedCompObj);
                      }}
                      title="Tag nilai atau teks pada komponen terpilih (contoh: 10kΩ, 470µF, LED Power)"
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      Tag Nilai
                    </button>
                    <button
                      onClick={() => onRotateComponent(selectedUid)}
                      disabled={isLocked}
                      title={
                        isLocked
                          ? 'Komponen sedang terkunci — buka kunci untuk memutar'
                          : 'Putar komponen 90°'
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Putar 90°
                    </button>
                  </>
                );
              })()}

              {selectedTextId && (
                <button
                  onClick={() => onDeleteBoardText?.(selectedTextId)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Teks
                </button>
              )}

              {selectedTraceId && (() => {
                const selTrace = routed.traces.find((t) => t.id === selectedTraceId);
                return (
                  <>
                    {selTrace && (
                      <div
                        className="flex items-center gap-1 bg-slate-900 border border-cyan-500/40 rounded-md px-1.5 py-0.5"
                        title="Ubah ketebalan jalur terpilih (mm)"
                      >
                        <span className="text-[11px] text-slate-400">Tebal:</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTrace(selTrace.id, {
                              widthMm: Number(Math.max(0.15, selTrace.widthMm - 0.1).toFixed(2)),
                            })
                          }
                          className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-slate-800"
                          title="Perkecil ketebalan jalur (-0.1 mm)"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-[11px] font-mono-tabular text-cyan-300 min-w-[44px] text-center">
                          {selTrace.widthMm.toFixed(2)}mm
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTrace(selTrace.id, {
                              widthMm: Number(Math.min(5.0, selTrace.widthMm + 0.1).toFixed(2)),
                            })
                          }
                          className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-slate-800"
                          title="Perbesar ketebalan jalur (+0.1 mm)"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    <button
                      onClick={() => onDeleteTrace(selectedTraceId)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus Jalur
                    </button>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Pinned Viewport Wrapper (keeps floating Zoom HUD & Legends stationary during scroll/zoom) */}
      <div
        className={`relative flex-1 min-h-0 overflow-hidden ${
          isToner ? 'bg-slate-200 print-only-sheet' : isWiring ? 'bg-[#0C121E]' : 'bg-[#080B10]'
        }`}
      >
        {/* Scrollable CAD / Paper Viewport */}
        <div
          ref={viewportRef}
          onPointerDown={(e) => {
            if (e.target === viewportRef.current || isPanMode || isSpacePressed || e.button === 1 || (e.button === 0 && e.altKey)) {
              if (e.button === 1 || e.altKey || isPanMode || isSpacePressed) {
                setDragState({
                  type: 'pan',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                });
              }
            }
          }}
          onPointerMove={(e) => {
            if (dragState?.type === 'pan') {
              setPan({
                x: dragState.origX + (e.clientX - dragState.startClientX),
                y: dragState.origY + (e.clientY - dragState.startClientY),
              });
            }
          }}
          onPointerUp={handlePointerUp}
          className={`w-full h-full overflow-auto flex items-center justify-center ${
            dragState?.type === 'pan'
              ? 'cursor-grabbing'
              : isPanMode || isSpacePressed
              ? 'cursor-grab'
              : ''
          }`}
        >
          <div
            className="flex items-center justify-center p-6 min-w-full min-h-full"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px)`,
              transition: dragState ? 'none' : 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <svg
              ref={svgRef}
              viewBox={`${-padMargin} ${-padMargin} ${viewW} ${viewH}`}
              className={`select-none shrink-0 ${
                dragState?.type === 'pan'
                  ? 'cursor-grabbing'
                  : isPanMode || isSpacePressed
                  ? 'cursor-grab'
                  : mode === 'pcb'
                  ? toolMode === 'draw'
                    ? 'cursor-crosshair'
                    : toolMode === 'text'
                    ? 'cursor-text'
                    : toolMode === 'delete'
                    ? 'cursor-not-allowed'
                    : 'cursor-default'
                  : 'cursor-default'
              } ${isToner ? 'shadow-xl bg-white' : ''}`}
              style={{
                width: `${viewW * pxPerMm}px`,
                height: `${viewH * pxPerMm}px`,
              }}
              onPointerDown={handlePointerDownSvg}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              handlePointerUp();
              setSnapPreview(null);
            }}
            onContextMenu={(e) => {
              if (toolMode === 'draw' && drawingPoints.length > 0) {
                e.preventDefault();
                cancelDrawing();
              }
            }}
          >
            <defs>
              {/* 2.54mm standard pitch grid pattern */}
              <pattern
                id="pcb-grid-minor"
                width="2.54"
                height="2.54"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 2.54 0 L 0 0 0 2.54"
                  fill="none"
                  stroke={isWiring ? 'rgba(148,163,184,0.08)' : maskStyle.grid}
                  strokeWidth="0.08"
                />
              </pattern>
              <pattern
                id="pcb-grid-major"
                width="12.7"
                height="12.7"
                patternUnits="userSpaceOnUse"
              >
                <rect width="12.7" height="12.7" fill="url(#pcb-grid-minor)" />
                <path
                  d="M 12.7 0 L 0 0 0 12.7"
                  fill="none"
                  stroke={isWiring ? 'rgba(148,163,184,0.16)' : 'rgba(255,255,255,0.12)'}
                  strokeWidth="0.14"
                />
              </pattern>
            </defs>

            {/* Dedicated Layer-Separated Rendering for Toner Transfer Mode */}
            {isToner ? (
              <>
                <rect
                  x={-padMargin}
                  y={-padMargin}
                  width={viewW}
                  height={viewH}
                  fill="#ffffff"
                />
                {(() => {
                  const sheetsToRender: Array<{
                    layer: 'F.Cu' | 'B.Cu';
                    offsetX: number;
                    offsetY: number;
                  }> = [];

                  if (config.copperMode === '1-layer' || config.printLayerMode === 'bottom') {
                    sheetsToRender.push({ layer: 'B.Cu', offsetX: 0, offsetY: 0 });
                  } else if (config.printLayerMode === 'top') {
                    sheetsToRender.push({ layer: 'F.Cu', offsetX: 0, offsetY: 0 });
                  } else {
                    sheetsToRender.push({ layer: 'F.Cu', offsetX: 0, offsetY: 0 });
                    sheetsToRender.push({
                      layer: 'B.Cu',
                      offsetX: stackTonerVertically ? 0 : config.widthMm + tonerGap,
                      offsetY: stackTonerVertically ? config.heightMm + tonerGap : 0,
                    });
                  }

                  return sheetsToRender.map(({ layer, offsetX, offsetY }) => {
                    const shouldMirror =
                      config.copperMode === '2-layer' && config.printLayerMode === 'both'
                        ? layer === 'F.Cu'
                          ? config.mirrorToner
                          : !config.mirrorToner
                        : config.mirrorToner;
                    const tx = (x: number) => offsetX + (shouldMirror ? config.widthMm - x : x);
                    const ty = (y: number) => offsetY + y;
                    const layerTraces = routed.traces.filter((t) => t.layer === layer);

                    return (
                      <g key={`toner-sheet-${layer}`}>
                        {/* Board Outline */}
                        <rect
                          x={offsetX}
                          y={offsetY}
                          width={config.widthMm}
                          height={config.heightMm}
                          fill="#ffffff"
                          stroke="#000000"
                          strokeWidth="0.3"
                        />
                        {/* Corner Crop Marks */}
                        {[
                          [offsetX, offsetY, -1, -1],
                          [offsetX + config.widthMm, offsetY, 1, -1],
                          [offsetX, offsetY + config.heightMm, -1, 1],
                          [offsetX + config.widthMm, offsetY + config.heightMm, 1, 1],
                        ].map(([cx, cy, sx, sy], idx) => (
                          <g key={idx}>
                            <line
                              x1={cx}
                              y1={cy}
                              x2={cx + sx * 3.2}
                              y2={cy}
                              stroke="#000000"
                              strokeWidth="0.2"
                            />
                            <line
                              x1={cx}
                              y1={cy}
                              x2={cx}
                              y2={cy + sy * 3.2}
                              stroke="#000000"
                              strokeWidth="0.2"
                            />
                          </g>
                        ))}

                        {/* Perimeter Ground Pour (Plat Ground) with Isolation Clearance & Optional GND-to-Plane Tie */}
                        {config.groundPlane && (() => {
                          const maskId = `toner-gnd-mask-${layer.replace('.', '')}`;
                          const smdLayer: 'F.Cu' | 'B.Cu' =
                            config.copperMode === '1-layer' ? 'B.Cu' : 'F.Cu';
                          const tieGndToPlane = config.groundPlane && config.connectGndToPlane;
                          const clr = 0.5;
                          return (
                            <g>
                              <defs>
                                <mask id={maskId}>
                                  <rect
                                    x={offsetX + 1.1}
                                    y={offsetY + 1.1}
                                    width={Math.max(1, config.widthMm - 2.2)}
                                    height={Math.max(1, config.heightMm - 2.2)}
                                    rx={0.9}
                                    fill="#ffffff"
                                  />
                                  {tieGndToPlane &&
                                    routed.placed.map((comp) => {
                                      const def = resolveComponentDef(comp);
                                      if (!def) return null;
                                      const isRot90 = comp.rotation === 90 || comp.rotation === 270;
                                      return def.pins.map((pin) => {
                                        if (pin.drillMm === 0 && layer !== smdLayer) return null;
                                        if (!isGndPin(comp, pin)) return null;
                                        const pos = getPinWorldPos(comp, pin);
                                        const px = tx(pos.x);
                                        const py = ty(pos.y);
                                        const rawW = pin.padW ?? pin.padMm;
                                        const rawH = pin.padH ?? pin.padMm;
                                        const pw = isRot90 ? rawH : rawW;
                                        const ph = isRot90 ? rawW : rawH;
                                        const rClr = Math.max(pw, ph) / 2 + clr;
                                        return (
                                          <g key={`tgclr-${comp.uid}-${pin.id}`}>
                                            <circle cx={px} cy={py} r={rClr} fill="#000000" />
                                            <line x1={px - rClr - 0.15} y1={py} x2={px + rClr + 0.15} y2={py} stroke="#ffffff" strokeWidth={0.48} />
                                            <line x1={px} y1={py - rClr - 0.15} x2={px} y2={py + rClr + 0.15} stroke="#ffffff" strokeWidth={0.48} />
                                          </g>
                                        );
                                      });
                                    })}
                                  {layerTraces
                                    .filter((t) => (!tieGndToPlane || t.netType !== 'gnd') && t.points.length >= 2)
                                    .map((tr) => {
                                      const d = tr.points
                                        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${tx(pt.x)} ${ty(pt.y)}`)
                                        .join(' ');
                                      return (
                                        <path
                                          key={`tmask-${tr.id}`}
                                          d={d}
                                          fill="none"
                                          stroke="#000000"
                                          strokeWidth={tr.widthMm + clr * 2}
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                        />
                                      );
                                    })}
                                  {routed.placed.map((comp) => {
                                    const def = resolveComponentDef(comp);
                                    if (!def) return null;
                                    const isRot90 = comp.rotation === 90 || comp.rotation === 270;
                                    return def.pins.map((pin) => {
                                      if (pin.drillMm === 0 && layer !== smdLayer) return null;
                                      if (tieGndToPlane && isGndPin(comp, pin)) return null;
                                      const pos = getPinWorldPos(comp, pin);
                                      const px = tx(pos.x);
                                      const py = ty(pos.y);
                                      const rawW = pin.padW ?? pin.padMm;
                                      const rawH = pin.padH ?? pin.padMm;
                                      const pw = isRot90 ? rawH : rawW;
                                      const ph = isRot90 ? rawW : rawH;
                                      if (pin.drillMm === 0 || pin.padShape === 'rect') {
                                        return (
                                          <rect
                                            key={`tpclr-${comp.uid}-${pin.id}`}
                                            x={px - pw / 2 - clr}
                                            y={py - ph / 2 - clr}
                                            width={pw + clr * 2}
                                            height={ph + clr * 2}
                                            rx={0.35}
                                            fill="#000000"
                                          />
                                        );
                                      }
                                      return (
                                        <circle
                                          key={`tpclr-${comp.uid}-${pin.id}`}
                                          cx={px}
                                          cy={py}
                                          r={pin.padMm / 2 + clr}
                                          fill="#000000"
                                        />
                                      );
                                    });
                                  })}
                                  {routed.vias
                                    .filter((v) => !(tieGndToPlane && v.netName === 'GND'))
                                    .map((via) => (
                                      <circle
                                        key={`tvclr-${via.id}`}
                                        cx={tx(via.xMm)}
                                        cy={ty(via.yMm)}
                                        r={via.padMm / 2 + clr}
                                        fill="#000000"
                                      />
                                    ))}
                                  {mountingHoles.map((mh, i) => (
                                    <circle
                                      key={`tmhclr-${i}`}
                                      cx={tx(mh.x)}
                                      cy={ty(mh.y)}
                                      r={2.9}
                                      fill="#000000"
                                    />
                                  ))}
                                </mask>
                              </defs>
                              <rect
                                x={offsetX + 1.1}
                                y={offsetY + 1.1}
                                width={Math.max(1, config.widthMm - 2.2)}
                                height={Math.max(1, config.heightMm - 2.2)}
                                rx={0.9}
                                fill="#000000"
                                mask={`url(#${maskId})`}
                              />
                            </g>
                          );
                        })()}

                        {/* Mounting Holes */}
                        {mountingHoles.map((mh, i) => {
                          const mx = tx(mh.x);
                          const my = ty(mh.y);
                          return (
                            <g key={`tmh-${i}`}>
                              <circle cx={mx} cy={my} r={1.6} fill="none" stroke="#000000" strokeWidth="0.25" />
                              <line x1={mx - 2.2} y1={my} x2={mx + 2.2} y2={my} stroke="#000000" strokeWidth="0.18" />
                              <line x1={mx} y1={my - 2.2} x2={mx} y2={my + 2.2} stroke="#000000" strokeWidth="0.18" />
                            </g>
                          );
                        })}

                        {/* ONLY Traces Belonging to This Specific Copper Layer */}
                        {layerTraces.map((tr) => {
                          if (tr.points.length < 2) return null;
                          const d = tr.points
                            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${tx(pt.x)} ${ty(pt.y)}`)
                            .join(' ');
                          return (
                            <path
                              key={tr.id}
                              d={d}
                              fill="none"
                              stroke="#000000"
                              strokeWidth={tr.widthMm}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          );
                        })}

                        {/* Layer-Aware Component Pads (THT on both sides; SMD only on smdLayer) */}
                        {routed.placed.map((comp) => {
                          const def = resolveComponentDef(comp);
                          if (!def) return null;
                          const smdLayer: 'F.Cu' | 'B.Cu' =
                            config.copperMode === '1-layer' ? 'B.Cu' : 'F.Cu';
                          const isRot90 = comp.rotation === 90 || comp.rotation === 270;

                          return def.pins.map((pin) => {
                            if (pin.drillMm === 0 && layer !== smdLayer) {
                              return null;
                            }
                            const pos = getPinWorldPos(comp, pin);
                            const px = tx(pos.x);
                            const py = ty(pos.y);

                            if (pin.drillMm === 0 || pin.padShape === 'rect') {
                              const rawW = pin.padW ?? pin.padMm;
                              const rawH = pin.padH ?? pin.padMm;
                              const pw = isRot90 ? rawH : rawW;
                              const ph = isRot90 ? rawW : rawH;
                              return (
                                <g key={`tpad-${layer}-${comp.uid}-${pin.id}`}>
                                  <rect
                                    x={px - pw / 2}
                                    y={py - ph / 2}
                                    width={pw}
                                    height={ph}
                                    rx={Math.min(0.18, pw * 0.12, ph * 0.12)}
                                    fill="#000000"
                                  />
                                  {config.showDrillGuides && pin.drillMm > 0 && (
                                    <circle
                                      cx={px}
                                      cy={py}
                                      r={Math.min(0.32, pin.drillMm * 0.35)}
                                      fill="#ffffff"
                                    />
                                  )}
                                </g>
                              );
                            }

                            return (
                              <g key={`tpad-${layer}-${comp.uid}-${pin.id}`}>
                                <circle cx={px} cy={py} r={pin.padMm / 2} fill="#000000" />
                                {config.showDrillGuides && pin.drillMm > 0 && (
                                  <circle
                                    cx={px}
                                    cy={py}
                                    r={Math.min(0.32, pin.drillMm * 0.35)}
                                    fill="#ffffff"
                                  />
                                )}
                              </g>
                            );
                          });
                        })}

                        {/* Shared Vias */}
                        {routed.vias.map((via) => {
                          const vx = tx(via.xMm);
                          const vy = ty(via.yMm);
                          return (
                            <g key={`tvia-${layer}-${via.id}`}>
                              <circle cx={vx} cy={vy} r={via.padMm / 2} fill="#000000" />
                              {config.showDrillGuides && (
                                <circle cx={vx} cy={vy} r={0.22} fill="#ffffff" />
                              )}
                            </g>
                          );
                        })}

                        {/* Sheet Header & 10mm Calibration Bar */}
                        <text
                          x={offsetX}
                          y={offsetY - 1.8}
                          fontSize="2.4"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#000000"
                        >
                          {layer === 'F.Cu' ? 'LAYER TOP (F.Cu)' : 'LAYER BOTTOM (B.Cu)'} ·{' '}
                          {layerTraces.length} Jalur · {shouldMirror ? 'MIRROR' : 'NORMAL'}
                        </text>
                        <text
                          x={offsetX}
                          y={offsetY + config.heightMm + 4.2}
                          fontSize="2.0"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#000000"
                        >
                          {config.projectName} | {config.widthMm}×{config.heightMm}mm | SKALA 1:1
                        </text>
                        <line
                          x1={offsetX + config.widthMm - 12}
                          y1={offsetY + config.heightMm + 3.4}
                          x2={offsetX + config.widthMm - 2}
                          y2={offsetY + config.heightMm + 3.4}
                          stroke="#000000"
                          strokeWidth="0.35"
                        />
                        <line
                          x1={offsetX + config.widthMm - 12}
                          y1={offsetY + config.heightMm + 2.4}
                          x2={offsetX + config.widthMm - 12}
                          y2={offsetY + config.heightMm + 4.4}
                          stroke="#000000"
                          strokeWidth="0.25"
                        />
                        <line
                          x1={offsetX + config.widthMm - 2}
                          y1={offsetY + config.heightMm + 2.4}
                          x2={offsetX + config.widthMm - 2}
                          y2={offsetY + config.heightMm + 4.4}
                          stroke="#000000"
                          strokeWidth="0.25"
                        />
                        <text
                          x={offsetX + config.widthMm - 7}
                          y={offsetY + config.heightMm + 6.0}
                          textAnchor="middle"
                          fontSize="1.7"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#000000"
                        >
                          10 mm Kalibrasi
                        </text>
                      </g>
                    );
                  });
                })()}
              </>
            ) : (
              <>
                <rect
                  x={0}
                  y={0}
                  width={config.widthMm}
                  height={config.heightMm}
                  rx="1.5"
                  fill={isWiring ? '#0F172A' : maskStyle.bg}
                  stroke={isWiring ? '#334155' : maskStyle.border}
                  strokeWidth="0.45"
                />
                <rect
                  x={0}
                  y={0}
                  width={config.widthMm}
                  height={config.heightMm}
                  rx="1.5"
                  fill="url(#pcb-grid-major)"
                />

                {/* Ruler Calibration Ticks along Top & Left edges */}
                <g opacity={0.6}>
                  {Array.from({ length: Math.floor(config.widthMm / 10) + 1 }).map((_, i) => {
                    const mm = i * 10;
                    return (
                      <g key={`rx-${mm}`}>
                        <line x1={mm} y1={-1.8} x2={mm} y2={0} stroke="#64748b" strokeWidth="0.2" />
                        <text
                          x={mm}
                          y={-2.4}
                          textAnchor="middle"
                          fontSize="2.1"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#94a3b8"
                        >
                          {mm}
                        </text>
                      </g>
                    );
                  })}
                  {Array.from({ length: Math.floor(config.heightMm / 10) + 1 }).map((_, i) => {
                    const mm = i * 10;
                    return (
                      <g key={`ry-${mm}`}>
                        <line x1={-1.8} y1={mm} x2={0} y2={mm} stroke="#64748b" strokeWidth="0.2" />
                        <text
                          x={-2.4}
                          y={mm + 0.7}
                          textAnchor="end"
                          fontSize="2.1"
                          fontFamily="JetBrains Mono, monospace"
                          fill="#94a3b8"
                        >
                          {mm}
                        </text>
                      </g>
                    );
                  })}
                </g>

                {/* Mounting Holes M3 */}
                {mountingHoles.map((mh, i) => (
                  <g key={`mh-${i}`}>
                    <circle cx={mh.x} cy={mh.y} r={2.6} fill="#d97706" opacity={0.85} />
                    <circle cx={mh.x} cy={mh.y} r={1.6} fill="#080B10" stroke="#94a3b8" strokeWidth="0.2" />
                  </g>
                ))}

                {/* Perimeter Ground Plane (Plat Ground / Copper Pour) in PCB View */}
                {mode === 'pcb' && config.groundPlane && (() => {
                  const layersToPour: Array<'B.Cu' | 'F.Cu'> =
                    config.copperMode === '2-layer' ? ['B.Cu', 'F.Cu'] : ['B.Cu'];
                  const smdLayer: 'F.Cu' | 'B.Cu' =
                    config.copperMode === '1-layer' ? 'B.Cu' : 'F.Cu';
                  const tieGndToPlane = config.groundPlane && config.connectGndToPlane;
                  const clr = 0.5;

                  return layersToPour.map((layer) => {
                    if (
                      config.copperMode === '2-layer' &&
                      config.visibleLayer !== 'all' &&
                      config.visibleLayer !== layer
                    ) {
                      return null;
                    }
                    const maskId = `pcb-gnd-mask-${layer.replace('.', '')}`;
                    const layerTraces = routed.traces.filter((t) => t.layer === layer);

                    return (
                      <g key={`gnd-pour-${layer}`} pointerEvents="none">
                        <defs>
                          <mask id={maskId}>
                            <rect
                              x={1.1}
                              y={1.1}
                              width={Math.max(1, config.widthMm - 2.2)}
                              height={Math.max(1, config.heightMm - 2.2)}
                              rx={0.9}
                              fill="#ffffff"
                            />
                            {tieGndToPlane &&
                              routed.placed.map((comp) => {
                                const def = resolveComponentDef(comp);
                                if (!def) return null;
                                const isRot90 = comp.rotation === 90 || comp.rotation === 270;
                                return def.pins.map((pin) => {
                                  if (pin.drillMm === 0 && layer !== smdLayer) return null;
                                  if (!isGndPin(comp, pin)) return null;
                                  const pos = getPinWorldPos(comp, pin);
                                  const rawW = pin.padW ?? pin.padMm;
                                  const rawH = pin.padH ?? pin.padMm;
                                  const pw = isRot90 ? rawH : rawW;
                                  const ph = isRot90 ? rawW : rawH;
                                  const rClr = Math.max(pw, ph) / 2 + clr;
                                  return (
                                    <g key={`pgclr-${comp.uid}-${pin.id}`}>
                                      <circle cx={pos.x} cy={pos.y} r={rClr} fill="#000000" />
                                      <line x1={pos.x - rClr - 0.15} y1={pos.y} x2={pos.x + rClr + 0.15} y2={pos.y} stroke="#ffffff" strokeWidth={0.48} />
                                      <line x1={pos.x} y1={pos.y - rClr - 0.15} x2={pos.x} y2={pos.y + rClr + 0.15} stroke="#ffffff" strokeWidth={0.48} />
                                    </g>
                                  );
                                });
                              })}
                            {layerTraces
                              .filter((t) => (!tieGndToPlane || t.netType !== 'gnd') && t.points.length >= 2)
                              .map((tr) => {
                                const d = tr.points
                                  .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
                                  .join(' ');
                                return (
                                  <path
                                    key={`pmask-${tr.id}`}
                                    d={d}
                                    fill="none"
                                    stroke="#000000"
                                    strokeWidth={tr.widthMm + clr * 2}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                );
                              })}
                            {routed.placed.map((comp) => {
                              const def = resolveComponentDef(comp);
                              if (!def) return null;
                              const isRot90 = comp.rotation === 90 || comp.rotation === 270;
                              return def.pins.map((pin) => {
                                if (pin.drillMm === 0 && layer !== smdLayer) return null;
                                if (tieGndToPlane && isGndPin(comp, pin)) return null;
                                const pos = getPinWorldPos(comp, pin);
                                const rawW = pin.padW ?? pin.padMm;
                                const rawH = pin.padH ?? pin.padMm;
                                const pw = isRot90 ? rawH : rawW;
                                const ph = isRot90 ? rawW : rawH;
                                if (pin.drillMm === 0 || pin.padShape === 'rect') {
                                  return (
                                    <rect
                                      key={`ppclr-${comp.uid}-${pin.id}`}
                                      x={pos.x - pw / 2 - clr}
                                      y={pos.y - ph / 2 - clr}
                                      width={pw + clr * 2}
                                      height={ph + clr * 2}
                                      rx={0.35}
                                      fill="#000000"
                                    />
                                  );
                                }
                                return (
                                  <circle
                                    key={`ppclr-${comp.uid}-${pin.id}`}
                                    cx={pos.x}
                                    cy={pos.y}
                                    r={pin.padMm / 2 + clr}
                                    fill="#000000"
                                  />
                                );
                              });
                            })}
                            {routed.vias
                              .filter((v) => !(tieGndToPlane && v.netName === 'GND'))
                              .map((via) => (
                                <circle
                                  key={`pvclr-${via.id}`}
                                  cx={via.xMm}
                                  cy={via.yMm}
                                  r={via.padMm / 2 + clr}
                                  fill="#000000"
                                />
                              ))}
                            {mountingHoles.map((mh, i) => (
                              <circle
                                key={`pmhclr-${i}`}
                                cx={mh.x}
                                cy={mh.y}
                                r={2.9}
                                fill="#000000"
                              />
                            ))}
                          </mask>
                        </defs>
                        <rect
                          x={1.1}
                          y={1.1}
                          width={Math.max(1, config.widthMm - 2.2)}
                          height={Math.max(1, config.heightMm - 2.2)}
                          rx={0.9}
                          fill={layer === 'F.Cu' ? '#f97316' : '#0ea5e9'}
                          opacity={layer === 'F.Cu' ? 0.13 : 0.22}
                          mask={`url(#${maskId})`}
                        />
                        <rect
                          x={1.1}
                          y={1.1}
                          width={Math.max(1, config.widthMm - 2.2)}
                          height={Math.max(1, config.heightMm - 2.2)}
                          rx={0.9}
                          fill="none"
                          stroke={layer === 'F.Cu' ? '#fb923c' : '#38bdf8'}
                          strokeWidth={0.22}
                          opacity={0.45}
                        />
                      </g>
                    );
                  });
                })()}

                {/* Copper Traces / Wiring Paths (B.Cu drawn underneath F.Cu, respecting visibleLayer filter in PCB mode) */}
                <g>
                  {isWiring &&
                    routed.traces.every((t) => t.netType !== 'gnd') &&
                    routed.connections
                      .filter((c) => c.netType === 'gnd')
                      .map((conn) => {
                        const fromComp = routed.placed.find((c) => c.uid === conn.fromUid);
                        const toComp = routed.placed.find((c) => c.uid === conn.toUid);
                        const fromPin = fromComp
                          ? resolveComponentDef(fromComp)?.pins.find((p) => p.id === conn.fromPinId)
                          : undefined;
                        const toPin = toComp
                          ? resolveComponentDef(toComp)?.pins.find((p) => p.id === conn.toPinId)
                          : undefined;
                        if (!fromComp || !toComp || !fromPin || !toPin) return null;
                        const p1 = getPinWorldPos(fromComp, fromPin);
                        const p2 = getPinWorldPos(toComp, toPin);
                        return (
                          <path
                            key={`wgnd-${conn.id}`}
                            d={`M ${p1.x} ${p1.y} L ${p2.x} ${p1.y} L ${p2.x} ${p2.y}`}
                            fill="none"
                            stroke="#64748b"
                            strokeWidth={0.55}
                            strokeDasharray="1.6 0.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={0.75}
                            pointerEvents="none"
                          />
                        );
                      })}
                  {[...routed.traces]
                    .sort((a, b) => (a.layer === b.layer ? 0 : a.layer === 'B.Cu' ? -1 : 1))
                    .map((tr) => {
                      if (tr.points.length < 2) return null;
                      if (
                        mode === 'pcb' &&
                        config.copperMode === '2-layer' &&
                        config.visibleLayer !== 'all' &&
                        tr.layer !== config.visibleLayer
                      ) {
                        return null;
                      }
                      const d = tr.points
                        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
                        .join(' ');
                      const isTraceSelected = mode === 'pcb' && selectedTraceId === tr.id;
                      const isTraceHovered = hoveredTraceId === tr.id;
                      const isHighlighted =
                        hoveredNet === tr.netName || isTraceSelected || isTraceHovered;
                      const isDeleteHover =
                        mode === 'pcb' && toolMode === 'delete' && isTraceHovered;
                      const color = isDeleteHover
                        ? '#fb7185'
                        : getNetColor(tr.netType, isWiring ? 'wiring' : 'pcb', tr.layer);

                      return (
                        <g key={tr.id}>
                          {/* Selection Halo */}
                          {isTraceSelected && (
                            <path
                              d={d}
                              fill="none"
                              stroke="#67e8f9"
                              strokeWidth={tr.widthMm + 0.9}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              opacity={0.45}
                              pointerEvents="none"
                            />
                          )}

                          {/* Visible Copper Trace */}
                          <path
                            d={d}
                            fill="none"
                            stroke={color}
                            strokeWidth={
                              isHighlighted
                                ? tr.widthMm * 1.65
                                : isWiring
                                ? Math.max(0.55, tr.widthMm)
                                : tr.widthMm
                            }
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity={hoveredNet && !isHighlighted ? 0.28 : 0.94}
                            strokeDasharray={isWiring && tr.netType === 'gnd' ? '1.6 0.9' : undefined}
                            pointerEvents="none"
                          />

                          {/* Animated Current Flow Overlay when Power Simulation is Active */}
                          {mode === 'pcb' && simActive && (
                            <path
                              d={d}
                              fill="none"
                              stroke={
                                simScenario?.reversePolarityTest
                                  ? '#fda4af'
                                  : tr.netType === 'power_12v'
                                  ? '#fb923c'
                                  : tr.netType === 'power_5v'
                                  ? '#fef08a'
                                  : tr.netType === 'power_3v3'
                                  ? '#fde047'
                                  : tr.netType === 'gnd'
                                  ? '#cbd5e1'
                                  : '#a5f3fc'
                              }
                              strokeWidth={Math.max(0.28, tr.widthMm * 0.52)}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeDasharray={simScenario?.reversePolarityTest ? '0.9 1.6' : '1.8 3.2'}
                              opacity={
                                simScenario?.reversePolarityTest
                                  ? 0.55
                                  : tr.netType === 'gnd'
                                  ? 0.45
                                  : 0.92
                              }
                              className={
                                simScenario?.reversePolarityTest
                                  ? 'pointer-events-none'
                                  : 'sim-flow-trace pointer-events-none'
                              }
                            />
                          )}

                          {/* Wide Interactive Hit-Target for Select / Edit / Delete */}
                          {mode === 'pcb' && toolMode !== 'draw' && (
                            <path
                              d={d}
                              fill="none"
                              stroke="transparent"
                              strokeWidth={Math.max(2.6, tr.widthMm * 3)}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className={
                                toolMode === 'delete' ? 'cursor-pointer' : 'cursor-pointer'
                              }
                              onMouseEnter={() => {
                                setHoveredNet(tr.netName);
                                setHoveredTraceId(tr.id);
                              }}
                              onMouseLeave={() => {
                                setHoveredNet(null);
                                setHoveredTraceId(null);
                              }}
                              onPointerDown={(e) => handlePointerDownTrace(e, tr)}
                            />
                          )}
                        </g>
                      );
                    })}
                </g>

                {/* Vias (2-layer mode) */}
                {routed.vias.map((via) => (
                  <g key={via.id} pointerEvents="none">
                    <circle cx={via.xMm} cy={via.yMm} r={via.padMm / 2} fill="#e5b84b" />
                    <circle cx={via.xMm} cy={via.yMm} r={via.drillMm / 2} fill="#080B10" />
                  </g>
                ))}

                {/* Components: Silkscreen Outlines, Schematic Symbols, THT/SMD Pads, Drills, Pin Labels */}
                {routed.placed.map((comp) => {
                  const def = resolveComponentDef(comp);
                  if (!def) return null;
                  const dims = getRotatedDims(def, comp.rotation);
                  const isSelected = selectedUid === comp.uid;
                  const isCompactPart = Boolean(def.symbolType);
                  const isRot90 = comp.rotation === 90 || comp.rotation === 270;
                  const smdLayer: 'F.Cu' | 'B.Cu' =
                    config.copperMode === '1-layer' ? 'B.Cu' : 'F.Cu';

                  const localSymbolTransform = (() => {
                    switch (comp.rotation) {
                      case 90:
                        return `translate(${comp.xMm + def.heightMm}, ${comp.yMm}) rotate(90)`;
                      case 180:
                        return `translate(${comp.xMm + def.widthMm}, ${comp.yMm + def.heightMm}) rotate(180)`;
                      case 270:
                        return `translate(${comp.xMm}, ${comp.yMm + def.widthMm}) rotate(270)`;
                      default:
                        return `translate(${comp.xMm}, ${comp.yMm})`;
                    }
                  })();

                  const renderSymbolArtwork = () => {
                    const st = def.symbolType;
                    if (!st) return null;
                    const w = def.widthMm;
                    const h = def.heightMm;
                    const cx = w / 2;
                    const cy = h / 2;
                    const strokeCol = isSelected ? '#67e8f9' : '#f1f5f9';

                    switch (st) {
                      case 'jumper': {
                        const p1 = def.pins[0];
                        const p2 = def.pins[1];
                        const span = Math.max(2, (p2?.dx ?? w - 1.5) - (p1?.dx ?? 1.5));
                        const x1 = p1?.dx ?? 1.6;
                        const x2 = p2?.dx ?? w - 1.6;
                        return (
                          <g transform={localSymbolTransform}>
                            {/* Jumper wire bridge arch */}
                            <path
                              d={`M ${x1} ${cy} Q ${cx} ${cy - Math.min(2.2, span * 0.34)} ${x2} ${cy}`}
                              fill="none"
                              stroke={isSelected ? '#22d3ee' : '#f8fafc'}
                              strokeWidth="0.48"
                              strokeLinecap="round"
                            />
                            <line
                              x1={x1}
                              y1={cy}
                              x2={x2}
                              y2={cy}
                              stroke={isSelected ? '#67e8f9' : '#94a3b8'}
                              strokeWidth="0.22"
                              strokeDasharray="0.7 0.45"
                            />
                          </g>
                        );
                      }
                      case 'resistor': {
                        const isSmd = def.mountType === 'SMD';
                        const bodyW = isSmd ? 2.4 : 5.4;
                        const bodyH = isSmd ? 1.5 : 2.3;
                        const p1x = def.pins[0]?.dx ?? 1.8;
                        const p2x = def.pins[1]?.dx ?? w - 1.8;
                        const bx = cx - bodyW / 2;
                        const by = cy - bodyH / 2;
                        return (
                          <g transform={localSymbolTransform}>
                            <line x1={p1x} y1={cy} x2={bx} y2={cy} stroke={strokeCol} strokeWidth="0.28" />
                            <line x1={bx + bodyW} y1={cy} x2={p2x} y2={cy} stroke={strokeCol} strokeWidth="0.28" />
                            <rect
                              x={bx}
                              y={by}
                              width={bodyW}
                              height={bodyH}
                              rx={0.25}
                              fill={isSmd ? '#1e293b' : 'rgba(59, 130, 246, 0.25)'}
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            {/* Zigzag inside body */}
                            <path
                              d={`M ${bx + 0.35} ${cy} L ${bx + bodyW * 0.22} ${cy - bodyH * 0.28} L ${bx + bodyW * 0.4} ${cy + bodyH * 0.28} L ${bx + bodyW * 0.58} ${cy - bodyH * 0.28} L ${bx + bodyW * 0.76} ${cy + bodyH * 0.28} L ${bx + bodyW - 0.35} ${cy}`}
                              fill="none"
                              stroke={strokeCol}
                              strokeWidth="0.22"
                              strokeLinejoin="round"
                            />
                          </g>
                        );
                      }
                      case 'elco': {
                        const r = Math.min(w, h) * 0.34;
                        return (
                          <g transform={localSymbolTransform}>
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r}
                              fill="rgba(15, 23, 42, 0.55)"
                              stroke={strokeCol}
                              strokeWidth="0.3"
                            />
                            {/* Negative/Cathode half-moon band on right */}
                            <path
                              d={`M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r} Z`}
                              fill="rgba(226, 232, 240, 0.35)"
                            />
                            {/* + polarity sign on positive left */}
                            <line x1={cx - r * 0.55} y1={cy - 0.6} x2={cx - r * 0.55} y2={cy + 0.6} stroke={strokeCol} strokeWidth="0.26" />
                            <line x1={cx - r * 0.55 - 0.6} y1={cy} x2={cx - r * 0.55 + 0.6} y2={cy} stroke={strokeCol} strokeWidth="0.26" />
                          </g>
                        );
                      }
                      case 'diode':
                      case 'led': {
                        const p1x = def.pins[0]?.dx ?? 1.9;
                        const p2x = def.pins[1]?.dx ?? w - 1.9;
                        const triHalf = def.mountType === 'SMD' ? 0.78 : 1.15;
                        const triW = def.mountType === 'SMD' ? 1.35 : 2.1;
                        const xLeft = cx - triW / 2;
                        const xRight = cx + triW / 2;
                        return (
                          <g transform={localSymbolTransform}>
                            <line x1={p1x} y1={cy} x2={xLeft} y2={cy} stroke={strokeCol} strokeWidth="0.26" />
                            <line x1={xRight} y1={cy} x2={p2x} y2={cy} stroke={strokeCol} strokeWidth="0.26" />
                            {/* Anode -> Katoda triangle */}
                            <polygon
                              points={`${xLeft},${cy - triHalf} ${xLeft},${cy + triHalf} ${xRight},${cy}`}
                              fill={st === 'led' ? 'rgba(34, 211, 238, 0.35)' : 'rgba(226, 232, 240, 0.25)'}
                              stroke={strokeCol}
                              strokeWidth="0.26"
                              strokeLinejoin="round"
                            />
                            {/* Katoda bar */}
                            <line
                              x1={xRight}
                              y1={cy - triHalf - 0.25}
                              x2={xRight}
                              y2={cy + triHalf + 0.25}
                              stroke={strokeCol}
                              strokeWidth="0.42"
                            />
                            {/* Emission rays for LED */}
                            {st === 'led' && (
                              <>
                                <line x1={cx - 0.2} y1={cy - triHalf - 0.3} x2={cx + 0.7} y2={cy - triHalf - 1.1} stroke="#38bdf8" strokeWidth="0.22" />
                                <line x1={cx + 0.7} y1={cy - triHalf - 0.1} x2={cx + 1.5} y2={cy - triHalf - 0.9} stroke="#38bdf8" strokeWidth="0.22" />
                              </>
                            )}
                          </g>
                        );
                      }
                      case 'transistor': {
                        const isSmd = def.mountType === 'SMD';
                        return (
                          <g transform={localSymbolTransform}>
                            {isSmd ? (
                              <rect
                                x={cx - 1.4}
                                y={cy - 0.9}
                                width={2.8}
                                height={1.8}
                                rx={0.2}
                                fill="rgba(30, 41, 59, 0.7)"
                                stroke={strokeCol}
                                strokeWidth="0.24"
                              />
                            ) : (
                              /* Classic TO-92 D-outline */
                              <path
                                d={`M ${cx - 2.3} ${cy - 1.2} L ${cx + 2.3} ${cy - 1.2} A 2.3 2.3 0 0 1 ${cx - 2.3} ${cy - 1.2} Z`}
                                fill="rgba(30, 41, 59, 0.55)"
                                stroke={strokeCol}
                                strokeWidth="0.26"
                              />
                            )}
                            {/* BJT schematic bar */}
                            <line x1={cx - 0.7} y1={cy - 0.65} x2={cx - 0.7} y2={cy + 0.65} stroke={strokeCol} strokeWidth="0.32" />
                            <line x1={cx - 0.7} y1={cy - 0.3} x2={cx + 0.75} y2={cy - 0.8} stroke={strokeCol} strokeWidth="0.22" />
                            <line x1={cx - 0.7} y1={cy + 0.3} x2={cx + 0.75} y2={cy + 0.8} stroke={strokeCol} strokeWidth="0.22" />
                          </g>
                        );
                      }
                      case 'mosfet': {
                        const isSmd = def.mountType === 'SMD';
                        return (
                          <g transform={localSymbolTransform}>
                            {!isSmd && (
                              <rect
                                x={1.4}
                                y={1.1}
                                width={w - 2.8}
                                height={2.2}
                                rx={0.25}
                                fill="rgba(148, 163, 184, 0.35)"
                                stroke={strokeCol}
                                strokeWidth="0.24"
                              />
                            )}
                            <rect
                              x={cx - 1.7}
                              y={cy - 1.2}
                              width={3.4}
                              height={2.4}
                              rx={0.25}
                              fill="rgba(30, 41, 59, 0.6)"
                              stroke={strokeCol}
                              strokeWidth="0.24"
                            />
                            {/* MOSFET insulated gate + channel */}
                            <line x1={cx - 0.8} y1={cy - 0.7} x2={cx - 0.8} y2={cy + 0.7} stroke={strokeCol} strokeWidth="0.28" />
                            <line x1={cx - 0.2} y1={cy - 0.75} x2={cx - 0.2} y2={cy - 0.3} stroke={strokeCol} strokeWidth="0.26" />
                            <line x1={cx - 0.2} y1={cy - 0.15} x2={cx - 0.2} y2={cy + 0.25} stroke={strokeCol} strokeWidth="0.26" />
                            <line x1={cx - 0.2} y1={cy + 0.4} x2={cx - 0.2} y2={cy + 0.8} stroke={strokeCol} strokeWidth="0.26" />
                          </g>
                        );
                      }
                      case 'capacitor': {
                        const p1x = def.pins[0]?.dx ?? 2.0;
                        const p2x = def.pins[1]?.dx ?? w - 2.0;
                        return (
                          <g transform={localSymbolTransform}>
                            <line x1={p1x} y1={cy} x2={cx - 0.45} y2={cy} stroke={strokeCol} strokeWidth="0.28" />
                            <line x1={cx + 0.45} y1={cy} x2={p2x} y2={cy} stroke={strokeCol} strokeWidth="0.28" />
                            <line x1={cx - 0.45} y1={cy - 1.0} x2={cx - 0.45} y2={cy + 1.0} stroke={strokeCol} strokeWidth="0.38" />
                            <line x1={cx + 0.45} y1={cy - 1.0} x2={cx + 0.45} y2={cy + 1.0} stroke={strokeCol} strokeWidth="0.38" />
                          </g>
                        );
                      }
                      case 'regulator': {
                        const isSmd = def.mountType === 'SMD';
                        return (
                          <g transform={localSymbolTransform}>
                            {!isSmd && (
                              <rect
                                x={1.4}
                                y={1.1}
                                width={w - 2.8}
                                height={2.2}
                                rx={0.25}
                                fill="rgba(148, 163, 184, 0.35)"
                                stroke={strokeCol}
                                strokeWidth="0.24"
                              />
                            )}
                            <rect
                              x={cx - 2.6}
                              y={cy - 1.3}
                              width={5.2}
                              height={2.6}
                              rx={0.25}
                              fill="rgba(30, 41, 59, 0.65)"
                              stroke={strokeCol}
                              strokeWidth="0.26"
                            />
                            <text
                              x={cx}
                              y={cy + 0.55}
                              textAnchor="middle"
                              fontSize="1.35"
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight="700"
                              fill={strokeCol}
                            >
                              REG
                            </text>
                          </g>
                        );
                      }
                      case 'ic': {
                        return (
                          <g transform={localSymbolTransform}>
                            <rect
                              x={cx - 2.3}
                              y={1.2}
                              width={4.6}
                              height={h - 2.4}
                              rx={0.35}
                              fill="rgba(30, 41, 59, 0.65)"
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            {/* Pin 1 IC notch */}
                            <path
                              d={`M ${cx - 0.9} 1.2 A 0.9 0.9 0 0 0 ${cx + 0.9} 1.2`}
                              fill="none"
                              stroke={strokeCol}
                              strokeWidth="0.26"
                            />
                            <circle cx={cx - 1.4} cy={2.4} r={0.32} fill={strokeCol} />
                          </g>
                        );
                      }
                      case 'potentiometer': {
                        const r = Math.min(w, h) * 0.32;
                        return (
                          <g transform={localSymbolTransform}>
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r}
                              fill="rgba(30, 41, 59, 0.55)"
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            <line
                              x1={cx}
                              y1={cy}
                              x2={cx + r * 0.65}
                              y2={cy - r * 0.65}
                              stroke="#22d3ee"
                              strokeWidth="0.34"
                              strokeLinecap="round"
                            />
                            <circle cx={cx} cy={cy} r={0.45} fill={strokeCol} />
                          </g>
                        );
                      }
                      case 'power_module': {
                        const indSize = Math.min(w * 0.24, h * 0.45, 7.5);
                        const potSize = Math.min(w * 0.16, h * 0.28, 4.5);
                        return (
                          <g transform={localSymbolTransform} opacity={0.55}>
                            {/* Power inductor outline */}
                            <rect
                              x={cx - indSize * 0.55}
                              y={2.2}
                              width={indSize}
                              height={indSize}
                              rx={0.9}
                              fill="rgba(30, 41, 59, 0.55)"
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            <circle
                              cx={cx - indSize * 0.05}
                              cy={2.2 + indSize / 2}
                              r={indSize * 0.34}
                              fill="none"
                              stroke={strokeCol}
                              strokeWidth="0.22"
                            />
                            {/* Voltage adjustment trimmer pot */}
                            <rect
                              x={w - potSize - 5.2}
                              y={h - potSize - 2.0}
                              width={potSize}
                              height={potSize}
                              rx={0.25}
                              fill="rgba(14, 165, 233, 0.2)"
                              stroke="#38bdf8"
                              strokeWidth="0.24"
                            />
                            <circle
                              cx={w - potSize / 2 - 5.2}
                              cy={h - potSize / 2 - 2.0}
                              r={potSize * 0.24}
                              fill="none"
                              stroke="#38bdf8"
                              strokeWidth="0.2"
                            />
                          </g>
                        );
                      }
                      case 'charger_module': {
                        return (
                          <g transform={localSymbolTransform} opacity={0.6}>
                            {/* USB Type-C / Micro-USB connector housing on left edge */}
                            <rect
                              x={-0.6}
                              y={cy - 4.3}
                              width={5.8}
                              height={8.6}
                              rx={0.6}
                              fill="rgba(148, 163, 184, 0.25)"
                              stroke={strokeCol}
                              strokeWidth="0.3"
                            />
                            {/* TP4056 + DW01A IC outline */}
                            <rect
                              x={cx - 1.5}
                              y={cy - 2.2}
                              width={4.6}
                              height={4.4}
                              rx={0.3}
                              fill="rgba(30, 41, 59, 0.65)"
                              stroke={strokeCol}
                              strokeWidth="0.24"
                            />
                          </g>
                        );
                      }
                      case 'dip_connector': {
                        return (
                          <g transform={localSymbolTransform}>
                            <rect
                              x={4.0}
                              y={1.2}
                              width={Math.max(3.5, w - 8.0)}
                              height={Math.max(4, h - 2.4)}
                              rx={0.4}
                              fill="rgba(30, 41, 59, 0.55)"
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            <path
                              d={`M ${cx - 1.1} 1.2 A 1.1 1.1 0 0 0 ${cx + 1.1} 1.2`}
                              fill="none"
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            <circle cx={4.8} cy={2.6} r={0.34} fill="#22d3ee" />
                          </g>
                        );
                      }
                      case 'dil_header': {
                        return (
                          <g transform={localSymbolTransform}>
                            <rect
                              x={1.2}
                              y={1.2}
                              width={Math.max(4, w - 2.4)}
                              height={Math.max(4, h - 2.4)}
                              rx={0.4}
                              fill="rgba(15, 23, 42, 0.45)"
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            {/* Shroud polarizing notch on left */}
                            <rect
                              x={0.8}
                              y={cy - 1.4}
                              width={0.9}
                              height={2.8}
                              fill="rgba(34, 211, 238, 0.35)"
                              stroke={strokeCol}
                              strokeWidth="0.2"
                            />
                          </g>
                        );
                      }
                      case 'sil_header': {
                        return (
                          <g transform={localSymbolTransform}>
                            {def.pins.map((p) => (
                              <rect
                                key={`sil-${p.id}`}
                                x={p.dx - 1.2}
                                y={p.dy - 1.2}
                                width={2.4}
                                height={2.4}
                                rx={0.25}
                                fill="none"
                                stroke={strokeCol}
                                strokeWidth="0.22"
                              />
                            ))}
                          </g>
                        );
                      }
                      case 'usb_c': {
                        const portW = Math.min(9.2, w * 0.62);
                        const portH = 6.2;
                        return (
                          <g transform={localSymbolTransform}>
                            {/* Metallic USB Type-C receptacle shell */}
                            <rect
                              x={cx - portW / 2}
                              y={-0.9}
                              width={portW}
                              height={portH}
                              rx={1.1}
                              fill="rgba(148, 163, 184, 0.35)"
                              stroke={strokeCol}
                              strokeWidth="0.34"
                            />
                            <rect
                              x={cx - portW / 2 + 1.1}
                              y={0.6}
                              width={portW - 2.2}
                              height={1.4}
                              rx={0.5}
                              fill="rgba(15, 23, 42, 0.85)"
                              stroke="#94a3b8"
                              strokeWidth="0.2"
                            />
                            <text
                              x={cx}
                              y={portH + 1.4}
                              textAnchor="middle"
                              fontSize="1.4"
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight="700"
                              fill="#38bdf8"
                            >
                              USB-C
                            </text>
                          </g>
                        );
                      }
                      case 'dc_12v': {
                        return (
                          <g transform={localSymbolTransform}>
                            <rect
                              x={1.1}
                              y={1.1}
                              width={Math.max(4, w - 2.2)}
                              height={Math.max(4, h - 2.2)}
                              rx={0.5}
                              fill="rgba(244, 63, 94, 0.14)"
                              stroke="#fb7185"
                              strokeWidth="0.28"
                            />
                            <text
                              x={cx}
                              y={Math.max(3.2, h - 1.6)}
                              textAnchor="middle"
                              fontSize="1.65"
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight="700"
                              fill="#fda4af"
                            >
                              12V DC
                            </text>
                          </g>
                        );
                      }
                      case 'switch': {
                        return (
                          <g transform={localSymbolTransform}>
                            <rect
                              x={1.2}
                              y={1.1}
                              width={w - 2.4}
                              height={h - 2.2}
                              rx={0.4}
                              fill="rgba(30, 41, 59, 0.55)"
                              stroke={strokeCol}
                              strokeWidth="0.26"
                            />
                            <rect
                              x={cx - 1.6}
                              y={cy - 1.2}
                              width={2.2}
                              height={2.4}
                              rx={0.25}
                              fill="rgba(56, 189, 248, 0.4)"
                              stroke="#38bdf8"
                              strokeWidth="0.24"
                            />
                          </g>
                        );
                      }
                      case 'fuse': {
                        return (
                          <g transform={localSymbolTransform}>
                            <rect
                              x={cx - 2.3}
                              y={cy - 1.4}
                              width={4.6}
                              height={2.8}
                              rx={0.7}
                              fill="rgba(251, 191, 36, 0.25)"
                              stroke="#fbbf24"
                              strokeWidth="0.28"
                            />
                            <path
                              d={`M ${cx - 1.6} ${cy} Q ${cx - 0.8} ${cy - 0.9} ${cx} ${cy} T ${cx + 1.6} ${cy}`}
                              fill="none"
                              stroke={strokeCol}
                              strokeWidth="0.26"
                            />
                          </g>
                        );
                      }
                      case 'crystal': {
                        return (
                          <g transform={localSymbolTransform}>
                            <rect
                              x={1.5}
                              y={1.2}
                              width={w - 3.0}
                              height={h - 2.4}
                              rx={1.8}
                              fill="rgba(148, 163, 184, 0.28)"
                              stroke={strokeCol}
                              strokeWidth="0.28"
                            />
                            <rect
                              x={cx - 0.65}
                              y={cy - 1.1}
                              width={1.3}
                              height={2.2}
                              fill="none"
                              stroke={strokeCol}
                              strokeWidth="0.24"
                            />
                            <line x1={cx - 1.3} y1={cy - 1.0} x2={cx - 1.3} y2={cy + 1.0} stroke={strokeCol} strokeWidth="0.26" />
                            <line x1={cx + 1.3} y1={cy - 1.0} x2={cx + 1.3} y2={cy + 1.0} stroke={strokeCol} strokeWidth="0.26" />
                          </g>
                        );
                      }
                      default:
                        return null;
                    }
                  };

                  const isPowerModuleArt =
                    def.symbolType === 'power_module' || def.symbolType === 'charger_module';
                  const simState = mode === 'pcb' && simActive ? simStates?.[comp.designator] : undefined;

                    const compCustomTag = comp.customTag?.trim() ?? '';

                  return (
                    <g
                      key={comp.uid}
                      onPointerDown={(e) => handlePointerDownComponent(e, comp)}
                      onDoubleClick={(e) => {
                        if (mode === 'pcb' && (toolMode === 'select' || toolMode === 'text')) {
                          e.stopPropagation();
                          onSelectComponent(comp.uid);
                          onSelectText?.(null);
                          openCompTagEditor(comp);
                        }
                      }}
                      className={
                        mode === 'pcb' && toolMode === 'select'
                          ? comp.locked
                            ? 'cursor-pointer'
                            : 'cursor-grab active:cursor-grabbing'
                          : mode === 'pcb' && toolMode === 'text'
                          ? 'cursor-text'
                          : ''
                      }
                    >
                      {(config.showSilkscreen || isWiring) && (
                        <g>
                          <rect
                            x={comp.xMm}
                            y={comp.yMm}
                            width={dims.widthMm}
                            height={dims.heightMm}
                            rx={isCompactPart && !isPowerModuleArt ? '0.6' : '0.9'}
                            fill={
                              isWiring
                                ? 'rgba(30, 41, 59, 0.85)'
                                : isSelected
                                ? 'rgba(6, 182, 212, 0.14)'
                                : def.symbolType === 'jumper'
                                ? 'rgba(15, 23, 42, 0.16)'
                                : 'rgba(15, 23, 42, 0.35)'
                            }
                            stroke={isSelected ? '#22d3ee' : isWiring ? '#64748b' : '#e2e8f0'}
                            strokeWidth={isSelected ? 0.55 : 0.26}
                            strokeDasharray={def.symbolType === 'jumper' ? '0.9 0.55' : undefined}
                          />

                          {isCompactPart && !isPowerModuleArt ? (
                            <>
                              {renderSymbolArtwork()}
                              <text
                                x={comp.xMm + dims.widthMm / 2}
                                y={comp.yMm - 0.65}
                                textAnchor="middle"
                                fontSize={dims.widthMm <= 9 ? '1.85' : '2.1'}
                                fontWeight="700"
                                fontFamily="JetBrains Mono, monospace"
                                fill={isSelected ? '#67e8f9' : '#f8fafc'}
                              >
                                {comp.designator}
                              </text>
                              {compCustomTag ? (
                                <text
                                  x={comp.xMm + dims.widthMm / 2}
                                  y={comp.yMm + dims.heightMm + 2.05}
                                  textAnchor="middle"
                                  fontSize="1.65"
                                  fontWeight="700"
                                  fontFamily="JetBrains Mono, monospace"
                                  fill="#fde68a"
                                  stroke="rgba(10, 14, 22, 0.88)"
                                  strokeWidth="0.38"
                                  paintOrder="stroke"
                                >
                                  {compCustomTag}
                                </text>
                              ) : (
                                (isWiring || isSelected || zoom >= 1.45) && (
                                  <text
                                    x={comp.xMm + dims.widthMm / 2}
                                    y={comp.yMm + dims.heightMm + 1.9}
                                    textAnchor="middle"
                                    fontSize="1.45"
                                    fontFamily="IBM Plex Sans, sans-serif"
                                    fill="#cbd5e1"
                                  >
                                    {comp.label}
                                  </text>
                                )
                              )}
                            </>
                          ) : (
                            <>
                              {isPowerModuleArt ? (
                                renderSymbolArtwork()
                              ) : (
                                <circle
                                  cx={comp.xMm + 1.5}
                                  cy={comp.yMm + 1.5}
                                  r={0.5}
                                  fill="#e2e8f0"
                                />
                              )}
                              <text
                                x={comp.xMm + dims.widthMm / 2}
                                y={comp.yMm + dims.heightMm / 2 - (compCustomTag ? 1.5 : 0.8)}
                                textAnchor="middle"
                                fontSize={dims.widthMm <= 20 ? '2.0' : '2.5'}
                                fontWeight="700"
                                fontFamily="JetBrains Mono, monospace"
                                fill={isSelected ? '#67e8f9' : '#f8fafc'}
                              >
                                {comp.designator}
                              </text>
                              <text
                                x={comp.xMm + dims.widthMm / 2}
                                y={comp.yMm + dims.heightMm / 2 + (compCustomTag ? 1.0 : 2.0)}
                                textAnchor="middle"
                                fontSize={dims.widthMm <= 20 ? '1.45' : '1.8'}
                                fontFamily="IBM Plex Sans, sans-serif"
                                fill="#cbd5e1"
                              >
                                {comp.label}
                              </text>
                              {compCustomTag && (
                                <text
                                  x={comp.xMm + dims.widthMm / 2}
                                  y={
                                    dims.heightMm >= 14
                                      ? comp.yMm + dims.heightMm / 2 + 3.45
                                      : comp.yMm + dims.heightMm + 2.05
                                  }
                                  textAnchor="middle"
                                  fontSize={dims.widthMm <= 20 ? '1.6' : '1.9'}
                                  fontWeight="700"
                                  fontFamily="JetBrains Mono, monospace"
                                  fill="#fde68a"
                                  stroke="rgba(10, 14, 22, 0.88)"
                                  strokeWidth="0.38"
                                  paintOrder="stroke"
                                >
                                  {compCustomTag}
                                </text>
                              )}
                            </>
                          )}
                        </g>
                      )}

                      {def.pins.map((pin) => {
                        if (
                          pin.drillMm === 0 &&
                          mode === 'pcb' &&
                          config.copperMode === '2-layer' &&
                          config.visibleLayer !== 'all' &&
                          config.visibleLayer !== smdLayer
                        ) {
                          return null;
                        }
                        const pos = getPinWorldPos(comp, pin);
                        const conn = routed.connections.find(
                          (c) =>
                            (c.fromUid === comp.uid && c.fromPinId === pin.id) ||
                            (c.toUid === comp.uid && c.toPinId === pin.id)
                        );
                        const isNetActive = conn && hoveredNet === conn.netName;
                        const padColor =
                          isGndPin(comp, pin)
                            ? '#94a3b8'
                            : pin.type === 'power_12v'
                            ? '#fb7185'
                            : pin.type === 'power_5v'
                            ? '#f87171'
                            : pin.type === 'power_3v3'
                            ? '#fbbf24'
                            : '#e5b84b';
                        const isSmdPad = pin.drillMm === 0 || pin.padShape === 'rect';
                        const rawW = pin.padW ?? pin.padMm;
                        const rawH = pin.padH ?? pin.padMm;
                        const pw = (isRot90 ? rawH : rawW) * (isNetActive ? 1.25 : 1);
                        const ph = (isRot90 ? rawW : rawH) * (isNetActive ? 1.25 : 1);

                        return (
                          <g
                            key={`${comp.uid}-${pin.id}`}
                            onMouseEnter={() => conn && setHoveredNet(conn.netName)}
                            onMouseLeave={() => setHoveredNet(null)}
                          >
                            {isSmdPad ? (
                              <rect
                                x={pos.x - pw / 2}
                                y={pos.y - ph / 2}
                                width={pw}
                                height={ph}
                                rx={0.15}
                                fill={isWiring ? padColor : '#e5b84b'}
                                stroke={isNetActive ? '#ffffff' : '#78350f'}
                                strokeWidth={isNetActive ? 0.25 : 0.12}
                              />
                            ) : (
                              <circle
                                cx={pos.x}
                                cy={pos.y}
                                r={isNetActive ? (pin.padMm / 2) * 1.35 : pin.padMm / 2}
                                fill={isWiring ? padColor : '#e5b84b'}
                                stroke={isNetActive ? '#ffffff' : '#78350f'}
                                strokeWidth={isNetActive ? 0.28 : 0.12}
                              />
                            )}
                            {pin.drillMm > 0 && (
                              <circle cx={pos.x} cy={pos.y} r={pin.drillMm / 2} fill="#090d14" />
                            )}
                            {(isWiring || isSelected || zoom >= 1.35) && (
                              <text
                                x={pos.x}
                                y={pos.y - (isSmdPad ? ph / 2 : pin.padMm / 2) - 0.55}
                                textAnchor="middle"
                                fontSize="1.35"
                                fontFamily="JetBrains Mono, monospace"
                                fill="#e2e8f0"
                              >
                                {pin.label}
                              </text>
                            )}
                          </g>
                        );
                      })}

                      {/* Live Power-On Component Status & Telemetry Overlay */}
                      {simState && (
                        <g pointerEvents="none" className="no-print">
                          <rect
                            x={comp.xMm - 0.55}
                            y={comp.yMm - 0.55}
                            width={dims.widthMm + 1.1}
                            height={dims.heightMm + 1.1}
                            rx={1.1}
                            fill={
                              simState.visualState === 'fault'
                                ? 'rgba(239, 68, 68, 0.22)'
                                : simState.visualState === 'glow'
                                ? 'rgba(52, 211, 153, 0.25)'
                                : simState.visualState === 'energized'
                                ? 'rgba(16, 185, 129, 0.14)'
                                : simState.visualState === 'warning'
                                ? 'rgba(245, 158, 11, 0.18)'
                                : 'rgba(34, 211, 238, 0.08)'
                            }
                            stroke={
                              simState.visualState === 'fault'
                                ? '#ef4444'
                                : simState.visualState === 'glow'
                                ? '#34d399'
                                : simState.visualState === 'energized'
                                ? '#10b981'
                                : simState.visualState === 'warning'
                                ? '#f59e0b'
                                : '#22d3ee'
                            }
                            strokeWidth={simState.visualState === 'fault' || simState.visualState === 'glow' ? 0.55 : 0.35}
                            strokeDasharray={simState.visualState === 'fault' ? '1.1 0.6' : undefined}
                          />
                          {simState.visualState === 'glow' && (
                            <circle
                              cx={comp.xMm + dims.widthMm / 2}
                              cy={comp.yMm + dims.heightMm / 2}
                              r={Math.min(dims.widthMm, dims.heightMm) * 0.48}
                              fill="rgba(52, 211, 153, 0.45)"
                            />
                          )}
                          <rect
                            x={comp.xMm + dims.widthMm / 2 - 7.8}
                            y={comp.yMm + dims.heightMm + 0.5}
                            width={15.6}
                            height={2.5}
                            rx={0.5}
                            fill="rgba(9, 13, 20, 0.9)"
                            stroke={
                              simState.visualState === 'fault'
                                ? '#ef4444'
                                : simState.visualState === 'warning'
                                ? '#f59e0b'
                                : '#0ea5e9'
                            }
                            strokeWidth={0.18}
                          />
                          <text
                            x={comp.xMm + dims.widthMm / 2}
                            y={comp.yMm + dims.heightMm + 2.25}
                            textAnchor="middle"
                            fontSize="1.5"
                            fontWeight="700"
                            fontFamily="JetBrains Mono, monospace"
                            fill={
                              simState.visualState === 'fault'
                                ? '#fca5a5'
                                : simState.visualState === 'warning'
                                ? '#fcd34d'
                                : simState.visualState === 'glow'
                                ? '#6ee7b7'
                                : '#67e8f9'
                            }
                          >
                            {simState.visualState === 'fault'
                              ? 'FAULT!'
                              : `${simState.operatingV.toFixed(1)}V·${simState.currentMa}mA`}
                          </text>
                        </g>
                      )}
                      {/* Locked component visual padlock badge */}
                      {mode === 'pcb' && comp.locked && (
                        <g
                          pointerEvents="none"
                          className="no-print"
                          transform={`translate(${comp.xMm + dims.widthMm - 1.7}, ${comp.yMm - 1.5})`}
                        >
                          <rect
                            x={-1.55}
                            y={-1.55}
                            width={3.1}
                            height={3.1}
                            rx={0.65}
                            fill="rgba(245, 158, 11, 0.95)"
                            stroke="#090d14"
                            strokeWidth={0.26}
                          />
                          <path
                            d="M -0.58 -0.15 V -0.62 A 0.58 0.58 0 0 1 0.58 -0.62 V -0.15"
                            fill="none"
                            stroke="#090d14"
                            strokeWidth={0.34}
                            strokeLinecap="round"
                          />
                          <rect
                            x={-0.82}
                            y={-0.15}
                            width={1.64}
                            height={1.18}
                            rx={0.22}
                            fill="#090d14"
                          />
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Freeform PCB Silkscreen Text Annotations */}
                {(config.showSilkscreen || isWiring) &&
                  boardTexts.map((bt) => {
                    const isSelText = mode === 'pcb' && selectedTextId === bt.id;
                    const textFill =
                      bt.color === 'cyan'
                        ? '#67e8f9'
                        : bt.color === 'amber'
                        ? '#fde68a'
                        : '#f8fafc';
                    const estWidth = Math.max(4, bt.text.length * bt.fontSizeMm * 0.62 + 1.6);
                    const estHeight = bt.fontSizeMm * 1.45 + 1.0;

                    return (
                      <g
                        key={bt.id}
                        transform={`translate(${bt.xMm}, ${bt.yMm}) rotate(${bt.rotation})`}
                        onPointerDown={(e) => handlePointerDownBoardText(e, bt)}
                        onDoubleClick={(e) => {
                          if (mode === 'pcb' && (toolMode === 'select' || toolMode === 'text')) {
                            e.stopPropagation();
                            onSelectText?.(bt.id);
                            openBoardTextEditor(bt);
                          }
                        }}
                        className={
                          mode === 'pcb'
                            ? toolMode === 'select'
                              ? 'cursor-grab active:cursor-grabbing'
                              : toolMode === 'text'
                              ? 'cursor-text'
                              : toolMode === 'delete'
                              ? 'cursor-not-allowed'
                              : ''
                            : ''
                        }
                      >
                        <rect
                          x={-estWidth / 2}
                          y={-estHeight / 2}
                          width={estWidth}
                          height={estHeight}
                          rx={0.5}
                          fill={isSelText ? 'rgba(6, 182, 212, 0.14)' : 'transparent'}
                          stroke={isSelText ? '#22d3ee' : 'transparent'}
                          strokeWidth={0.28}
                          strokeDasharray={isSelText ? '0.9 0.5' : undefined}
                        />
                        <text
                          x={0}
                          y={0}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={bt.fontSizeMm}
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          fill={textFill}
                          stroke="rgba(10, 14, 22, 0.85)"
                          strokeWidth={Math.max(0.28, bt.fontSizeMm * 0.16)}
                          paintOrder="stroke"
                        >
                          {bt.text}
                        </text>
                      </g>
                    );
                  })}

                {/* Trace Edit Handles (Vertices & Midpoint + Bend Inserters) */}
                {mode === 'pcb' &&
                  selectedTraceId &&
                  (() => {
                    const selTrace = routed.traces.find((t) => t.id === selectedTraceId);
                    if (!selTrace) return null;
                    return (
                      <g className="no-print">
                        {/* Midpoint + handles to add bends */}
                        {selTrace.points.slice(0, -1).map((pt, idx) => {
                          const next = selTrace.points[idx + 1];
                          const segLen = Math.hypot(next.x - pt.x, next.y - pt.y);
                          if (segLen < 3.0) return null;
                          const mx = Number(((pt.x + next.x) / 2).toFixed(2));
                          const my = Number(((pt.y + next.y) / 2).toFixed(2));
                          return (
                            <g
                              key={`mid-${idx}`}
                              className="cursor-pointer"
                              onPointerDown={(e) =>
                                handlePointerDownMidpoint(e, selTrace, idx, { x: mx, y: my })
                              }
                            >
                              <circle
                                cx={mx}
                                cy={my}
                                r={0.9}
                                fill="#0f172a"
                                stroke="#67e8f9"
                                strokeWidth={0.25}
                              />
                              <line x1={mx - 0.4} y1={my} x2={mx + 0.4} y2={my} stroke="#67e8f9" strokeWidth={0.24} />
                              <line x1={mx} y1={my - 0.4} x2={mx} y2={my + 0.4} stroke="#67e8f9" strokeWidth={0.24} />
                            </g>
                          );
                        })}

                        {/* Draggable Vertex Handles (double-click interior point to remove) */}
                        {selTrace.points.map((pt, idx) => {
                          const isEnd = idx === 0 || idx === selTrace.points.length - 1;
                          return (
                            <circle
                              key={`vtx-${idx}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={isEnd ? 1.15 : 0.95}
                              fill={isEnd ? '#22d3ee' : '#fbbf24'}
                              stroke="#082f49"
                              strokeWidth={0.28}
                              className="cursor-move"
                              onPointerDown={(e) =>
                                handlePointerDownVertex(e, selTrace.id, idx, pt)
                              }
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                if (!isEnd && selTrace.points.length > 2) {
                                  onUpdateTrace(selTrace.id, {
                                    points: selTrace.points.filter((_, i) => i !== idx),
                                  });
                                }
                              }}
                            />
                          );
                        })}
                      </g>
                    );
                  })()}

                {/* Live Draw Lines Preview & Snap Ring */}
                {mode === 'pcb' && toolMode === 'draw' && (() => {
                  const isDrawingPower =
                    drawingNet?.netType === 'power_12v' ||
                    drawingNet?.netType === 'power_5v' ||
                    drawingNet?.netType === 'power_3v3' ||
                    drawingNet?.netType === 'gnd';
                  const activeDrawWidth = isDrawingPower
                    ? (config.powerTraceWidthMm ?? Math.max(config.traceWidthMm, 0.8))
                    : config.traceWidthMm;
                  return (
                  <g className="no-print" pointerEvents="none">
                    {drawingPoints.length > 0 && (
                      <>
                        <path
                          d={drawingPoints
                            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
                            .join(' ')}
                          fill="none"
                          stroke={
                            config.copperMode === '2-layer' && drawLayer === 'F.Cu'
                              ? '#f97316'
                              : '#38bdf8'
                          }
                          strokeWidth={activeDrawWidth}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {snapPreview && (
                          <line
                            x1={drawingPoints[drawingPoints.length - 1].x}
                            y1={drawingPoints[drawingPoints.length - 1].y}
                            x2={snapPreview.pt.x}
                            y2={snapPreview.pt.y}
                            stroke={
                              config.copperMode === '2-layer' && drawLayer === 'F.Cu'
                                ? '#fb923c'
                                : '#67e8f9'
                            }
                            strokeWidth={activeDrawWidth}
                            strokeDasharray="1.2 0.8"
                            strokeLinecap="round"
                          />
                        )}
                        {drawingPoints.map((pt, idx) => (
                          <circle
                            key={`dp-${idx}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={0.65}
                            fill="#ffffff"
                            stroke="#0284c7"
                            strokeWidth={0.25}
                          />
                        ))}
                      </>
                    )}

                    {snapPreview && (
                      <g>
                        <circle
                          cx={snapPreview.pt.x}
                          cy={snapPreview.pt.y}
                          r={snapPreview.isPin ? 1.55 : 0.75}
                          fill="none"
                          stroke={snapPreview.isPin ? '#22d3ee' : '#94a3b8'}
                          strokeWidth={snapPreview.isPin ? 0.35 : 0.22}
                        />
                        {snapPreview.label && (
                          <text
                            x={snapPreview.pt.x + 2}
                            y={snapPreview.pt.y - 1.5}
                            fontSize="2.1"
                            fontFamily="JetBrains Mono, monospace"
                            fontWeight="600"
                            fill="#67e8f9"
                          >
                            {snapPreview.label}
                          </text>
                        )}
                      </g>
                    )}
                  </g>
                  );
                })()}

                {/* Live DRC Trace & Hole Conflict Markers */}
                {mode === 'pcb' &&
                  conflicts.map((conf) => (
                    <g key={conf.id} className="no-print" pointerEvents="none">
                      <title>{conf.label ?? `${conf.netA} × ${conf.netB}`}</title>
                      <circle
                        cx={conf.xMm}
                        cy={conf.yMm}
                        r={conf.kind === 'hole' ? 2.35 : 2.1}
                        fill={
                          conf.kind === 'hole'
                            ? 'rgba(239, 68, 68, 0.28)'
                            : 'rgba(244, 63, 94, 0.22)'
                        }
                        stroke={conf.kind === 'hole' ? '#ef4444' : '#fb7185'}
                        strokeWidth={0.4}
                        strokeDasharray={conf.kind === 'hole' ? '0.8 0.5' : undefined}
                      />
                      <line
                        x1={conf.xMm - 1.0}
                        y1={conf.yMm - 1.0}
                        x2={conf.xMm + 1.0}
                        y2={conf.yMm + 1.0}
                        stroke="#fda4af"
                        strokeWidth={0.4}
                      />
                      <line
                        x1={conf.xMm + 1.0}
                        y1={conf.yMm - 1.0}
                        x2={conf.xMm - 1.0}
                        y2={conf.yMm + 1.0}
                        stroke="#fda4af"
                        strokeWidth={0.4}
                      />
                    </g>
                  ))}
              </>
            )}
            {/* PCB Board Resize Handles (in mm space — parts keep exact size) */}
            {mode === 'pcb' && (
              <g className="no-print">
                {/* Right Edge Width Handle */}
                <g
                  onPointerDown={(e) => handlePointerDownResize(e, 'resize-r')}
                  className="cursor-ew-resize"
                >
                  <rect
                    x={config.widthMm - 1.2}
                    y={config.heightMm / 2 - 5}
                    width={3.4}
                    height={10}
                    rx={0.8}
                    fill="#0ea5e9"
                    stroke="#082f49"
                    strokeWidth={0.3}
                  />
                  <line
                    x1={config.widthMm + 0.5}
                    y1={config.heightMm / 2 - 2.5}
                    x2={config.widthMm + 0.5}
                    y2={config.heightMm / 2 + 2.5}
                    stroke="#082f49"
                    strokeWidth={0.35}
                  />
                </g>

                {/* Bottom Edge Height Handle */}
                <g
                  onPointerDown={(e) => handlePointerDownResize(e, 'resize-b')}
                  className="cursor-ns-resize"
                >
                  <rect
                    x={config.widthMm / 2 - 5}
                    y={config.heightMm - 1.2}
                    width={10}
                    height={3.4}
                    rx={0.8}
                    fill="#0ea5e9"
                    stroke="#082f49"
                    strokeWidth={0.3}
                  />
                  <line
                    x1={config.widthMm / 2 - 2.5}
                    y1={config.heightMm + 0.5}
                    x2={config.widthMm / 2 + 2.5}
                    y2={config.heightMm + 0.5}
                    stroke="#082f49"
                    strokeWidth={0.35}
                  />
                </g>

                {/* Bottom-Right Corner Diagonal Handle */}
                <g
                  onPointerDown={(e) => handlePointerDownResize(e, 'resize-br')}
                  className="cursor-nwse-resize"
                >
                  <rect
                    x={config.widthMm - 2.2}
                    y={config.heightMm - 2.2}
                    width={4.8}
                    height={4.8}
                    rx={0.9}
                    fill="#22d3ee"
                    stroke="#082f49"
                    strokeWidth={0.35}
                  />
                  <path
                    d={`M ${config.widthMm - 0.5} ${config.heightMm + 1.4} L ${config.widthMm + 1.4} ${config.heightMm - 0.5}`}
                    stroke="#082f49"
                    strokeWidth={0.4}
                  />
                </g>

                {/* Live dimension badge during resize */}
                {(dragState?.type === 'resize-r' ||
                  dragState?.type === 'resize-b' ||
                  dragState?.type === 'resize-br') && (
                  <g>
                    <rect
                      x={config.widthMm + 3.5}
                      y={config.heightMm - 4.5}
                      width={26}
                      height={5.5}
                      rx={1}
                      fill="#0f172a"
                      stroke="#22d3ee"
                      strokeWidth={0.3}
                    />
                    <text
                      x={config.widthMm + 16.5}
                      y={config.heightMm - 0.9}
                      textAnchor="middle"
                      fontSize="2.4"
                      fontFamily="JetBrains Mono, monospace"
                      fill="#67e8f9"
                    >
                      {config.widthMm}×{config.heightMm}mm
                    </text>
                  </g>
                )}
              </g>
            )}
            </svg>
          </div>
        </div>

        {/* Empty PCB Quick-Start Bar */}
        {routed.placed.length === 0 && mode === 'pcb' && (
          <div className="no-print absolute top-14 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-950/92 border border-slate-700/80 shadow-lg max-w-2xl">
            <span className="text-xs text-slate-300">
              Papan PCB kosong siap diisi. Pilih komponen di panel kiri atau generate otomatis dari:
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => onJumpToView('sketch')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/40 transition-colors whitespace-nowrap"
              >
                <Code2 className="w-3.5 h-3.5" />
                Kode C++ / .ino
              </button>
              <button
                onClick={() => onJumpToView('mermaid', 'mermaid')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 transition-colors whitespace-nowrap"
              >
                <GitBranch className="w-3.5 h-3.5" />
                Script Mermaid
              </button>
              <button
                onClick={() => onJumpToView('mermaid', 'json')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 transition-colors whitespace-nowrap"
              >
                <FileJson className="w-3.5 h-3.5" />
                Diagram JSON
              </button>
            </div>
          </div>
        )}

        {/* Floating Inline PCB Text / Component Tag Input Overlay */}
        {mode === 'pcb' && editingText && (
          <div className="no-print absolute top-3 left-1/2 -translate-x-1/2 z-20 w-[min(92%,460px)] rounded-lg bg-slate-950/96 border border-emerald-500/50 shadow-2xl p-3 backdrop-blur-sm">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 truncate">
                <Type className="w-3.5 h-3.5 shrink-0" />
                {editingText.title}
              </span>
              <button
                type="button"
                onClick={() => setEditingText(null)}
                className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                title="Tutup (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitInlineText();
              }}
              className="flex items-center gap-2"
            >
              <input
                ref={inlineTextInputRef}
                type="text"
                maxLength={editingText.kind === 'comp' ? 40 : 60}
                value={editingText.value}
                onChange={(e) =>
                  setEditingText((prev) => (prev ? { ...prev, value: e.target.value } : null))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setEditingText(null);
                  }
                }}
                placeholder={editingText.placeholder}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono-tabular rounded bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
              {editingText.kind === 'comp' && editingText.value.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (editingText.uid) onUpdateComponentTag?.(editingText.uid, '');
                    setEditingText(null);
                  }}
                  className="px-2 py-1.5 text-xs rounded bg-slate-800 hover:bg-rose-950/70 text-slate-300 hover:text-rose-200 border border-slate-700 transition-colors shrink-0"
                  title="Kosongkan Tag"
                >
                  Hapus
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                Simpan
              </button>
            </form>
            <p className="mt-1.5 text-[11px] text-slate-400">
              Tekan Enter untuk menerapkan ke PCB · Esc untuk batal
            </p>
          </div>
        )}

        {/* Draw Lines Hint / Fix Notice Banner */}
        {mode === 'pcb' &&
          !editingText &&
          (fixNotice || toolMode === 'draw' || toolMode === 'edit' || toolMode === 'text' || toolMode === 'delete') && (
          <div className="no-print absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2.5 px-3.5 py-1.5 rounded-md bg-slate-950/92 border border-slate-700/90 text-xs text-slate-200 shadow-lg pointer-events-none">
            {fixNotice ? (
              <span className="text-emerald-300 font-medium">{fixNotice}</span>
            ) : toolMode === 'draw' ? (
              <span>
                {drawingPoints.length === 0
                  ? 'Mode Draw Lines: Klik pin atau titik grid untuk mulai menggambar jalur PCB.'
                  : 'Klik titik belokan, klik pin tujuan untuk selesai, atau double-klik / Enter · Esc batal.'}
              </span>
            ) : toolMode === 'edit' ? (
              <span>
                Mode Edit Jalur: Klik jalur PCB lalu seret titik biru/kuning, klik + di tengah segmen untuk tambah belokan.
              </span>
            ) : toolMode === 'text' ? (
              <span className="text-emerald-300">
                Mode Teks / Tag: Klik komponen untuk memberi nilai/tag, atau klik area papan PCB untuk menambah teks silkscreen.
              </span>
            ) : (
              <span className="text-rose-300">
                Mode Hapus: Klik langsung pada jalur PCB atau teks silkscreen yang ingin dihapus.
              </span>
            )}
          </div>
        )}

        {/* Floating Coordinate & Net Inspector HUD */}
        <div className="no-print absolute bottom-3 left-3 flex items-center gap-3 px-3 py-1.5 rounded-md bg-slate-950/90 border border-slate-800 text-xs font-mono-tabular text-slate-300 pointer-events-none">
          <span>
            X: {cursorMm.x.toFixed(1)} mm · Y: {cursorMm.y.toFixed(1)} mm
          </span>
          {hoveredNet && (
            <>
              <span className="text-slate-600">|</span>
              <span className="text-cyan-400 font-semibold">NET: {hoveredNet}</span>
            </>
          )}
        </div>

        {/* Layer Color Legend for PCB View */}
        {mode === 'pcb' && (
          <div className="no-print absolute bottom-3 right-3 flex items-center gap-3 px-3 py-1.5 rounded-md bg-slate-950/90 border border-slate-800 text-xs text-slate-300">
            {config.copperMode === '2-layer' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-orange-500" /> Top (F.Cu)
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400" /> Bottom (B.Cu)
            </span>
          </div>
        )}

        {/* Color Legend for Wiring View */}
        {isWiring && (
          <div className="no-print absolute bottom-3 right-3 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-md bg-slate-950/90 border border-slate-800 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-red-500" /> +5V
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> +3.3V
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-500" /> GND
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-purple-500" /> I2C (SDA/SCL)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Analog ADC
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500" /> GPIO / PWM
            </span>
          </div>
        )}

        {/* Floating Workspace Zoom & Navigation Dock */}
        <div
          className={`no-print absolute ${
            isToner ? 'bottom-3 right-3' : 'bottom-12 right-3'
          } flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-950/92 border border-slate-700/90 shadow-xl backdrop-blur-xs`}
        >
          <button
            type="button"
            onClick={() => setIsPanMode((p) => !p)}
            title="Mode Geser Kanvas (atau tahan Space / Klik Tengah)"
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded transition-colors ${
              isPanMode || isSpacePressed
                ? 'bg-cyan-500/20 text-cyan-300 font-medium'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Geser</span>
          </button>
          <span className="w-px h-4 bg-slate-800 mx-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={zoom <= 0.3}
            title="Zoom Out (- / Scroll Bawah)"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800/80 rounded disabled:opacity-35 transition-colors"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            title="Reset Zoom ke 100% (Tombol 0)"
            className="min-w-[46px] px-1.5 py-1 text-xs font-mono-tabular font-semibold text-slate-200 hover:text-cyan-300 hover:bg-slate-800/70 rounded transition-colors"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={zoom >= 4.0}
            title="Zoom In (+ / Scroll Atas)"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800/80 rounded disabled:opacity-35 transition-colors"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="w-px h-4 bg-slate-800 mx-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={handleFitToView}
            title="Sesuaikan ukuran papan ke layar"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:text-cyan-300 hover:bg-slate-800/80 rounded transition-colors"
          >
            <Scan className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Fit</span>
          </button>
          <button
            type="button"
            onClick={handleResetView}
            title="Pusatkan kembali kanvas (Reset Posisi & Zoom)"
            className="p-1.5 text-slate-300 hover:text-cyan-300 hover:bg-slate-800/80 rounded transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
