import { resolveComponentDef } from '../data/catalog';
import {
  AiRouteValidationResult,
  AiSimulationResult,
  BoardConfig,
  PlacedComponent,
  RoutedBoard,
  SimComponentState,
  SimRailStatus,
  SimulationScenario,
  TraceConflict,
} from '../types/pcb';
import { getPinWorldPos, getRotatedDims, isGndPin } from './autoRouter';

export interface DeterministicPowerAudit {
  hasMcu: boolean;
  hasPowerInput: boolean;
  hasStepDown: boolean;
  hasBoost: boolean;
  hasCharger: boolean;
  hasGndReturn: boolean;
  estimatedCurrentMa: number;
  rails: SimRailStatus[];
  componentPreview: Record<string, SimComponentState>;
  findings: Array<{
    severity: 'critical' | 'warning' | 'info';
    title: string;
    component: string;
    detail: string;
  }>;
}

function estimateComponentNominalMa(defId: string, loadActive: boolean): number {
  if (defId === 'esp32-devkit' || defId === 'esp32-c3-supermini') return 160;
  if (defId === 'esp8266-nodemcu' || defId === 'wemos-d1-mini') return 120;
  if (defId === 'arduino-uno' || defId === 'arduino-nano') return 45;
  if (defId === 'relay-1ch') return loadActive ? 75 : 5;
  if (defId === 'relay-2ch') return loadActive ? 145 : 8;
  if (defId === 'oled-ssd1306') return 22;
  if (defId === 'mq2-gas') return 150;
  if (defId === 'hcsr04') return 15;
  if (defId === 'buzzer-5v') return loadActive ? 30 : 0;
  if (defId === 'led-5mm' || defId === 'led-smd') return loadActive ? 15 : 0;
  if (defId === 'audio-dfplayer') return loadActive ? 120 : 20;
  if (defId === 'comm-rfid-rc522') return 26;
  if (defId === 'sd-card-spi') return 45;
  if (defId === 'driver-tb6612' || defId === 'driver-pca9685') return loadActive ? 250 : 12;
  if (defId.startsWith('sensor-') || defId === 'dht22' || defId === 'bme280' || defId === 'rtc-ds3231') return 6;
  return 4;
}

export function runDeterministicPowerAudit(
  routed: RoutedBoard,
  config: BoardConfig,
  scenario: SimulationScenario
): DeterministicPowerAudit {
  const placed = routed.placed;
  const hasMcu = placed.some((c) => resolveComponentDef(c)?.category === 'mcu');
  const hasPowerInput = placed.some(
    (c) =>
      c.defId === 'term-2p' ||
      c.defId === 'term-3p' ||
      c.defId === 'barrel-dc' ||
      c.defId === 'term-12v-2p' ||
      c.defId === 'term-12v-4p' ||
      c.defId === 'barrel-dc-12v' ||
      c.defId === 'usb-c-power-mod' ||
      c.defId === 'usb-c-data-mod' ||
      c.defId === 'charger-tp4056'
  );
  const hasStepDown = placed.some(
    (c) =>
      c.defId === 'buck-mp1584' ||
      c.defId === 'buck-lm2596' ||
      c.defId === 'buck-mini360' ||
      c.defId === 'reg-7805-tht'
  );
  const hasBoost = placed.some(
    (c) => c.defId === 'boost-xl6009' || c.defId === 'boost-mt3608'
  );
  const hasCharger = placed.some((c) => c.defId === 'charger-tp4056');
  const hasGndReturn =
    (config.groundPlane && config.connectGndToPlane) ||
    placed.filter((c) => resolveComponentDef(c)?.pins.some((p) => isGndPin(c, p))).length <= 1 ||
    routed.connections.some((c) => c.netType === 'gnd');

  const findings: DeterministicPowerAudit['findings'] = [];
  const vin = scenario.supplyVoltageV;

  if (scenario.reversePolarityTest && !placed.some((c) => c.defId.includes('diode'))) {
    findings.push({
      severity: 'critical',
      title: 'Tidak Ada Proteksi Polaritas Terbalik (Reverse Polarity)',
      component: 'PSU / Input',
      detail: 'Saat uji polaritas terbalik, rangkaian tidak memiliki dioda seri/Schottky proteksi di jalur input.',
    });
  }

  if (vin > 6.5 && !hasStepDown) {
    findings.push({
      severity: 'critical',
      title: `Overvoltage Input ${vin.toFixed(1)}V Tanpa Step-Down Buck / LM7805`,
      component: 'MCU & Sensor 5V',
      detail: `Tegangan sumber ${vin.toFixed(1)}V masuk langsung ke rel +5V tanpa modul Buck (MP1584/LM2596) atau regulator LM7805.`,
    });
  }

  if (vin < 4.5 && !hasBoost && placed.some((c) => c.defId === 'relay-1ch' || c.defId === 'relay-2ch' || c.defId === 'hcsr04')) {
    findings.push({
      severity: 'warning',
      title: `Tegangan ${vin.toFixed(1)}V Kurang untuk Relay/Sensor 5V`,
      component: 'Rel +5V',
      detail: 'Gunakan modul Boost (MT3608/XL6009) jika memakai baterai 3.7V untuk mensuplai perangkat 5V.',
    });
  }

  if (!hasGndReturn) {
    findings.push({
      severity: 'critical',
      title: 'Rel Ground (GND) Tidak Terhubung Merata',
      component: 'GND Net',
      detail: 'Sebagian komponen belum terhubung ke referensi GND bersama.',
    });
  }

  const hasLed = placed.some((c) => c.defId === 'led-5mm' || c.defId === 'led-smd');
  const hasResistor = placed.some((c) => c.defId === 'resistor-tht' || c.defId === 'resistor-smd');
  if (hasLed && !hasResistor) {
    findings.push({
      severity: 'warning',
      title: 'LED Tanpa Resistor Pembatas Arus (220Ω–330Ω)',
      component: 'LED',
      detail: 'Tambahkan resistor seri agar arus pin GPIO MCU & LED tetap aman (< 15mA).',
    });
  }

  const hasBuckOrBoost = hasStepDown || hasBoost;
  const effectivePowerTraceW = config.powerTraceWidthMm ?? Math.max(config.traceWidthMm, 0.8);
  if (hasBuckOrBoost && effectivePowerTraceW < 0.8) {
    findings.push({
      severity: 'info',
      title: `Lebar Jalur Daya ${effectivePowerTraceW}mm Relatif Tipis untuk Arus Buck/Boost`,
      component: 'Rel Daya',
      detail: 'Disarankan ketebalan jalur daya minimal 0.8mm–1.5mm untuk jalur arus utama modul daya.',
    });
  }

  const has3v3Device = placed.some((c) =>
    resolveComponentDef(c)?.pins.some((p) => p.type === 'power_3v3')
  );
  const v5Sim =
    scenario.reversePolarityTest
      ? -vin
      : vin > 6.5 && hasStepDown
      ? 5.0
      : vin < 4.5 && hasBoost
      ? 5.0
      : vin;
  const v33Sim = scenario.reversePolarityTest ? 0 : v5Sim >= 3.6 ? 3.3 : Math.max(0, v5Sim - 0.3);

  let totalMa = 0;
  const componentPreview: Record<string, SimComponentState> = {};

  for (const comp of placed) {
    const def = resolveComponentDef(comp);
    if (!def) continue;
    const ma = scenario.reversePolarityTest ? 0 : estimateComponentNominalMa(comp.defId, scenario.loadActive);
    totalMa += ma;

    const uses3v3 = def.pins.some((p) => p.type === 'power_3v3');
    const opV = uses3v3 && !def.pins.some((p) => p.type === 'power_5v') ? v33Sim : v5Sim;
    const isOvervolt = opV > 6.2 && !def.id.startsWith('buck-') && !def.id.startsWith('reg-7805') && def.category !== 'connector';
    const isUndervolt = opV > 0 && opV < 2.9 && def.category === 'mcu';

    let visualState: SimComponentState['visualState'] = 'active';
    if (scenario.reversePolarityTest || isOvervolt || !hasGndReturn) {
      visualState = 'fault';
    } else if (isUndervolt) {
      visualState = 'warning';
    } else if (def.id === 'led-5mm' || def.id === 'led-smd') {
      visualState = scenario.loadActive || scenario.buttonPressed ? 'glow' : 'off';
    } else if (def.id.includes('relay') || def.id.includes('mosfet') || def.id.includes('buzzer')) {
      visualState = scenario.loadActive ? 'energized' : 'active';
    } else if (def.category === 'power') {
      visualState = 'energized';
    }

    const powerMw = Math.round(Math.abs(opV) * ma);
    const tempC = Number(
      (scenario.ambientTempC + Math.min(48, powerMw * 0.014)).toFixed(1)
    );

    componentPreview[comp.designator] = {
      designator: comp.designator,
      status:
        visualState === 'fault'
          ? 'GANGGUAN / OVERVOLT'
          : visualState === 'warning'
          ? 'TEGANGAN RENDAH'
          : visualState === 'glow'
          ? 'MENYALA (GLOW)'
          : visualState === 'energized'
          ? 'AKTIF BERBEBAN'
          : visualState === 'off'
          ? 'STANDBY'
          : 'NORMAL',
      operatingV: Number(opV.toFixed(2)),
      currentMa: ma,
      powerMw,
      tempC,
      behavior:
        visualState === 'fault'
          ? `Tegangan ${opV.toFixed(1)}V di luar batas aman!`
          : `Beroperasi pada ${opV.toFixed(1)}V (${ma} mA)`,
      visualState,
    };
  }

  const v5LoadMa = Math.round(totalMa * 0.65);
  const v33LoadMa = has3v3Device ? Math.round(totalMa * 0.35) : 0;

  const rails: SimRailStatus[] = [
    {
      name: 'Vin (Sumber)',
      nominalV: vin,
      simulatedV: scenario.reversePolarityTest ? -vin : vin,
      loadMa: totalMa,
      status: scenario.reversePolarityTest ? 'OVERVOLTAGE' : 'STABIL',
      note: hasPowerInput ? 'Masuk via terminal/charger PCB' : 'Simulasi injeksi rel utama',
    },
    {
      name: '+5V Rail',
      nominalV: 5.0,
      simulatedV: Number(v5Sim.toFixed(2)),
      loadMa: v5LoadMa,
      status:
        v5Sim > 5.8
          ? 'OVERVOLTAGE'
          : v5Sim < 4.4
          ? 'DROP'
          : !hasGndReturn
          ? 'TERPUTUS'
          : 'STABIL',
      note: hasStepDown
        ? 'Diregulasi oleh Step-Down Buck / LM7805'
        : hasBoost
        ? 'Dinaikkan oleh modul Boost'
        : 'Langsung dari input 5V',
    },
  ];

  if (has3v3Device) {
    rails.push({
      name: '+3.3V Rail',
      nominalV: 3.3,
      simulatedV: Number(v33Sim.toFixed(2)),
      loadMa: v33LoadMa,
      status: v33Sim < 2.9 ? 'DROP' : v33Sim > 3.6 ? 'OVERVOLTAGE' : 'STABIL',
      note: 'Suplai MCU/I2C OLED & sensor 3.3V',
    });
  }

  return {
    hasMcu,
    hasPowerInput,
    hasStepDown,
    hasBoost,
    hasCharger,
    hasGndReturn,
    estimatedCurrentMa: totalMa,
    rails,
    componentPreview,
    findings,
  };
}

function buildCompactBoardPayload(routed: RoutedBoard, config: BoardConfig, conflicts?: TraceConflict[]) {
  return {
    config: {
      projectName: config.projectName,
      widthMm: config.widthMm,
      heightMm: config.heightMm,
      copperMode: config.copperMode,
      traceWidthMm: config.traceWidthMm,
      groundPlane: config.groundPlane,
      connectGndToPlane: config.connectGndToPlane,
      mountingHoles: config.mountingHoles,
    },
    components: routed.placed.map((comp) => {
      const def = resolveComponentDef(comp);
      const dims = def ? getRotatedDims(def, comp.rotation) : { widthMm: 0, heightMm: 0 };
      return {
        uid: comp.uid,
        defId: comp.defId,
        designator: comp.designator,
        name: def?.shortName ?? comp.label,
        category: def?.category,
        voltage: def?.voltage,
        xMm: Number(comp.xMm.toFixed(2)),
        yMm: Number(comp.yMm.toFixed(2)),
        widthMm: dims.widthMm,
        heightMm: dims.heightMm,
        rotation: comp.rotation,
        pinOverrides: comp.pinOverrides ?? {},
        pins: (def?.pins ?? []).map((p) => {
          const wp = getPinWorldPos(comp, p);
          return {
            id: p.id,
            label: p.label,
            type: p.type,
            xMm: Number(wp.x.toFixed(2)),
            yMm: Number(wp.y.toFixed(2)),
            isInputOnly: p.isInputOnly,
            isPwmCapable: p.isPwmCapable,
            isAnalogCapable: p.isAnalogCapable,
          };
        }),
      };
    }),
    connections: routed.connections.map((c) => ({
      netName: c.netName,
      netType: c.netType,
      from: `${c.fromDesignator}.${c.fromPinLabel}`,
      to: `${c.toDesignator}.${c.toPinLabel}`,
    })),
    tracesSummary: {
      total: routed.traces.length,
      topCount: routed.traces.filter((t) => t.layer === 'F.Cu').length,
      bottomCount: routed.traces.filter((t) => t.layer === 'B.Cu').length,
      viasCount: routed.vias.length,
    },
    drcConflicts: (conflicts ?? []).map((c) => ({
      kind: c.kind ?? 'trace',
      layer: c.layer,
      netA: c.netA,
      netB: c.netB,
      xMm: c.xMm,
      yMm: c.yMm,
      label: c.label,
    })),
    warnings: routed.warnings,
  };
}

export async function requestAiRouteValidation(
  routed: RoutedBoard,
  config: BoardConfig,
  conflicts: TraceConflict[]
): Promise<AiRouteValidationResult> {
  const payload = buildCompactBoardPayload(routed, config, conflicts);
  const res = await fetch('/api/ai/route-validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Gagal menjalankan AI Routing & Validasi (HTTP ${res.status})`);
  }
  return data as AiRouteValidationResult;
}

export async function requestAiPowerSimulation(
  routed: RoutedBoard,
  config: BoardConfig,
  scenario: SimulationScenario
): Promise<AiSimulationResult> {
  const localAudit = runDeterministicPowerAudit(routed, config, scenario);
  const payload = {
    ...buildCompactBoardPayload(routed, config),
    scenario,
    localAudit: {
      hasMcu: localAudit.hasMcu,
      hasPowerInput: localAudit.hasPowerInput,
      hasStepDown: localAudit.hasStepDown,
      hasBoost: localAudit.hasBoost,
      hasCharger: localAudit.hasCharger,
      hasGndReturn: localAudit.hasGndReturn,
      estimatedCurrentMa: localAudit.estimatedCurrentMa,
      findings: localAudit.findings,
    },
  };
  const res = await fetch('/api/ai/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Gagal menjalankan Simulasi AI (HTTP ${res.status})`);
  }
  return data as AiSimulationResult;
}

export function applyAiRoutingSuggestions(
  placed: PlacedComponent[],
  config: BoardConfig,
  aiResult: AiRouteValidationResult
): {
  nextPlaced: PlacedComponent[];
  nextConfig: BoardConfig;
  appliedMoves: number;
  appliedPins: number;
} {
  let nextPlaced = placed.map((c) => ({
    ...c,
    pinOverrides: c.pinOverrides ? { ...c.pinOverrides } : undefined,
  }));

  const mcu = nextPlaced.find((c) => resolveComponentDef(c)?.category === 'mcu');
  const mcuDef = mcu ? resolveComponentDef(mcu) : undefined;
  const validMcuPinIds = new Set(
    (mcuDef?.pins ?? [])
      .filter((p) => p.type === 'gpio' || p.type === 'adc' || p.type === 'pwm')
      .map((p) => p.id.toUpperCase())
  );

  let appliedPins = 0;
  for (const reassign of aiResult.pinReassignments) {
    const target = nextPlaced.find(
      (c) => c.uid === reassign.compUid || c.designator === reassign.compDesignator
    );
    if (!target) continue;
    const def = resolveComponentDef(target);
    if (!def || def.category === 'mcu') continue;
    const hasPin = def.pins.some((p) => p.id === reassign.pinId);
    const sug = reassign.suggestedMcuPinId.trim().toUpperCase();
    if (!hasPin || !validMcuPinIds.has(sug)) continue;
    target.pinOverrides = {
      ...(target.pinOverrides ?? {}),
      [reassign.pinId]: sug,
    };
    appliedPins++;
  }

  let appliedMoves = 0;
  const margin = 4.0;
  for (const mv of aiResult.componentMoves) {
    const idx = nextPlaced.findIndex((c) => c.uid === mv.uid || c.designator === mv.designator);
    if (idx === -1) continue;
    const comp = nextPlaced[idx];
    if (comp.locked) continue;
    const def = resolveComponentDef(comp);
    if (!def) continue;

    const validRot = ([0, 90, 180, 270].includes(mv.newRotation)
      ? mv.newRotation
      : comp.rotation) as 0 | 90 | 180 | 270;
    const dims = getRotatedDims(def, validRot);
    const nx = Math.max(margin, Math.min(config.widthMm - dims.widthMm - margin, mv.newXMm));
    const ny = Math.max(margin, Math.min(config.heightMm - dims.heightMm - margin, mv.newYMm));

    // Reject move if it overlaps any other component
    const overlapsOther = nextPlaced.some((other, oIdx) => {
      if (oIdx === idx) return false;
      const oDef = resolveComponentDef(other);
      if (!oDef) return false;
      const oDims = getRotatedDims(oDef, other.rotation);
      return (
        nx < other.xMm + oDims.widthMm + 2.0 &&
        nx + dims.widthMm + 2.0 > other.xMm &&
        ny < other.yMm + oDims.heightMm + 2.0 &&
        ny + dims.heightMm + 2.0 > other.yMm
      );
    });

    if (!overlapsOther) {
      nextPlaced[idx] = {
        ...comp,
        xMm: Number(nx.toFixed(2)),
        yMm: Number(ny.toFixed(2)),
        rotation: validRot,
      };
      appliedMoves++;
    }
  }

  const recWidth = Number(aiResult.recommendedTraceWidthMm);
  const nextWidth =
    Number.isFinite(recWidth) && recWidth >= 0.15 && recWidth <= 5.0
      ? Number(recWidth.toFixed(2))
      : config.traceWidthMm;

  const nextConfig: BoardConfig = {
    ...config,
    copperMode: aiResult.recommendedCopperMode ?? config.copperMode,
    traceWidthMm: nextWidth,
  };

  return { nextPlaced, nextConfig, appliedMoves, appliedPins };
}
