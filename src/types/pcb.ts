export type ComponentCategory =
  | 'mcu'
  | 'power'
  | 'actuator'
  | 'sensor'
  | 'tactile'
  | 'passive'
  | 'connector'
  | 'jumper';

export type ComponentMountType = 'THT' | 'SMD';

export type ComponentSymbolType =
  | 'mcu'
  | 'module'
  | 'power_module'
  | 'charger_module'
  | 'resistor'
  | 'capacitor'
  | 'elco'
  | 'diode'
  | 'led'
  | 'transistor'
  | 'mosfet'
  | 'regulator'
  | 'ic'
  | 'potentiometer'
  | 'jumper'
  | 'dip_connector'
  | 'dil_header'
  | 'sil_header'
  | 'usb_c'
  | 'dc_12v'
  | 'switch'
  | 'fuse'
  | 'crystal';

export type PinType =
  | 'power_12v'
  | 'power_5v'
  | 'power_3v3'
  | 'gnd'
  | 'gpio'
  | 'adc'
  | 'i2c_sda'
  | 'i2c_scl'
  | 'onewire'
  | 'pwm'
  | 'load';

export interface ConfigurablePinSpec {
  kind: 'dip' | 'dil' | 'sil';
  minPins: number;
  maxPins: number;
  step: number;
  defaultPins: number;
  rowSpacingMm?: number;
}

export interface PinDef {
  id: string;
  label: string;
  /** Offset in mm from component top-left origin */
  dx: number;
  dy: number;
  /** Drill hole diameter in mm (0 for SMD, 0.8-1.3 for THT) */
  drillMm: number;
  /** Copper pad diameter in mm (or circular bounding size) */
  padMm: number;
  /** Pad geometry: circle for THT, rect for SMD */
  padShape?: 'circle' | 'rect';
  /** Optional rectangular SMD pad dimensions in mm */
  padW?: number;
  padH?: number;
  type: PinType;
  /** Optional default MCU pin capability or Arduino/ESP GPIO number */
  gpioNum?: number;
  isInputOnly?: boolean;
  isAnalogCapable?: boolean;
  isPwmCapable?: boolean;
}

export interface ComponentDef {
  id: string;
  name: string;
  shortName: string;
  category: ComponentCategory;
  mountType?: ComponentMountType;
  symbolType?: ComponentSymbolType;
  description: string;
  footprint: string;
  /** Physical bounding box in mm */
  widthMm: number;
  heightMm: number;
  voltage: '3.3V' | '5V' | '3.3V-5V' | '5V-12V' | '12V';
  pins: PinDef[];
  /** Optional user-configurable pin count specification (DIP, DIL, SIL) */
  configurablePins?: ConfigurablePinSpec;
  /** Passive support parts automatically needed when assembling */
  supportParts?: {
    designatorPrefix: string;
    name: string;
    spec: string;
    footprint: string;
    note: string;
  }[];
}

export interface PlacedComponent {
  uid: string;
  defId: string;
  designator: string; // e.g., U1, K1, S1, SW1, J1
  label: string;
  /** Position in mm on the PCB */
  xMm: number;
  yMm: number;
  rotation: 0 | 90 | 180 | 270;
  /** Optional user-chosen pin count for configurable DIP/DIL/SIL connectors */
  customPinCount?: number;
  /** Optional user-entered value or silkscreen tag (e.g. 10kΩ, 470µF, LED Power) */
  customTag?: string;
  /** Lock component position & rotation so it cannot be dragged or auto-rearranged */
  locked?: boolean;
  /** Custom pin assignment overrides: component pin id -> MCU GPIO number or net name */
  pinOverrides?: Record<string, string>;
}

export interface BoardTextAnnotation {
  id: string;
  text: string;
  xMm: number;
  yMm: number;
  fontSizeMm: number;
  rotation: 0 | 90 | 180 | 270;
  color?: 'white' | 'cyan' | 'amber';
}

export interface NetConnection {
  id: string;
  netName: string;
  netType: 'power_12v' | 'power_5v' | 'power_3v3' | 'gnd' | 'signal' | 'i2c' | 'adc';
  fromUid: string;
  fromPinId: string;
  fromDesignator: string;
  fromPinLabel: string;
  toUid: string;
  toPinId: string;
  toDesignator: string;
  toPinLabel: string;
}

export interface PointMm {
  x: number;
  y: number;
}

export interface TracePinAnchor {
  uid: string;
  pinId: string;
}

export interface TraceSegment {
  id: string;
  netName: string;
  netType: NetConnection['netType'];
  layer: 'F.Cu' | 'B.Cu';
  widthMm: number;
  points: PointMm[];
  startAnchor?: TracePinAnchor;
  endAnchor?: TracePinAnchor;
}

export interface ViaPoint {
  id: string;
  xMm: number;
  yMm: number;
  drillMm: number;
  padMm: number;
  netName: string;
}

export interface BomItem {
  designators: string[];
  name: string;
  spec: string;
  footprint: string;
  qty: number;
  category: string;
  note: string;
}

export type ViewMode = 'pcb' | 'toner' | 'wiring' | 'sim' | 'mermaid' | 'sketch' | 'bom';
export type CopperMode = '1-layer' | '2-layer';
export type SolderMaskColor = 'green' | 'black' | 'blue' | 'red';
export type LayerViewFilter = 'all' | 'F.Cu' | 'B.Cu';
export type PrintLayerMode = 'bottom' | 'top' | 'both';
export type PcbToolMode = 'select' | 'draw' | 'edit' | 'text' | 'delete';

export interface TraceConflict {
  id: string;
  xMm: number;
  yMm: number;
  layer: 'F.Cu' | 'B.Cu';
  traceAId: string;
  traceBId: string;
  netA: string;
  netB: string;
  kind?: 'trace' | 'hole';
  label?: string;
}

export interface BoardConfig {
  projectName: string;
  widthMm: number;
  heightMm: number;
  copperMode: CopperMode;
  visibleLayer: LayerViewFilter;
  printLayerMode: PrintLayerMode;
  traceWidthMm: number;
  powerTraceWidthMm?: number;
  solderMask: SolderMaskColor;
  mirrorToner: boolean;
  showDrillGuides: boolean;
  showSilkscreen: boolean;
  mountingHoles: boolean;
  groundPlane: boolean;
  connectGndToPlane: boolean;
}

export interface RoutedBoard {
  placed: PlacedComponent[];
  connections: NetConnection[];
  traces: TraceSegment[];
  vias: ViaPoint[];
  bom: BomItem[];
  warnings: string[];
}

export interface BoardSnapshot {
  placed: PlacedComponent[];
  config: BoardConfig;
  editedTraces: Record<string, TraceSegment>;
  deletedTraceIds: string[];
  customTraces: TraceSegment[];
  customVias: ViaPoint[];
  boardTexts?: BoardTextAnnotation[];
}

export interface AiPinReassignment {
  compUid: string;
  compDesignator: string;
  pinId: string;
  suggestedMcuPinId: string;
  reason: string;
}

export interface AiComponentMove {
  uid: string;
  designator: string;
  newXMm: number;
  newYMm: number;
  newRotation: number;
  reason: string;
}

export interface AiValidationIssue {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  component: string;
  detail: string;
  fixHint: string;
}

export interface AiRouteValidationResult {
  overallStatus: 'PASS' | 'WARNING' | 'CRITICAL';
  routingScore: number;
  summary: string;
  recommendedCopperMode: CopperMode;
  recommendedTraceWidthMm: number;
  pinReassignments: AiPinReassignment[];
  componentMoves: AiComponentMove[];
  validationIssues: AiValidationIssue[];
  recommendedParts: Array<{ defId: string; reason: string }>;
}

export interface SimulationScenario {
  supplyVoltageV: number;
  loadActive: boolean;
  buttonPressed: boolean;
  reversePolarityTest: boolean;
  ambientTempC: number;
}

export interface SimRailStatus {
  name: string;
  nominalV: number;
  simulatedV: number;
  loadMa: number;
  status: 'STABIL' | 'DROP' | 'OVERVOLTAGE' | 'TERPUTUS';
  note: string;
}

export interface SimComponentState {
  designator: string;
  status: string;
  operatingV: number;
  currentMa: number;
  powerMw: number;
  tempC: number;
  behavior: string;
  visualState: 'active' | 'glow' | 'energized' | 'warning' | 'fault' | 'off';
}

export interface AiSimulationResult {
  verdict: 'AMAN' | 'PERINGATAN' | 'BAHAYA';
  summary: string;
  totalCurrentMa: number;
  totalPowerWatts: number;
  estimatedMaxTempC: number;
  rails: SimRailStatus[];
  componentStates: SimComponentState[];
  powerSequence: Array<{ timeMs: number; event: string; detail: string }>;
  protectionWarnings: Array<{
    severity: 'critical' | 'warning' | 'info';
    title: string;
    component: string;
    recommendation: string;
  }>;
}

export type ProjectStorageSource = 'local' | 'cloud';

export interface SavedPcbProject {
  id: string;
  name: string;
  source: ProjectStorageSource;
  ownerId?: string;
  config: BoardConfig;
  placed: PlacedComponent[];
  editedTraces: Record<string, TraceSegment>;
  deletedTraceIds: string[];
  customTraces: TraceSegment[];
  customVias: ViaPoint[];
  boardTexts?: BoardTextAnnotation[];
  sketchCode: string;
  simScenario?: SimulationScenario;
  componentCount: number;
  traceCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

