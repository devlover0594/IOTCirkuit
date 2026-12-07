import {
  buildConfiguredComponentDef,
  CATALOG_MAP,
  resolveComponentDef,
} from '../data/catalog';
import {
  BoardConfig,
  BomItem,
  ComponentDef,
  NetConnection,
  PinDef,
  PlacedComponent,
  PointMm,
  RoutedBoard,
  TraceConflict,
  TracePinAnchor,
  TraceSegment,
  ViaPoint,
} from '../types/pcb';

function snap(val: number, grid = 1.27): number {
  return Math.round(val / grid) * grid;
}

export function getPinWorldPos(comp: PlacedComponent, pin: PinDef): PointMm {
  const def = resolveComponentDef(comp);
  if (!def) return { x: comp.xMm + pin.dx, y: comp.yMm + pin.dy };
  const w = def.widthMm;
  const h = def.heightMm;
  switch (comp.rotation) {
    case 90:
      return { x: comp.xMm + (h - pin.dy), y: comp.yMm + pin.dx };
    case 180:
      return { x: comp.xMm + (w - pin.dx), y: comp.yMm + (h - pin.dy) };
    case 270:
      return { x: comp.xMm + pin.dy, y: comp.yMm + (w - pin.dx) };
    default:
      return { x: comp.xMm + pin.dx, y: comp.yMm + pin.dy };
  }
}

export function isGndPin(comp: PlacedComponent, pin: PinDef): boolean {
  const override = comp.pinOverrides?.[pin.id]?.trim().toUpperCase();
  if (override === 'NC') return false;
  if (override === 'GND' || override === 'GROUND') {
    return true;
  }
  if (override && (override === '+5V' || override === '5V' || override === 'VCC_5V' || override === '+3V3' || override === '3V3' || override === '+3.3V' || override === '3.3V' || override === 'VCC_3V3' || override === '+12V' || override === '12V' || override === 'VCC_12V')) {
    return false;
  }
  if (pin.type === 'gnd') return true;
  const lbl = pin.label.trim().toUpperCase();
  if (lbl === 'GND' || /^GND\d*$/.test(lbl) || lbl.includes('GROUND') || lbl.includes('(GND)')) {
    return true;
  }
  return false;
}

export function getRotatedDims(def: ComponentDef, rotation: 0 | 90 | 180 | 270) {
  if (rotation === 90 || rotation === 270) {
    return { widthMm: def.heightMm, heightMm: def.widthMm };
  }
  return { widthMm: def.widthMm, heightMm: def.heightMm };
}

function getDesignatorPrefix(def: ComponentDef): string {
  switch (def.category) {
    case 'mcu':
      return 'U';
    case 'power':
      return def.id.includes('charger') ? 'CHG' : 'PS';
    case 'actuator':
      if (def.id.includes('relay')) return 'K';
      if (def.id.includes('buzzer')) return 'BZ';
      if (def.id.includes('dfplayer')) return 'MP';
      if (def.id.includes('pca9685') || def.id.includes('driver')) return 'DRV';
      return 'Q';
    case 'sensor':
      return def.id.includes('oled') ? 'DSP' : 'S';
    case 'tactile':
      return def.id.includes('led') ? 'LED' : def.id.includes('pot') ? 'RV' : 'SW';
    case 'passive':
      if (def.id.includes('resistor')) return 'R';
      if (def.id.includes('elco') || def.id.includes('cap')) return 'C';
      if (def.id.includes('diode')) return 'D';
      if (def.id.includes('transistor') || def.id.includes('mosfet')) return 'Q';
      if (def.id.includes('reg')) return 'VR';
      if (def.id.includes('opto')) return 'IC';
      return 'P';
    case 'jumper':
      return 'J';
    case 'connector':
      return 'CN';
    default:
      return 'X';
  }
}

export function autoPlaceComponents(
  componentIds: string[],
  boardWidthMm: number,
  boardHeightMm: number,
  pinOverridesList?: Array<Record<string, string> | undefined>,
  customPinCountsList?: Array<number | undefined>,
  customTagsList?: Array<string | undefined>
): PlacedComponent[] {
  const counts: Record<string, number> = {};
  const placed: PlacedComponent[] = [];

  const defsWithIdx = componentIds
    .map((id, idx) => {
      const base = CATALOG_MAP[id];
      const def = base ? buildConfiguredComponentDef(base, customPinCountsList?.[idx]) : undefined;
      return { def, idx };
    })
    .filter((item): item is { def: ComponentDef; idx: number } => Boolean(item.def));

  const mcus = defsWithIdx.filter((d) => d.def.category === 'mcu');
  const powers = defsWithIdx.filter((d) => d.def.category === 'power');
  const connectors = defsWithIdx.filter((d) => d.def.category === 'connector');
  const actuators = defsWithIdx.filter((d) => d.def.category === 'actuator');
  const sensors = defsWithIdx.filter((d) => d.def.category === 'sensor');
  const tactiles = defsWithIdx.filter((d) => d.def.category === 'tactile');
  const passives = defsWithIdx.filter((d) => d.def.category === 'passive');
  const jumpers = defsWithIdx.filter((d) => d.def.category === 'jumper');

  const occupied: Array<{ x: number; y: number; w: number; h: number }> = [];
  const margin = 5.0;

  const overlaps = (x: number, y: number, w: number, h: number, gap: number) => {
    for (const r of occupied) {
      if (x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y) {
        return true;
      }
    }
    return false;
  };

  const placeInZone = (
    def: ComponentDef,
    origIdx: number,
    prefX: number,
    prefY: number
  ) => {
    const prefix = getDesignatorPrefix(def);
    counts[prefix] = (counts[prefix] || 0) + 1;
    const designator = `${prefix}${counts[prefix]}`;

    const clampedPrefX = Math.max(margin, Math.min(boardWidthMm - def.widthMm - margin, prefX));
    const clampedPrefY = Math.max(margin, Math.min(boardHeightMm - def.heightMm - margin, prefY));

    const candidatesRot: Array<0 | 90> = [0, 90];
    let bestX = snap(clampedPrefX, 1.27);
    let bestY = snap(clampedPrefY, 1.27);
    let bestRot: 0 | 90 = 0;

    if (
      overlaps(bestX, bestY, def.widthMm, def.heightMm, 3.5) ||
      bestX < margin ||
      bestX + def.widthMm > boardWidthMm - margin ||
      bestY < margin ||
      bestY + def.heightMm > boardHeightMm - margin
    ) {
      let found = false;
      for (const rot of candidatesRot) {
        if (found) break;
        const candW = rot === 90 ? def.heightMm : def.widthMm;
        const candH = rot === 90 ? def.widthMm : def.heightMm;
        const gaps = rot === 0 ? [3.5, 2.0, 0.8, 0] : [2.0, 0.8, 0];
        for (const tryGap of gaps) {
          const searchMargin = tryGap === 0 ? 3.5 : margin;
          let minScore = Infinity;
          for (
            let sy = searchMargin;
            sy <= boardHeightMm - candH - searchMargin + 0.01;
            sy += 1.27
          ) {
            for (
              let sx = searchMargin;
              sx <= boardWidthMm - candW - searchMargin + 0.01;
              sx += 1.27
            ) {
              const rx = snap(sx, 1.27);
              const ry = snap(sy, 1.27);
              if (
                rx < searchMargin - 0.1 ||
                ry < searchMargin - 0.1 ||
                rx + candW > boardWidthMm - searchMargin + 0.1 ||
                ry + candH > boardHeightMm - searchMargin + 0.1
              ) {
                continue;
              }
              if (!overlaps(rx, ry, candW, candH, tryGap)) {
                const dist = Math.hypot(rx - clampedPrefX, ry - clampedPrefY);
                if (dist < minScore) {
                  minScore = dist;
                  bestX = rx;
                  bestY = ry;
                  bestRot = rot;
                  found = true;
                }
              }
            }
          }
          if (found) break;
        }
      }
    }

    const finalDims = getRotatedDims(def, bestRot);
    occupied.push({ x: bestX, y: bestY, w: finalDims.widthMm, h: finalDims.heightMm });

    const customPinCount = customPinCountsList?.[origIdx];
    const customTag = customTagsList?.[origIdx]?.trim();
    placed.push({
      uid: `${def.id}-${origIdx}-${Math.random().toString(36).slice(2, 6)}`,
      defId: def.id,
      designator,
      label: def.shortName,
      xMm: bestX,
      yMm: bestY,
      rotation: bestRot,
      ...(customPinCount !== undefined ? { customPinCount } : {}),
      ...(customTag ? { customTag } : {}),
      pinOverrides: pinOverridesList?.[origIdx],
    });
  };

  const hasConnectors = connectors.length > 0;
  // 1. Place MCU centered-left (leave room on left for power/terminal connectors)
  mcus.forEach((m, i) => {
    const leftRoom = hasConnectors && boardWidthMm >= 85 ? margin + 17.5 : margin + 5;
    const px =
      i === 0
        ? m.def.widthMm >= 50
          ? leftRoom
          : Math.max(leftRoom, boardWidthMm * 0.26 - m.def.widthMm / 2)
        : margin + i * 34;
    const py = Math.max(margin, (boardHeightMm - m.def.heightMm) / 2);
    placeInZone(m.def, m.idx, px, py);
  });

  const mcuRightEdge = placed.reduce((maxX, p) => {
    const d = resolveComponentDef(p);
    const r = d ? getRotatedDims(d, p.rotation) : { widthMm: 0 };
    return Math.max(maxX, p.xMm + r.widthMm);
  }, margin);

  // 2. Place Power/External Connectors along left edge (below top-left mounting hole)
  let connY = margin + 2.5;
  connectors.forEach((c) => {
    placeInZone(c.def, c.idx, margin, connY);
    connY += c.def.heightMm + 4;
  });

  // 2b. Place Power Buck, Boost & Charger Modules along lower-left / center-bottom power zone
  let pwrX = margin;
  let pwrY = Math.max(connY + 2, boardHeightMm - 28);
  powers.forEach((pw) => {
    placeInZone(pw.def, pw.idx, pwrX, pwrY);
    pwrX += pw.def.widthMm + 4;
    if (pwrX > boardWidthMm - 35) {
      pwrX = margin;
      pwrY = Math.max(margin, pwrY - pw.def.heightMm - 4);
    }
  });

  // 3. Place Actuators (largest first so big modules get clean open area) on top-right
  const sortedActuators = [...actuators].sort(
    (a, b) => b.def.widthMm * b.def.heightMm - a.def.widthMm * a.def.heightMm
  );
  let actY = margin;
  sortedActuators.forEach((a) => {
    placeInZone(a.def, a.idx, boardWidthMm - a.def.widthMm - margin, actY);
    actY += a.def.heightMm + 4;
  });

  // 4. Place Sensors (largest first, e.g. OLED 27x27 before smaller breakout boards) in mid-right
  const sortedSensors = [...sensors].sort(
    (a, b) => b.def.widthMm * b.def.heightMm - a.def.widthMm * a.def.heightMm
  );
  let senX = Math.max(boardWidthMm * 0.52, mcuRightEdge + 3.5);
  let senY = margin;
  sortedSensors.forEach((s) => {
    if (senY + s.def.heightMm > boardHeightMm - 14) {
      senY = margin;
      senX += 18;
    }
    placeInZone(s.def, s.idx, senX, senY);
    senY += s.def.heightMm + 4;
  });

  // 5. Place Tactile Buttons & LEDs along bottom/remaining space
  let tacX = margin + 14;
  tactiles.forEach((t) => {
    placeInZone(t.def, t.idx, tacX, boardHeightMm - t.def.heightMm - margin);
    tacX += t.def.widthMm + 4;
  });

  // 6. Place Discrete/Passive parts (Resistor, Elco, Diode, Transistor, SMD MOSFET)
  let pasX = margin + 2;
  let pasY = boardHeightMm - 18;
  passives.forEach((p) => {
    placeInZone(p.def, p.idx, pasX, pasY);
    pasX += p.def.widthMm + 3;
    if (pasX > boardWidthMm - 20) {
      pasX = boardWidthMm * 0.48;
      pasY = Math.max(margin, pasY - 12);
    }
  });

  // 7. Place manual Jumpers in open middle zone
  let jmpY = boardHeightMm * 0.45;
  jumpers.forEach((j) => {
    placeInZone(j.def, j.idx, boardWidthMm * 0.46, jmpY);
    jmpY += j.def.heightMm + 4;
  });

  return placed;
}

export function buildBom(placed: PlacedComponent[]): BomItem[] {
  const groups = new Map<string, BomItem>();

  for (const comp of placed) {
    const def = resolveComponentDef(comp);
    if (!def) continue;

    const customTag = comp.customTag?.trim();
    const baseKey = def.configurablePins ? `${def.id}-${def.pins.length}` : def.id;
    const key = customTag ? `${baseKey}::tag:${customTag.toLowerCase()}` : baseKey;
    const existing = groups.get(key);
    if (existing) {
      existing.designators.push(comp.designator);
      existing.qty += 1;
    } else {
      groups.set(key, {
        designators: [comp.designator],
        name: customTag ? `${def.name} [${customTag}]` : def.name,
        spec: customTag ? `${customTag} · ${def.voltage}` : def.voltage,
        footprint: def.footprint,
        qty: 1,
        category: def.category.toUpperCase(),
        note: def.description,
      });
    }

    if (def.supportParts) {
      def.supportParts.forEach((sp, spIdx) => {
        const spKey = `sp-${sp.name}-${sp.spec}`;
        const spDesignator = `${sp.designatorPrefix}(${comp.designator})`;
        const exSp = groups.get(spKey);
        if (exSp) {
          exSp.designators.push(spDesignator);
          exSp.qty += 1;
        } else {
          groups.set(`${spKey}-${spIdx === 0 ? '' : ''}`, {
            designators: [spDesignator],
            name: sp.name,
            spec: sp.spec,
            footprint: sp.footprint,
            qty: 1,
            category: 'PENDUKUNG',
            note: sp.note,
          });
        }
      });
    }
  }

  if (placed.length > 0) {
    groups.set('pcb-mounting', {
      designators: ['MH1–MH4'],
      name: 'Spacer & Baut PCB M3 Kuningan/Nylon',
      spec: 'M3 × 10mm',
      footprint: 'HOLE-3.2MM',
      qty: 4,
      category: 'MEKANIK',
      note: 'Untuk 4 lubang mounting sudut papan PCB',
    });
  }

  return Array.from(groups.values());
}

function buildMinimumSpanningTree(
  nodes: Array<{ comp: PlacedComponent; pin: PinDef; pos: PointMm }>,
  netName: string,
  netType: NetConnection['netType'],
  idPrefix: string
): NetConnection[] {
  if (nodes.length < 2) return [];
  const visited = new Set<number>([0]);
  const edges: NetConnection[] = [];

  while (visited.size < nodes.length) {
    let bestDist = Infinity;
    let bestFrom = 0;
    let bestTo = 0;

    for (const u of visited) {
      for (let v = 0; v < nodes.length; v++) {
        if (visited.has(v)) continue;
        const dx = nodes[u].pos.x - nodes[v].pos.x;
        const dy = nodes[u].pos.y - nodes[v].pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) {
          bestDist = dist;
          bestFrom = u;
          bestTo = v;
        }
      }
    }

    visited.add(bestTo);
    const a = nodes[bestFrom];
    const b = nodes[bestTo];
    edges.push({
      id: `${idPrefix}-${edges.length}`,
      netName,
      netType,
      fromUid: a.comp.uid,
      fromPinId: a.pin.id,
      fromDesignator: a.comp.designator,
      fromPinLabel: a.pin.label,
      toUid: b.comp.uid,
      toPinId: b.pin.id,
      toDesignator: b.comp.designator,
      toPinLabel: b.pin.label,
    });
  }

  return edges;
}

export function routePcb(placed: PlacedComponent[], config: BoardConfig): RoutedBoard {
  const warnings: string[] = [];
  const connections: NetConnection[] = [];

  const mcus = placed.filter((p) => resolveComponentDef(p)?.category === 'mcu');
  const mainMcu = mcus[0];

  if (!mainMcu) {
    if (placed.length > 0) {
      warnings.push('Tambahkan Mikrokontroler (ESP32 / NodeMCU / Arduino Nano) agar jalur sinyal dapat dirute otomatis.');
    }
    return {
      placed,
      connections: [],
      traces: [],
      vias: [],
      bom: buildBom(placed),
      warnings,
    };
  }

  const mcuDef = resolveComponentDef(mainMcu) ?? CATALOG_MAP[mainMcu.defId];

  // Collect power & ground nodes across all placed components
  const gndNodes: Array<{ comp: PlacedComponent; pin: PinDef; pos: PointMm }> = [];
  const v12Nodes: Array<{ comp: PlacedComponent; pin: PinDef; pos: PointMm }> = [];
  const v5Nodes: Array<{ comp: PlacedComponent; pin: PinDef; pos: PointMm }> = [];
  const v33Nodes: Array<{ comp: PlacedComponent; pin: PinDef; pos: PointMm }> = [];
  const sdaNodes: Array<{ comp: PlacedComponent; pin: PinDef; pos: PointMm }> = [];
  const sclNodes: Array<{ comp: PlacedComponent; pin: PinDef; pos: PointMm }> = [];

  const getOverrideRail = (comp: PlacedComponent, pin: PinDef) => {
    const ov = comp.pinOverrides?.[pin.id]?.trim().toUpperCase();
    if (!ov) return null;
    if (ov === 'NC') return 'NC';
    if (ov === 'GND' || ov === 'GROUND') return 'GND';
    if (ov === '+5V' || ov === '5V' || ov === 'VCC_5V') return '+5V';
    if (ov === '+3V3' || ov === '3V3' || ov === '+3.3V' || ov === '3.3V' || ov === 'VCC_3V3') return '+3V3';
    if (ov === '+12V' || ov === '12V' || ov === 'VCC_12V') return '+12V';
    return null;
  };

  for (const comp of placed) {
    const def = resolveComponentDef(comp);
    if (!def) continue;
    for (const pin of def.pins) {
      const ovRail = getOverrideRail(comp, pin);
      if (ovRail === 'NC') continue;
      const pos = getPinWorldPos(comp, pin);
      if (ovRail === 'GND' || (!ovRail && isGndPin(comp, pin))) {
        gndNodes.push({ comp, pin, pos });
      } else if (ovRail === '+12V' || (!ovRail && pin.type === 'power_12v')) {
        v12Nodes.push({ comp, pin, pos });
      } else if (ovRail === '+5V' || (!ovRail && pin.type === 'power_5v')) {
        v5Nodes.push({ comp, pin, pos });
      } else if (ovRail === '+3V3' || (!ovRail && pin.type === 'power_3v3')) {
        v33Nodes.push({ comp, pin, pos });
      } else if (pin.type === 'i2c_sda') {
        sdaNodes.push({ comp, pin, pos });
      } else if (pin.type === 'i2c_scl') {
        sclNodes.push({ comp, pin, pos });
      }
    }
  }

  // If MCU is 5V-only (Arduino Nano) and has 3V3 pin, 3V3 sensors can still connect to MCU 3V3
  connections.push(...buildMinimumSpanningTree(gndNodes, 'GND', 'gnd', 'gnd'));
  connections.push(...buildMinimumSpanningTree(v12Nodes, '+12V', 'power_12v', 'v12'));
  connections.push(...buildMinimumSpanningTree(v5Nodes, '+5V', 'power_5v', 'v5'));
  connections.push(...buildMinimumSpanningTree(v33Nodes, '+3V3', 'power_3v3', 'v33'));
  connections.push(...buildMinimumSpanningTree(sdaNodes, 'I2C_SDA', 'i2c', 'sda'));
  connections.push(...buildMinimumSpanningTree(sclNodes, 'I2C_SCL', 'i2c', 'scl'));

  // Track used MCU GPIO pins
  const usedMcuPinIds = new Set<string>();
  for (const p of mcuDef.pins) {
    if (p.type === 'i2c_sda' && sdaNodes.length > 1) usedMcuPinIds.add(p.id);
    if (p.type === 'i2c_scl' && sclNodes.length > 1) usedMcuPinIds.add(p.id);
  }

  // Sort preferred MCU pins for clean routing (avoid boot/strapping/flash pins first)
  const mcuSignalPins = mcuDef.pins.filter(
    (p) => p.type === 'gpio' || p.type === 'adc' || p.type === 'pwm'
  );

  const pickMcuPin = (
    reqType: PinDef['type'],
    overridePin?: string
  ): PinDef | undefined => {
    if (overridePin) {
      const clean = overridePin.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
      const matched = mcuSignalPins.find(
        (p) =>
          p.id.toUpperCase() === clean ||
          String(p.gpioNum ?? '') === clean.replace(/^D|^GPIO/, '') ||
          p.label.toUpperCase().includes(clean)
      );
      if (matched && !usedMcuPinIds.has(matched.id)) {
        usedMcuPinIds.add(matched.id);
        return matched;
      }
    }

    const candidates = mcuSignalPins.filter((p) => !usedMcuPinIds.has(p.id));
    if (candidates.length === 0) return undefined;

    let chosen: PinDef | undefined;
    if (reqType === 'adc') {
      chosen =
        candidates.find((p) => p.isAnalogCapable) ??
        candidates.find((p) => p.type === 'adc');
    } else if (reqType === 'pwm') {
      chosen =
        candidates.find((p) => p.isPwmCapable && !p.isInputOnly) ??
        candidates.find((p) => !p.isInputOnly);
    } else {
      chosen =
        candidates.find((p) => !p.isInputOnly && p.gpioNum !== 1 && p.gpioNum !== 3) ??
        candidates[0];
    }

    if (chosen) {
      usedMcuPinIds.add(chosen.id);
    }
    return chosen;
  };

  // Connect all non-MCU, non-Jumper signal pins
  let sigIdx = 0;
  for (const comp of placed) {
    if (comp.uid === mainMcu.uid) continue;
    const def = resolveComponentDef(comp);
    if (!def || def.category === 'jumper') continue;

    let skippedConfigurable = 0;
    for (const pin of def.pins) {
      const ovRail = getOverrideRail(comp, pin);
      if (
        ovRail !== null ||
        isGndPin(comp, pin) ||
        pin.type === 'power_12v' ||
        pin.type === 'power_5v' ||
        pin.type === 'power_3v3' ||
        pin.type === 'i2c_sda' ||
        pin.type === 'i2c_scl' ||
        pin.type === 'load'
      ) {
        continue;
      }

      const override = comp.pinOverrides?.[pin.id];
      const mcuPin = pickMcuPin(pin.type, override);
      if (!mcuPin) {
        if (def.configurablePins) {
          skippedConfigurable++;
        } else {
          warnings.push(`Pin GPIO pada ${mainMcu.designator} tidak cukup untuk ${comp.designator}.${pin.label}.`);
        }
        continue;
      }

      const netName = `${comp.designator}_${pin.label.replace(/\s+/g, '')}`;
      connections.push({
        id: `sig-${sigIdx++}`,
        netName,
        netType: pin.type === 'adc' ? 'adc' : 'signal',
        fromUid: mainMcu.uid,
        fromPinId: mcuPin.id,
        fromDesignator: mainMcu.designator,
        fromPinLabel: mcuPin.label,
        toUid: comp.uid,
        toPinId: pin.id,
        toDesignator: comp.designator,
        toPinLabel: pin.label,
      });
    }
    if (skippedConfigurable > 0) {
      warnings.push(
        `${skippedConfigurable} pin pada ${comp.designator} belum terpetakan ke GPIO ${mainMcu.designator}; atur GND/+5V/NC di panel kanan jika tidak dipakai.`
      );
    }
  }

  // Route traces using hole-aware candidate paths + Grid A* fallback
  const holes = collectBoardHoles(placed, config);
  const traces: TraceSegment[] = [];
  const vias: ViaPoint[] = [];
  const placedMap = new Map(placed.map((p) => [p.uid, p]));

  const tieGndToPlane = config.groundPlane && config.connectGndToPlane;

  connections.forEach((conn, idx) => {
    if (tieGndToPlane && conn.netType === 'gnd') {
      return;
    }
    const fromComp = placedMap.get(conn.fromUid);
    const toComp = placedMap.get(conn.toUid);
    if (!fromComp || !toComp) return;

    const fromPin = resolveComponentDef(fromComp)?.pins.find((p) => p.id === conn.fromPinId);
    const toPin = resolveComponentDef(toComp)?.pins.find((p) => p.id === conn.toPinId);
    if (!fromPin || !toPin) return;

    const p1 = getPinWorldPos(fromComp, fromPin);
    const p2 = getPinWorldPos(toComp, toPin);

    const isPower =
      conn.netType === 'power_12v' ||
      conn.netType === 'power_5v' ||
      conn.netType === 'power_3v3' ||
      conn.netType === 'gnd';
    const powerWidth = config.powerTraceWidthMm ?? Math.max(config.traceWidthMm, 0.8);
    const traceWidth = isPower ? powerWidth : config.traceWidthMm;
    const cands = buildRouteCandidates(p1, p2, idx, config.widthMm, config.heightMm);

    const tryLayer = (layer: 'F.Cu' | 'B.Cu') => {
      let best = pickBestCandidate(cands, traces, holes, layer, conn.netName, traceWidth);
      if (best.score > 0) {
        const aStarPts = findAStarTracePath(
          p1,
          p2,
          traces,
          holes,
          layer,
          conn.netName,
          traceWidth,
          config
        );
        if (aStarPts) {
          const score = scoreTracePath(aStarPts, traces, holes, layer, conn.netName, traceWidth);
          if (score.score < best.score) {
            best = { pts: aStarPts, ...score };
          }
        }
      }
      return best;
    };

    if (config.copperMode === '1-layer') {
      const best = tryLayer('B.Cu');
      if (best.holeConflicts > 0) {
        warnings.push(
          `Jalur ${conn.netName} terlalu rapat dengan lubang komponen: geser posisi komponen atau perbesar ukuran papan.`
        );
      } else if (best.traceConflicts > 0) {
        warnings.push(
          `Jalur ${conn.netName} masih bersilangan di mode 1-Layer: gunakan kawat jumper atau aktifkan mode Dual Layer.`
        );
      }
      traces.push({
        id: `tr-${idx}`,
        netName: conn.netName,
        netType: conn.netType,
        layer: 'B.Cu',
        widthMm: traceWidth,
        points: best.pts,
      });
    } else {
      const primaryLayer: 'F.Cu' | 'B.Cu' = isPower ? 'B.Cu' : 'F.Cu';
      const secondaryLayer: 'F.Cu' | 'B.Cu' = primaryLayer === 'F.Cu' ? 'B.Cu' : 'F.Cu';

      const primaryAttempt = tryLayer(primaryLayer);

      if (primaryAttempt.score === 0) {
        traces.push({
          id: `tr-${idx}`,
          netName: conn.netName,
          netType: conn.netType,
          layer: primaryLayer,
          widthMm: traceWidth,
          points: primaryAttempt.pts,
        });
      } else {
        const secondaryAttempt = tryLayer(secondaryLayer);

        if (secondaryAttempt.score === 0) {
          traces.push({
            id: `tr-${idx}`,
            netName: conn.netName,
            netType: conn.netType,
            layer: secondaryLayer,
            widthMm: traceWidth,
            points: secondaryAttempt.pts,
          });
        } else if (
          primaryAttempt.holeConflicts === 0 &&
          primaryAttempt.pts.length >= 4 &&
          primaryAttempt.traceConflicts > 0
        ) {
          const midIdx = Math.floor(primaryAttempt.pts.length / 2);
          const candidateViaIndices = [midIdx, midIdx - 1, midIdx + 1].filter(
            (vi) => vi >= 1 && vi <= primaryAttempt.pts.length - 2
          );
          const validSplitIdx = candidateViaIndices.find((vi) => {
            const vp = primaryAttempt.pts[vi];
            return !holes.some(
              (h) => Math.hypot(vp.x - h.x, vp.y - h.y) < h.padMm / 2 + 0.85
            );
          });
          if (validSplitIdx !== undefined) {
            const viaPt = primaryAttempt.pts[validSplitIdx];
            traces.push({
              id: `tr-${idx}-a`,
              netName: conn.netName,
              netType: conn.netType,
              layer: primaryLayer,
              widthMm: traceWidth,
              points: primaryAttempt.pts.slice(0, validSplitIdx + 1),
            });
            traces.push({
              id: `tr-${idx}-b`,
              netName: conn.netName,
              netType: conn.netType,
              layer: secondaryLayer,
              widthMm: traceWidth,
              points: primaryAttempt.pts.slice(validSplitIdx),
            });
            vias.push({
              id: `via-${idx}`,
              xMm: viaPt.x,
              yMm: viaPt.y,
              drillMm: 0.4,
              padMm: 0.9,
              netName: conn.netName,
            });
          } else {
            const useSec = secondaryAttempt.score < primaryAttempt.score;
            traces.push({
              id: `tr-${idx}`,
              netName: conn.netName,
              netType: conn.netType,
              layer: useSec ? secondaryLayer : primaryLayer,
              widthMm: traceWidth,
              points: useSec ? secondaryAttempt.pts : primaryAttempt.pts,
            });
          }
        } else {
          const useSec = secondaryAttempt.score < primaryAttempt.score;
          traces.push({
            id: `tr-${idx}`,
            netName: conn.netName,
            netType: conn.netType,
            layer: useSec ? secondaryLayer : primaryLayer,
            widthMm: traceWidth,
            points: useSec ? secondaryAttempt.pts : primaryAttempt.pts,
          });
        }
      }
    }
  });

  // Final automatic cleanup pass if any crossing/hole conflict can be eliminated by re-order
  const postConflicts = detectTraceConflicts(traces, placed, config);
  let finalTraces = traces;
  const finalVias = vias;
  if (postConflicts.length > 0) {
    const resolved = resolveTraceConflicts(traces, vias, placed, config);
    finalTraces = resolved.traces;
  }

  return {
    placed,
    connections,
    traces: finalTraces,
    vias: finalVias,
    bom: buildBom(placed),
    warnings,
  };
}

// ================= GEOMETRY, HOLE OBSTACLES, A* PATHFINDER & CONFLICT RESOLVER =================

export interface HoleObstacle {
  x: number;
  y: number;
  drillMm: number;
  padMm: number;
  kind: 'pin' | 'mounting';
  layer: 'all' | 'F.Cu' | 'B.Cu';
  label: string;
}

export function collectBoardHoles(
  placed: PlacedComponent[],
  config?: Pick<BoardConfig, 'widthMm' | 'heightMm' | 'mountingHoles' | 'copperMode'>
): HoleObstacle[] {
  const holes: HoleObstacle[] = [];
  const smdLayer: 'F.Cu' | 'B.Cu' = config?.copperMode === '1-layer' ? 'B.Cu' : 'F.Cu';

  for (const comp of placed) {
    const def = resolveComponentDef(comp);
    if (!def) continue;
    for (const pin of def.pins) {
      const pos = getPinWorldPos(comp, pin);
      holes.push({
        x: pos.x,
        y: pos.y,
        drillMm: pin.drillMm,
        padMm: pin.padMm,
        kind: 'pin',
        layer: pin.drillMm > 0 ? 'all' : smdLayer,
        label: `${comp.designator}.${pin.label}`,
      });
    }
  }

  if (config?.mountingHoles) {
    const inset = 3.5;
    const mhCoords = [
      { x: inset, y: inset },
      { x: config.widthMm - inset, y: inset },
      { x: inset, y: config.heightMm - inset },
      { x: config.widthMm - inset, y: config.heightMm - inset },
    ];
    mhCoords.forEach((pt, idx) => {
      holes.push({
        x: pt.x,
        y: pt.y,
        drillMm: 3.2,
        padMm: 5.2,
        kind: 'mounting',
        layer: 'all',
        label: `MH${idx + 1}`,
      });
    });
  }

  return holes;
}

function ccw(a: PointMm, b: PointMm, c: PointMm): boolean {
  return (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
}

function samePoint(a: PointMm, b: PointMm, tol = 0.35): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tol;
}

function segDist(a: PointMm, b: PointMm, p: PointMm): number {
  const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2));
  return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
}

function getIntersectionPoint(a1: PointMm, a2: PointMm, b1: PointMm, b2: PointMm): PointMm | null {
  const denom = (a1.x - a2.x) * (b1.y - b2.y) - (a1.y - a2.y) * (b1.x - b2.x);
  if (Math.abs(denom) < 1e-6) {
    return { x: (a1.x + a2.x + b1.x + b2.x) / 4, y: (a1.y + a2.y + b1.y + b2.y) / 4 };
  }
  const t = ((a1.x - b1.x) * (b1.y - b2.y) - (a1.y - b1.y) * (b1.x - b2.x)) / denom;
  const u = -((a1.x - a2.x) * (a1.y - b1.y) - (a1.y - a2.y) * (a1.x - b1.x)) / denom;
  if (t >= -0.02 && t <= 1.02 && u >= -0.02 && u <= 1.02) {
    return {
      x: a1.x + t * (a2.x - a1.x),
      y: a1.y + t * (a2.y - a1.y),
    };
  }
  return { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 };
}

function segmentsConflict(a1: PointMm, a2: PointMm, b1: PointMm, b2: PointMm): boolean {
  if (
    samePoint(a1, b1) ||
    samePoint(a1, b2) ||
    samePoint(a2, b1) ||
    samePoint(a2, b2)
  ) {
    return false;
  }
  const intersects =
    ccw(a1, b1, b2) !== ccw(a2, b1, b2) && ccw(a1, a2, b1) !== ccw(a1, a2, b2);
  if (intersects) return true;

  const minD = Math.min(
    segDist(a1, a2, b1),
    segDist(a1, a2, b2),
    segDist(b1, b2, a1),
    segDist(b1, b2, a2)
  );
  return minD < 0.65;
}

function getHoleMinClearance(hole: HoleObstacle, traceWidthMm: number): number {
  if (hole.kind === 'mounting') {
    return hole.padMm / 2 + traceWidthMm / 2 + 0.35;
  }
  return Math.max(
    hole.drillMm / 2 + traceWidthMm / 2 + 0.3,
    hole.padMm / 2 + traceWidthMm / 2 + 0.04
  );
}

function isHoleExemptForTrace(
  hole: HoleObstacle,
  segIdx: number,
  totalSegs: number,
  segA: PointMm,
  segB: PointMm,
  traceStart: PointMm,
  traceEnd: PointMm
): boolean {
  if (hole.kind === 'mounting') return false;
  const padExitTol = hole.padMm / 2 + 0.45;
  if (samePoint(hole, traceStart, 0.45) && segIdx <= 2) {
    if (samePoint(segA, hole, padExitTol)) return true;
  }
  if (samePoint(hole, traceEnd, 0.45) && segIdx >= totalSegs - 3) {
    if (samePoint(segB, hole, padExitTol)) return true;
  }
  return false;
}

function isHoleOnLayer(hole: HoleObstacle, traceLayer?: 'F.Cu' | 'B.Cu'): boolean {
  if (!traceLayer || hole.layer === 'all') return true;
  return hole.layer === traceLayer;
}

function countTraceHoleConflicts(
  pts: PointMm[],
  holes: HoleObstacle[],
  traceWidthMm: number,
  traceLayer?: 'F.Cu' | 'B.Cu'
): number {
  if (pts.length < 2 || holes.length === 0) return 0;
  const traceStart = pts[0];
  const traceEnd = pts[pts.length - 1];
  const totalSegs = pts.length - 1;
  let count = 0;

  for (const hole of holes) {
    if (!isHoleOnLayer(hole, traceLayer)) continue;
    const minDist = getHoleMinClearance(hole, traceWidthMm);
    let hit = false;
    for (let i = 0; i < totalSegs; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (isHoleExemptForTrace(hole, i, totalSegs, a, b, traceStart, traceEnd)) continue;
      if (segDist(a, b, hole) < minDist) {
        hit = true;
        break;
      }
    }
    if (hit) count++;
  }

  return count;
}

function makeChamferedMidX(p1: PointMm, p2: PointMm, midXRaw: number, boardW: number): PointMm[] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.abs(dx) < 0.2 || Math.abs(dy) < 0.2) return [p1, p2];
  const clampedMidX = Math.max(5.5, Math.min(boardW - 5.5, snap(midXRaw, 0.5)));
  const chamfer = Math.min(1.5, Math.abs(clampedMidX - p1.x) * 0.35, Math.abs(dy) * 0.35);
  const signX = clampedMidX >= p1.x ? 1 : -1;
  const signY = dy >= 0 ? 1 : -1;
  const pts: PointMm[] = [p1];
  if (chamfer > 0.3) {
    pts.push({ x: clampedMidX - signX * chamfer, y: p1.y });
    pts.push({ x: clampedMidX, y: p1.y + signY * chamfer });
    pts.push({ x: clampedMidX, y: p2.y - signY * chamfer });
    pts.push({ x: clampedMidX + (p2.x >= clampedMidX ? 1 : -1) * chamfer, y: p2.y });
  } else {
    pts.push({ x: clampedMidX, y: p1.y });
    pts.push({ x: clampedMidX, y: p2.y });
  }
  pts.push(p2);
  return pts;
}

function makeChamferedMidY(p1: PointMm, p2: PointMm, midYRaw: number, boardH: number): PointMm[] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.abs(dx) < 0.2 || Math.abs(dy) < 0.2) return [p1, p2];
  const clampedMidY = Math.max(5.5, Math.min(boardH - 5.5, snap(midYRaw, 0.5)));
  const chamfer = Math.min(1.5, Math.abs(dx) * 0.35, Math.abs(clampedMidY - p1.y) * 0.35);
  const signX = dx >= 0 ? 1 : -1;
  const signY = clampedMidY >= p1.y ? 1 : -1;
  const pts: PointMm[] = [p1];
  if (chamfer > 0.3) {
    pts.push({ x: p1.x, y: clampedMidY - signY * chamfer });
    pts.push({ x: p1.x + signX * chamfer, y: clampedMidY });
    pts.push({ x: p2.x - signX * chamfer, y: clampedMidY });
    pts.push({ x: p2.x, y: clampedMidY + (p2.y >= clampedMidY ? 1 : -1) * chamfer });
  } else {
    pts.push({ x: p1.x, y: clampedMidY });
    pts.push({ x: p2.x, y: clampedMidY });
  }
  pts.push(p2);
  return pts;
}

function buildRouteCandidates(
  p1: PointMm,
  p2: PointMm,
  idx: number,
  boardW: number,
  boardH: number
): PointMm[][] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const baseLane = ((idx % 5) - 2) * 1.6;
  const cands: PointMm[][] = [];

  for (const off of [0, 2.2, -2.2, 4.5, -4.5, 7.5, -7.5]) {
    cands.push(makeChamferedMidX(p1, p2, p1.x + dx * 0.5 + baseLane + off, boardW));
  }
  for (const off of [0, 2.2, -2.2, 4.5, -4.5, 7.5, -7.5]) {
    cands.push(makeChamferedMidY(p1, p2, p1.y + dy * 0.5 + baseLane + off, boardH));
  }
  cands.push([p1, { x: p2.x, y: p1.y }, p2]);
  cands.push([p1, { x: p1.x, y: p2.y }, p2]);

  // Escape stubs to safely exit vertical/horizontal 2.54mm pin headers before routing
  const esc = 2.4;
  for (const sx of [-esc, esc]) {
    const ex1 = Math.max(2.2, Math.min(boardW - 2.2, p1.x + sx));
    cands.push([p1, { x: ex1, y: p1.y }, { x: ex1, y: p2.y }, p2]);
    for (const sy of [-esc, esc]) {
      const ey2 = Math.max(2.2, Math.min(boardH - 2.2, p2.y + sy));
      cands.push([p1, { x: ex1, y: p1.y }, { x: ex1, y: ey2 }, { x: p2.x, y: ey2 }, p2]);
    }
  }
  for (const sy of [-esc, esc]) {
    const ey1 = Math.max(2.2, Math.min(boardH - 2.2, p1.y + sy));
    cands.push([p1, { x: p1.x, y: ey1 }, { x: p2.x, y: ey1 }, p2]);
    for (const sx of [-esc, esc]) {
      const ex2 = Math.max(2.2, Math.min(boardW - 2.2, p2.x + sx));
      cands.push([p1, { x: p1.x, y: ey1 }, { x: ex2, y: ey1 }, { x: ex2, y: p2.y }, p2]);
    }
  }

  // Safe perimeter detours avoiding corner mounting holes (3.5mm inset + 3.3mm clear)
  cands.push(makeChamferedMidY(p1, p2, 6.8, boardH));
  cands.push(makeChamferedMidY(p1, p2, boardH - 6.8, boardH));
  cands.push(makeChamferedMidX(p1, p2, 6.8, boardW));
  cands.push(makeChamferedMidX(p1, p2, boardW - 6.8, boardW));

  return cands;
}

function countTraceLayerConflicts(
  pts: PointMm[],
  existingTraces: TraceSegment[],
  layer: 'F.Cu' | 'B.Cu',
  netName: string,
  ignoreTraceId?: string
): number {
  let conflicts = 0;
  const existing = existingTraces.filter(
    (t) => t.layer === layer && t.netName !== netName && t.id !== ignoreTraceId
  );
  for (let i = 0; i < pts.length - 1; i++) {
    const a1 = pts[i];
    const a2 = pts[i + 1];
    for (const ex of existing) {
      for (let j = 0; j < ex.points.length - 1; j++) {
        if (segmentsConflict(a1, a2, ex.points[j], ex.points[j + 1])) {
          conflicts++;
        }
      }
    }
  }
  return conflicts;
}

function scoreTracePath(
  pts: PointMm[],
  existingTraces: TraceSegment[],
  holes: HoleObstacle[],
  layer: 'F.Cu' | 'B.Cu',
  netName: string,
  traceWidthMm: number,
  ignoreTraceId?: string
): { traceConflicts: number; holeConflicts: number; score: number } {
  const holeConflicts = countTraceHoleConflicts(pts, holes, traceWidthMm, layer);
  const traceConflicts = countTraceLayerConflicts(pts, existingTraces, layer, netName, ignoreTraceId);
  return {
    holeConflicts,
    traceConflicts,
    score: holeConflicts * 100 + traceConflicts,
  };
}

function pickBestCandidate(
  cands: PointMm[][],
  existingTraces: TraceSegment[],
  holes: HoleObstacle[],
  layer: 'F.Cu' | 'B.Cu',
  netName: string,
  traceWidthMm: number,
  ignoreTraceId?: string
): { pts: PointMm[]; holeConflicts: number; traceConflicts: number; score: number } {
  let bestPts = cands[0];
  let best = { holeConflicts: Infinity, traceConflicts: Infinity, score: Infinity };
  for (const cand of cands) {
    const res = scoreTracePath(cand, existingTraces, holes, layer, netName, traceWidthMm, ignoreTraceId);
    if (res.score === 0) return { pts: cand, ...res };
    if (res.score < best.score) {
      best = res;
      bestPts = cand;
    }
  }
  return { pts: bestPts, ...best };
}

class MinHeap {
  private items: Array<{ idx: number; f: number }> = [];
  get length() {
    return this.items.length;
  }
  push(item: { idx: number; f: number }) {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      const tmp = this.items[p];
      this.items[p] = this.items[i];
      this.items[i] = tmp;
      i = p;
    }
  }
  pop(): { idx: number; f: number } | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < n && this.items[l].f < this.items[smallest].f) smallest = l;
        if (r < n && this.items[r].f < this.items[smallest].f) smallest = r;
        if (smallest === i) break;
        const tmp = this.items[i];
        this.items[i] = this.items[smallest];
        this.items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

function findAStarTracePath(
  p1: PointMm,
  p2: PointMm,
  existingTraces: TraceSegment[],
  holes: HoleObstacle[],
  layer: 'F.Cu' | 'B.Cu',
  netName: string,
  traceWidthMm: number,
  config: BoardConfig,
  ignoreTraceId?: string
): PointMm[] | null {
  const step = 1.0;
  const cols = Math.max(12, Math.floor(config.widthMm / step) + 1);
  const rows = Math.max(12, Math.floor(config.heightMm / step) + 1);

  const toCell = (pt: PointMm) => ({
    gx: Math.max(1, Math.min(cols - 2, Math.round(pt.x / step))),
    gy: Math.max(1, Math.min(rows - 2, Math.round(pt.y / step))),
  });

  const start = toCell(p1);
  const goal = toCell(p2);

  // Separate hole bitmap (HARD obstacle — never cross) from same-layer trace bitmap (SOFT fallback if enclosed)
  const blockedHole = new Uint8Array(cols * rows);
  const blockedTrace = new Uint8Array(cols * rows);

  const activeLayerTraces = existingTraces.filter(
    (t) => t.layer === layer && t.netName !== netName && t.id !== ignoreTraceId
  );

  const traceClearance = Math.max(0.9, traceWidthMm + 0.35);
  for (const tr of activeLayerTraces) {
    for (let i = 0; i < tr.points.length - 1; i++) {
      const a = tr.points[i];
      const b = tr.points[i + 1];
      const minGx = Math.max(0, Math.floor(Math.min(a.x, b.x) / step) - 2);
      const maxGx = Math.min(cols - 1, Math.ceil(Math.max(a.x, b.x) / step) + 2);
      const minGy = Math.max(0, Math.floor(Math.min(a.y, b.y) / step) - 2);
      const maxGy = Math.min(rows - 1, Math.ceil(Math.max(a.y, b.y) / step) + 2);
      for (let gy = minGy; gy <= maxGy; gy++) {
        for (let gx = minGx; gx <= maxGx; gx++) {
          const pt = { x: gx * step, y: gy * step };
          if (segDist(a, b, pt) < traceClearance) {
            blockedTrace[gy * cols + gx] = 1;
          }
        }
      }
    }
  }

  for (const hole of holes) {
    if (!isHoleOnLayer(hole, layer)) continue;
    if (hole.kind === 'pin' && (samePoint(hole, p1, 0.45) || samePoint(hole, p2, 0.45))) {
      continue;
    }
    const minDist = getHoleMinClearance(hole, traceWidthMm) + 0.22;
    const radCells = Math.ceil(minDist / step) + 1;
    const c = toCell(hole);
    for (let dy = -radCells; dy <= radCells; dy++) {
      for (let dx = -radCells; dx <= radCells; dx++) {
        const nx = c.gx + dx;
        const ny = c.gy + dy;
        if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) {
          const pt = { x: nx * step, y: ny * step };
          if (Math.hypot(pt.x - hole.x, pt.y - hole.y) < minDist) {
            blockedHole[ny * cols + nx] = 1;
          }
        }
      }
    }
  }

  const startIdx = start.gy * cols + start.gx;
  const goalIdx = goal.gy * cols + goal.gx;
  blockedHole[startIdx] = 0;
  blockedHole[goalIdx] = 0;

  const runSearch = (allowTracePenalty: boolean): PointMm[] | null => {
    const gScore = new Float32Array(cols * rows).fill(Infinity);
    const parent = new Int32Array(cols * rows).fill(-1);
    const dirTaken = new Int8Array(cols * rows).fill(-1);
    const closed = new Uint8Array(cols * rows);

    gScore[startIdx] = 0;
    const open = new MinHeap();
    open.push({ idx: startIdx, f: Math.abs(goal.gx - start.gx) + Math.abs(goal.gy - start.gy) });

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    let found = false;
    let iterations = 0;
    const maxIterations = cols * rows * 3;

    while (open.length > 0 && iterations++ < maxIterations) {
      const cur = open.pop();
      if (!cur) break;
      if (cur.idx === goalIdx) {
        found = true;
        break;
      }
      if (closed[cur.idx]) continue;
      closed[cur.idx] = 1;

      const cx = cur.idx % cols;
      const cy = Math.floor(cur.idx / cols);

      for (let d = 0; d < 4; d++) {
        const nx = cx + dirs[d][0];
        const ny = cy + dirs[d][1];
        if (nx <= 0 || nx >= cols - 1 || ny <= 0 || ny >= rows - 1) continue;
        const nIdx = ny * cols + nx;
        if (closed[nIdx] || blockedHole[nIdx]) continue;
        if (!allowTracePenalty && blockedTrace[nIdx]) continue;

        const traceCost = blockedTrace[nIdx] ? 35 : 0;
        const turnPenalty = dirTaken[cur.idx] !== -1 && dirTaken[cur.idx] !== d ? 0.35 : 0;
        const tentativeG = gScore[cur.idx] + 1 + turnPenalty + traceCost;
        if (tentativeG < gScore[nIdx]) {
          parent[nIdx] = cur.idx;
          dirTaken[nIdx] = d;
          gScore[nIdx] = tentativeG;
          const h = Math.abs(goal.gx - nx) + Math.abs(goal.gy - ny);
          open.push({ idx: nIdx, f: tentativeG + h });
        }
      }
    }

    if (!found) return null;

    const gridPts: PointMm[] = [];
    let traceIdx = goalIdx;
    while (traceIdx !== -1) {
      const gx = traceIdx % cols;
      const gy = Math.floor(traceIdx / cols);
      gridPts.push({ x: Number((gx * step).toFixed(2)), y: Number((gy * step).toFixed(2)) });
      if (traceIdx === startIdx) break;
      traceIdx = parent[traceIdx];
    }
    gridPts.reverse();

    const fullPts: PointMm[] = [p1];
    if (gridPts.length >= 3) {
      // Skip gridPts[0] (closest rounded cell to p1) and gridPts[1] if still inside p1 pad so there's no U-hook
      let sIdx = 1;
      if (gridPts.length >= 4 && samePoint(gridPts[1], p1, 0.9)) {
        sIdx = 2;
      }
      let eIdx = gridPts.length - 2;
      if (eIdx - sIdx >= 1 && samePoint(gridPts[eIdx], p2, 0.9)) {
        eIdx = gridPts.length - 3;
      }

      const firstG = gridPts[sIdx];
      const optA = { x: firstG.x, y: p1.y };
      const optB = { x: p1.x, y: firstG.y };
      const cA = countTraceHoleConflicts([p1, optA, firstG], holes, traceWidthMm, layer);
      const cB = countTraceHoleConflicts([p1, optB, firstG], holes, traceWidthMm, layer);
      fullPts.push(cA <= cB ? optA : optB);
      for (let i = sIdx; i <= eIdx; i++) {
        fullPts.push(gridPts[i]);
      }
      const lastG = gridPts[eIdx];
      const endOptA = { x: lastG.x, y: p2.y };
      const endOptB = { x: p2.x, y: lastG.y };
      const ecA = countTraceHoleConflicts([lastG, endOptA, p2], holes, traceWidthMm, layer);
      const ecB = countTraceHoleConflicts([lastG, endOptB, p2], holes, traceWidthMm, layer);
      fullPts.push(ecA <= ecB ? endOptA : endOptB);
    }
    fullPts.push(p2);

    const deduped: PointMm[] = [fullPts[0]];
    for (let i = 1; i < fullPts.length; i++) {
      if (!samePoint(deduped[deduped.length - 1], fullPts[i], 0.05)) {
        deduped.push(fullPts[i]);
      }
    }

    if (deduped.length <= 2) return deduped;

    const pruned: PointMm[] = [deduped[0]];
    for (let i = 1; i < deduped.length - 1; i++) {
      const prev = pruned[pruned.length - 1];
      const curr = deduped[i];
      const next = deduped[i + 1];
      const colX = Math.abs(prev.x - curr.x) < 0.05 && Math.abs(curr.x - next.x) < 0.05;
      const colY = Math.abs(prev.y - curr.y) < 0.05 && Math.abs(curr.y - next.y) < 0.05;
      if (!colX && !colY) {
        pruned.push(curr);
      }
    }
    pruned.push(deduped[deduped.length - 1]);
    return pruned;
  };

  // Phase 1: strictly avoid holes AND same-layer traces
  const clean = runSearch(false);
  if (clean && countTraceHoleConflicts(clean, holes, traceWidthMm, layer) === 0) {
    return clean;
  }

  // Phase 2: strictly avoid holes while minimizing trace crossings (allows via hopping or jumper instead of piercing a hole!)
  return runSearch(true);
}

export function detectTraceConflicts(
  traces: TraceSegment[],
  placed: PlacedComponent[] = [],
  config?: Pick<BoardConfig, 'widthMm' | 'heightMm' | 'mountingHoles' | 'copperMode'>
): TraceConflict[] {
  const conflicts: TraceConflict[] = [];
  const seenPairs = new Set<string>();

  // 1. Trace-to-trace crossings on the same copper layer
  for (let i = 0; i < traces.length; i++) {
    const ta = traces[i];
    if (ta.points.length < 2) continue;

    for (let j = i + 1; j < traces.length; j++) {
      const tb = traces[j];
      if (tb.points.length < 2) continue;
      if (ta.layer !== tb.layer || ta.netName === tb.netName) continue;

      let hitPoint: PointMm | null = null;
      for (let sa = 0; sa < ta.points.length - 1 && !hitPoint; sa++) {
        for (let sb = 0; sb < tb.points.length - 1; sb++) {
          if (segmentsConflict(ta.points[sa], ta.points[sa + 1], tb.points[sb], tb.points[sb + 1])) {
            hitPoint = getIntersectionPoint(
              ta.points[sa],
              ta.points[sa + 1],
              tb.points[sb],
              tb.points[sb + 1]
            );
            break;
          }
        }
      }

      if (hitPoint) {
        const key = `${ta.id}::${tb.id}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          conflicts.push({
            id: `conf-${conflicts.length}`,
            xMm: Number(hitPoint.x.toFixed(2)),
            yMm: Number(hitPoint.y.toFixed(2)),
            layer: ta.layer,
            traceAId: ta.id,
            traceBId: tb.id,
            netA: ta.netName,
            netB: tb.netName,
            kind: 'trace',
            label: `${ta.netName} × ${tb.netName}`,
          });
        }
      }
    }
  }

  // 2. Trace-to-hole intersections (component pins & M3 mounting holes)
  if (placed.length > 0 || config?.mountingHoles) {
    const holes = collectBoardHoles(placed, config);
    for (const tr of traces) {
      if (tr.points.length < 2) continue;
      const traceStart = tr.points[0];
      const traceEnd = tr.points[tr.points.length - 1];

      const totalSegs = tr.points.length - 1;
      for (const hole of holes) {
        if (!isHoleOnLayer(hole, tr.layer)) continue;
        const minDist = getHoleMinClearance(hole, tr.widthMm);
        let hitsHole = false;
        for (let i = 0; i < totalSegs; i++) {
          const a = tr.points[i];
          const b = tr.points[i + 1];
          if (isHoleExemptForTrace(hole, i, totalSegs, a, b, traceStart, traceEnd)) continue;
          if (segDist(a, b, hole) < minDist) {
            hitsHole = true;
            break;
          }
        }
        if (hitsHole) {
          conflicts.push({
            id: `conf-hole-${conflicts.length}`,
            xMm: Number(hole.x.toFixed(2)),
            yMm: Number(hole.y.toFixed(2)),
            layer: tr.layer,
            traceAId: tr.id,
            traceBId: tr.id,
            netA: tr.netName,
            netB: hole.label,
            kind: 'hole',
            label: `${tr.netName} melewati ${hole.label}`,
          });
        }
      }
    }
  }

  return conflicts;
}

export function resolveTraceConflicts(
  traces: TraceSegment[],
  vias: ViaPoint[],
  placed: PlacedComponent[],
  config: BoardConfig
): {
  traces: TraceSegment[];
  vias: ViaPoint[];
  placed: PlacedComponent[];
  remainingConflicts: TraceConflict[];
  fixedCount: number;
  addedJumpersCount: number;
} {
  let workingTraces = traces.map((t) => ({ ...t, points: [...t.points] }));
  const workingVias = [...vias];
  const workingPlaced = [...placed];
  const holes = collectBoardHoles(workingPlaced, config);
  let fixedCount = 0;
  let addedJumpersCount = 0;

  // Up to 3 passes to resolve both hole intersections and trace-to-trace crossings
  for (let pass = 0; pass < 3; pass++) {
    const currentConflicts = detectTraceConflicts(workingTraces, workingPlaced, config);
    if (currentConflicts.length === 0) break;

    const conflictingIds = new Set<string>();
    for (const c of currentConflicts) {
      conflictingIds.add(c.traceBId);
      if (c.kind === 'hole' || pass >= 1) {
        conflictingIds.add(c.traceAId);
      }
    }

    for (const tid of conflictingIds) {
      const tIdx = workingTraces.findIndex((t) => t.id === tid);
      if (tIdx === -1) continue;
      const tr = workingTraces[tIdx];
      if (tr.points.length < 2) continue;

      const p1 = tr.points[0];
      const p2 = tr.points[tr.points.length - 1];
      const others = workingTraces.filter((_, i) => i !== tIdx);
      const curScore = scoreTracePath(
        tr.points,
        others,
        holes,
        tr.layer,
        tr.netName,
        tr.widthMm
      );
      if (curScore.score === 0) continue;

      const cands = buildRouteCandidates(p1, p2, tIdx, config.widthMm, config.heightMm);

      // 1. Try clean orthogonal candidate or A* on current layer (avoiding both holes & traces)
      const sameLayerCand = pickBestCandidate(
        cands,
        others,
        holes,
        tr.layer,
        tr.netName,
        tr.widthMm
      );
      if (sameLayerCand.score === 0) {
        workingTraces[tIdx] = { ...tr, points: sameLayerCand.pts };
        fixedCount++;
        continue;
      }

      const aStarSame = findAStarTracePath(
        p1,
        p2,
        others,
        holes,
        tr.layer,
        tr.netName,
        tr.widthMm,
        config
      );
      if (aStarSame) {
        const aScore = scoreTracePath(aStarSame, others, holes, tr.layer, tr.netName, tr.widthMm);
        if (aScore.score === 0) {
          workingTraces[tIdx] = { ...tr, points: aStarSame };
          fixedCount++;
          continue;
        }
        if (aScore.score < curScore.score) {
          workingTraces[tIdx] = { ...tr, points: aStarSame };
          fixedCount++;
        }
      }

      // 2. If 2-layer mode, try routing on opposite layer (still strictly avoiding all holes)
      if (config.copperMode === '2-layer') {
        const oppLayer: 'F.Cu' | 'B.Cu' = tr.layer === 'F.Cu' ? 'B.Cu' : 'F.Cu';
        const oppCand = pickBestCandidate(
          cands,
          others,
          holes,
          oppLayer,
          tr.netName,
          tr.widthMm
        );
        if (oppCand.score === 0) {
          workingTraces[tIdx] = { ...tr, layer: oppLayer, points: oppCand.pts };
          fixedCount++;
          continue;
        }
        const aStarOpp = findAStarTracePath(
          p1,
          p2,
          others,
          holes,
          oppLayer,
          tr.netName,
          tr.widthMm,
          config
        );
        if (aStarOpp) {
          const oppScore = scoreTracePath(aStarOpp, others, holes, oppLayer, tr.netName, tr.widthMm);
          if (oppScore.score === 0 || oppScore.score < curScore.score) {
            workingTraces[tIdx] = { ...tr, layer: oppLayer, points: aStarOpp };
            fixedCount++;
            continue;
          }
        }
      }
    }
  }

  // 3. Single-Layer Jumper (J) Auto-Bridge: eliminate remaining B.Cu crossings by placing a J jumper component!
  const jumperTht = CATALOG_MAP['jumper-wire'];
  const jumperSmd = CATALOG_MAP['jumper-smd'];
  const jumperCandidates = [jumperTht, jumperSmd].filter((d): d is ComponentDef => Boolean(d));

  if (config.copperMode === '1-layer' && jumperCandidates.length > 0) {
    let existingJCount = workingPlaced.filter((p) => p.designator.startsWith('J')).length;

    for (let guard = 0; guard < 12; guard++) {
      const traceConfs = detectTraceConflicts(workingTraces, workingPlaced, config).filter(
        (c) => c.kind !== 'hole'
      );
      if (traceConfs.length === 0) break;

      let bridgedAny = false;
      for (const conf of traceConfs) {
        const tryBridgePair = (bridgeId: string, underId: string): boolean => {
          const bIdx = workingTraces.findIndex((t) => t.id === bridgeId);
          const uIdx = workingTraces.findIndex((t) => t.id === underId);
          if (bIdx === -1 || uIdx === -1) return false;
          const trBridge = workingTraces[bIdx];
          const trUnder = workingTraces[uIdx];
          if (trBridge.points.length < 2) return false;

          const hitPt = { x: conf.xMm, y: conf.yMm };
          let bestSegIdx = 0;
          let bestSegD = Infinity;
          for (let i = 0; i < trBridge.points.length - 1; i++) {
            const d = segDist(trBridge.points[i], trBridge.points[i + 1], hitPt);
            if (d < bestSegD) {
              bestSegD = d;
              bestSegIdx = i;
            }
          }

          const segA = trBridge.points[bestSegIdx];
          const segB = trBridge.points[bestSegIdx + 1];
          const dx = segB.x - segA.x;
          const dy = segB.y - segA.y;
          const segLen = Math.hypot(dx, dy);
          if (segLen < 0.5) return false;
          const ux = dx / segLen;
          const uy = dy / segLen;
          const hitProj = (hitPt.x - segA.x) * ux + (hitPt.y - segA.y) * uy;

          const isHoriz = Math.abs(dx) >= Math.abs(dy);
          const rot: 0 | 90 = isHoriz ? 0 : 90;

          const inBounds = (pt: PointMm) =>
            pt.x >= 3.0 && pt.x <= config.widthMm - 3.0 && pt.y >= 3.0 && pt.y <= config.heightMm - 3.0;

          for (const jumperDef of jumperCandidates) {
            const dims = getRotatedDims(jumperDef, rot);
            const pinSpan = Math.hypot(
              jumperDef.pins[1].dx - jumperDef.pins[0].dx,
              jumperDef.pins[1].dy - jumperDef.pins[0].dy
            );
            const halfSpan = pinSpan / 2;
            const maxShift = Math.max(0, halfSpan - 1.75);
            const slideOffsets = [
              0,
              hitProj < halfSpan + 0.5 ? Math.min(maxShift, halfSpan + 0.6 - hitProj) : -Math.min(maxShift, hitProj + halfSpan + 0.6 - segLen),
              maxShift * 0.65,
              -maxShift * 0.65,
              maxShift,
              -maxShift,
            ];

            for (const slide of slideOffsets) {
              const centerProj = hitProj + slide;
              const cx = Number((segA.x + ux * centerProj).toFixed(2));
              const cy = Number((segA.y + uy * centerProj).toFixed(2));

              const candComp: PlacedComponent = {
                uid: `jumper-auto-${Date.now().toString(36)}-${guard}`,
                defId: jumperDef.id,
                designator: `J${existingJCount + 1}`,
                label: jumperDef.shortName,
                xMm: Number((cx - dims.widthMm / 2).toFixed(2)),
                yMm: Number((cy - dims.heightMm / 2).toFixed(2)),
                rotation: rot,
              };

              const p1World = getPinWorldPos(candComp, jumperDef.pins[0]);
              const p2World = getPinWorldPos(candComp, jumperDef.pins[1]);
              if (!inBounds(p1World) || !inBounds(p2World)) continue;

              // Ensure jumper pins don't overlap existing holes or the under-passing trace
              const pinClear = holes.every(
                (h) =>
                  Math.hypot(p1World.x - h.x, p1World.y - h.y) >= h.padMm / 2 + 1.1 &&
                  Math.hypot(p2World.x - h.x, p2World.y - h.y) >= h.padMm / 2 + 1.1
              );
              if (!pinClear) continue;

              let hitsUnder = false;
              for (let k = 0; k < trUnder.points.length - 1; k++) {
                if (
                  segDist(trUnder.points[k], trUnder.points[k + 1], p1World) < 1.55 ||
                  segDist(trUnder.points[k], trUnder.points[k + 1], p2World) < 1.55
                ) {
                  hitsUnder = true;
                  break;
                }
              }
              if (hitsUnder) continue;

              const dP1ToA = Math.hypot(p1World.x - segA.x, p1World.y - segA.y);
              const dP2ToA = Math.hypot(p2World.x - segA.x, p2World.y - segA.y);
              const pinStart = dP1ToA <= dP2ToA ? p1World : p2World;
              const pinEnd = dP1ToA <= dP2ToA ? p2World : p1World;

              const startProj = (pinStart.x - segA.x) * ux + (pinStart.y - segA.y) * uy;
              const endProj = (pinEnd.x - segA.x) * ux + (pinEnd.y - segA.y) * uy;

              let leftPts = [...trBridge.points.slice(0, bestSegIdx + 1), pinStart];
              let rightPts = [pinEnd, ...trBridge.points.slice(bestSegIdx + 1)];
              const others = workingTraces.filter((_, idx) => idx !== bIdx);

              if (
                startProj < 0.2 ||
                countTraceLayerConflicts(leftPts, [trUnder], trBridge.layer, trBridge.netName) > 0 ||
                countTraceHoleConflicts(leftPts, holes, trBridge.widthMm, trBridge.layer) > 0
              ) {
                const routedLeft = findAStarTracePath(
                  trBridge.points[0],
                  pinStart,
                  others,
                  holes,
                  trBridge.layer,
                  trBridge.netName,
                  trBridge.widthMm,
                  config
                );
                if (!routedLeft || countTraceHoleConflicts(routedLeft, holes, trBridge.widthMm, trBridge.layer) > 0) {
                  continue;
                }
                leftPts = routedLeft;
              }

              if (
                endProj > segLen - 0.2 ||
                countTraceLayerConflicts(rightPts, [trUnder], trBridge.layer, trBridge.netName) > 0 ||
                countTraceHoleConflicts(rightPts, holes, trBridge.widthMm, trBridge.layer) > 0
              ) {
                const routedRight = findAStarTracePath(
                  pinEnd,
                  trBridge.points[trBridge.points.length - 1],
                  [...others, { ...trBridge, points: leftPts }],
                  holes,
                  trBridge.layer,
                  trBridge.netName,
                  trBridge.widthMm,
                  config
                );
                if (!routedRight || countTraceHoleConflicts(routedRight, holes, trBridge.widthMm, trBridge.layer) > 0) {
                  continue;
                }
                rightPts = routedRight;
              }

              const nextTraces = workingTraces.filter((_, idx) => idx !== bIdx);
              nextTraces.push({ ...trBridge, points: leftPts });
              nextTraces.push({
                ...trBridge,
                id: `custom-jmp-${existingJCount + 1}-${Date.now().toString(36).slice(-4)}`,
                points: rightPts,
              });

              const nextPlaced = [...workingPlaced, candComp];
              const prevAll = detectTraceConflicts(workingTraces, workingPlaced, config);
              const afterAll = detectTraceConflicts(nextTraces, nextPlaced, config);
              const afterHoleCount = afterAll.filter((c) => c.kind === 'hole').length;
              const prevHoleCount = prevAll.filter((c) => c.kind === 'hole').length;
              if (afterHoleCount > prevHoleCount || afterAll.length >= prevAll.length) {
                continue;
              }

              workingTraces = nextTraces;
              workingPlaced.push(candComp);
              for (const jpin of jumperDef.pins) {
                if (jpin.drillMm <= 0) continue;
                const jw = getPinWorldPos(candComp, jpin);
                holes.push({
                  x: jw.x,
                  y: jw.y,
                  drillMm: jpin.drillMm,
                  padMm: jpin.padMm,
                  kind: 'pin',
                  layer: 'all',
                  label: `${candComp.designator}.${jpin.label}`,
                });
              }
              existingJCount++;
              addedJumpersCount++;
              fixedCount++;
              return true;
            }
          }
          return false;
        };

        if (tryBridgePair(conf.traceAId, conf.traceBId) || tryBridgePair(conf.traceBId, conf.traceAId)) {
          bridgedAny = true;
          break;
        }
      }
      if (!bridgedAny) break;
    }
  }

  return {
    traces: workingTraces,
    vias: workingVias,
    placed: workingPlaced,
    remainingConflicts: detectTraceConflicts(workingTraces, workingPlaced, config),
    fixedCount,
    addedJumpersCount,
  };
}

function rectIntersectsCircle(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  cx: number,
  cy: number,
  r: number
): boolean {
  const closestX = Math.max(rx, Math.min(cx, rx + rw));
  const closestY = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

function segmentIntersectsRect(
  a: PointMm,
  b: PointMm,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  if (maxX < rx || minX > rx + rw || maxY < ry || minY > ry + rh) return false;
  // Sample along segment for quick reliable hit test
  const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 1.5));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + (b.x - a.x) * t;
    const py = a.y + (b.y - a.y) * t;
    if (px >= rx && px <= rx + rw && py >= ry && py <= ry + rh) return true;
  }
  return false;
}

function getPreferredZoneCoord(
  def: ComponentDef,
  boardW: number,
  boardH: number,
  margin = 5.0
): { x: number; y: number } {
  switch (def.category) {
    case 'mcu':
      return {
        x: Math.max(margin + 8, boardW * 0.25 - def.widthMm / 2),
        y: Math.max(margin, (boardH - def.heightMm) / 2),
      };
    case 'connector':
      return { x: margin, y: margin + 3 };
    case 'power':
      return { x: margin, y: Math.max(margin, boardH - def.heightMm - margin) };
    case 'actuator':
      return { x: Math.max(margin, boardW - def.widthMm - margin), y: margin };
    case 'sensor':
      return { x: Math.max(margin, boardW * 0.56), y: margin };
    case 'tactile':
      return { x: margin + 14, y: Math.max(margin, boardH - def.heightMm - margin) };
    case 'passive':
      return { x: Math.max(margin, boardW * 0.45), y: Math.max(margin, boardH - def.heightMm - 10) };
    default:
      return { x: Math.max(margin, boardW * 0.46), y: Math.max(margin, boardH * 0.45) };
  }
}

export function placeNewComponentOnBoard(
  existingPlaced: PlacedComponent[],
  defId: string,
  boardWidthMm: number,
  boardHeightMm: number,
  existingTraces: TraceSegment[] = []
): {
  component: PlacedComponent;
  boardWidthMm: number;
  boardHeightMm: number;
} | null {
  const def = CATALOG_MAP[defId];
  if (!def) return null;

  const prefix = getDesignatorPrefix(def);
  const desigRegex = new RegExp(`^${prefix}(\\d+)$`);
  let maxNum = 0;
  for (const p of existingPlaced) {
    const m = p.designator.match(desigRegex);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const designator = `${prefix}${maxNum + 1}`;
  const uid = `${def.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const occupied: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const p of existingPlaced) {
    const pDef = resolveComponentDef(p);
    if (!pDef) continue;
    const dims = getRotatedDims(pDef, p.rotation);
    occupied.push({ x: p.xMm, y: p.yMm, w: dims.widthMm, h: dims.heightMm });
  }

  const overlaps = (x: number, y: number, w: number, h: number, gap: number) => {
    for (const r of occupied) {
      if (x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y) {
        return true;
      }
    }
    return false;
  };

  const hitsCornerHole = (x: number, y: number, w: number, h: number, bW: number, bH: number) => {
    const inset = 3.5;
    const r = 3.0;
    return (
      rectIntersectsCircle(x, y, w, h, inset, inset, r) ||
      rectIntersectsCircle(x, y, w, h, bW - inset, inset, r) ||
      rectIntersectsCircle(x, y, w, h, inset, bH - inset, r) ||
      rectIntersectsCircle(x, y, w, h, bW - inset, bH - inset, r)
    );
  };

  const countTraceOverlap = (x: number, y: number, w: number, h: number) => {
    if (existingTraces.length === 0) return 0;
    let hits = 0;
    for (const tr of existingTraces) {
      for (let i = 0; i < tr.points.length - 1; i++) {
        if (segmentIntersectsRect(tr.points[i], tr.points[i + 1], x - 0.6, y - 0.6, w + 1.2, h + 1.2)) {
          hits++;
          break;
        }
      }
    }
    return hits;
  };

  const findSpotOnBoard = (bW: number, bH: number): { x: number; y: number; rot: 0 | 90 } | null => {
    const pref = getPreferredZoneCoord(def, bW, bH, 5.0);
    const gaps = [3.5, 2.0, 0.8, 0.2];
    for (const tryGap of gaps) {
      const searchMargin = tryGap <= 0.8 ? 3.5 : 5.0;
      let bestScore = Infinity;
      let bestSpot: { x: number; y: number; rot: 0 | 90 } | null = null;

      for (const rot of [0, 90] as const) {
        const candW = rot === 90 ? def.heightMm : def.widthMm;
        const candH = rot === 90 ? def.widthMm : def.heightMm;
        if (candW + searchMargin * 2 > bW + 0.1 || candH + searchMargin * 2 > bH + 0.1) continue;

        const clampedPrefX = Math.max(searchMargin, Math.min(bW - candW - searchMargin, pref.x));
        const clampedPrefY = Math.max(searchMargin, Math.min(bH - candH - searchMargin, pref.y));

        for (let sy = searchMargin; sy <= bH - candH - searchMargin + 0.01; sy += 1.27) {
          for (let sx = searchMargin; sx <= bW - candW - searchMargin + 0.01; sx += 1.27) {
            const rx = snap(sx, 1.27);
            const ry = snap(sy, 1.27);
            if (
              rx < searchMargin - 0.1 ||
              ry < searchMargin - 0.1 ||
              rx + candW > bW - searchMargin + 0.1 ||
              ry + candH > bH - searchMargin + 0.1
            ) {
              continue;
            }
            if (overlaps(rx, ry, candW, candH, tryGap)) continue;
            if (hitsCornerHole(rx, ry, candW, candH, bW, bH)) continue;

            const dist = Math.hypot(rx - clampedPrefX, ry - clampedPrefY);
            const traceHits = countTraceOverlap(rx, ry, candW, candH);
            const score = dist + traceHits * 25 + (rot === 90 ? 1.5 : 0);
            if (score < bestScore) {
              bestScore = score;
              bestSpot = { x: Number(rx.toFixed(2)), y: Number(ry.toFixed(2)), rot };
            }
          }
        }
      }
      if (bestSpot) return bestSpot;
    }
    return null;
  };

  let targetW = boardWidthMm;
  let targetH = boardHeightMm;
  let spot = findSpotOnBoard(targetW, targetH);

  // If board is full, expand incrementally (preserving existing parts at their top-left coordinates)
  let guard = 0;
  while (!spot && guard < 12 && (targetW < 240 || targetH < 240)) {
    guard++;
    const stepW = Math.min(240, Math.max(targetW + 25, Math.ceil(def.widthMm + 16)));
    const stepH = Math.min(240, Math.max(targetH + 20, Math.ceil(def.heightMm + 16)));
    if (targetW <= targetH && targetW < 240) {
      targetW = stepW;
    } else if (targetH < 240) {
      targetH = stepH;
    } else {
      targetW = stepW;
    }
    spot = findSpotOnBoard(targetW, targetH);
  }

  const finalSpot = spot ?? {
    x: Number(snap(Math.max(4, Math.min(targetW - def.widthMm - 4, 8)), 1.27).toFixed(2)),
    y: Number(snap(Math.max(4, Math.min(targetH - def.heightMm - 4, 8)), 1.27).toFixed(2)),
    rot: 0 as const,
  };

  const component: PlacedComponent = {
    uid,
    defId: def.id,
    designator,
    label: def.shortName,
    xMm: finalSpot.x,
    yMm: finalSpot.y,
    rotation: finalSpot.rot,
  };

  return {
    component,
    boardWidthMm: targetW,
    boardHeightMm: targetH,
  };
}

export function arrangeUnlockedComponents(
  existingPlaced: PlacedComponent[],
  boardWidthMm: number,
  boardHeightMm: number
): PlacedComponent[] {
  const occupied: Array<{ x: number; y: number; w: number; h: number }> = [];
  const lockedMap = new Map<string, PlacedComponent>();

  for (const comp of existingPlaced) {
    if (comp.locked) {
      lockedMap.set(comp.uid, comp);
      const def = resolveComponentDef(comp);
      if (def) {
        const dims = getRotatedDims(def, comp.rotation);
        occupied.push({ x: comp.xMm, y: comp.yMm, w: dims.widthMm, h: dims.heightMm });
      }
    }
  }

  const unlockedWithDef = existingPlaced
    .filter((c) => !c.locked)
    .map((comp) => ({ comp, def: resolveComponentDef(comp) }))
    .filter((item): item is { comp: PlacedComponent; def: ComponentDef } => Boolean(item.def));

  const categoryOrder: Record<ComponentDef['category'], number> = {
    mcu: 0,
    connector: 1,
    power: 2,
    actuator: 3,
    sensor: 4,
    tactile: 5,
    passive: 6,
    jumper: 7,
  };

  const sortedUnlocked = [...unlockedWithDef].sort((a, b) => {
    const oa = categoryOrder[a.def.category] ?? 9;
    const ob = categoryOrder[b.def.category] ?? 9;
    if (oa !== ob) return oa - ob;
    return b.def.widthMm * b.def.heightMm - a.def.widthMm * a.def.heightMm;
  });

  const overlaps = (x: number, y: number, w: number, h: number, gap: number) => {
    for (const r of occupied) {
      if (x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y) {
        return true;
      }
    }
    return false;
  };

  const margin = 5.0;
  const updatedUnlocked = new Map<string, PlacedComponent>();

  for (const { comp, def } of sortedUnlocked) {
    const pref = getPreferredZoneCoord(def, boardWidthMm, boardHeightMm, margin);
    let bestX = snap(Math.max(margin, Math.min(boardWidthMm - def.widthMm - margin, pref.x)), 1.27);
    let bestY = snap(Math.max(margin, Math.min(boardHeightMm - def.heightMm - margin, pref.y)), 1.27);
    let bestRot: 0 | 90 = 0;

    if (
      overlaps(bestX, bestY, def.widthMm, def.heightMm, 3.5) ||
      bestX < margin ||
      bestX + def.widthMm > boardWidthMm - margin ||
      bestY < margin ||
      bestY + def.heightMm > boardHeightMm - margin
    ) {
      let found = false;
      for (const rot of [0, 90] as const) {
        if (found) break;
        const candW = rot === 90 ? def.heightMm : def.widthMm;
        const candH = rot === 90 ? def.widthMm : def.heightMm;
        const gaps = rot === 0 ? [3.5, 2.0, 0.8, 0] : [2.0, 0.8, 0];
        for (const tryGap of gaps) {
          const searchMargin = tryGap === 0 ? 3.5 : margin;
          let minScore = Infinity;
          for (let sy = searchMargin; sy <= boardHeightMm - candH - searchMargin + 0.01; sy += 1.27) {
            for (let sx = searchMargin; sx <= boardWidthMm - candW - searchMargin + 0.01; sx += 1.27) {
              const rx = snap(sx, 1.27);
              const ry = snap(sy, 1.27);
              if (
                rx < searchMargin - 0.1 ||
                ry < searchMargin - 0.1 ||
                rx + candW > boardWidthMm - searchMargin + 0.1 ||
                ry + candH > boardHeightMm - searchMargin + 0.1
              ) {
                continue;
              }
              if (!overlaps(rx, ry, candW, candH, tryGap)) {
                const dist = Math.hypot(rx - pref.x, ry - pref.y);
                if (dist < minScore) {
                  minScore = dist;
                  bestX = rx;
                  bestY = ry;
                  bestRot = rot;
                  found = true;
                }
              }
            }
          }
          if (found) break;
        }
      }
    }

    const finalDims = getRotatedDims(def, bestRot);
    occupied.push({ x: bestX, y: bestY, w: finalDims.widthMm, h: finalDims.heightMm });
    updatedUnlocked.set(comp.uid, {
      ...comp,
      xMm: Number(bestX.toFixed(2)),
      yMm: Number(bestY.toFixed(2)),
      rotation: bestRot,
    });
  }

  return existingPlaced.map((comp) => {
    if (comp.locked) return lockedMap.get(comp.uid) ?? comp;
    return updatedUnlocked.get(comp.uid) ?? comp;
  });
}

export function reRouteTracesAroundObstacles(
  targetTraces: TraceSegment[],
  obstacleTraces: TraceSegment[],
  placed: PlacedComponent[],
  config: BoardConfig
): TraceSegment[] {
  if (targetTraces.length === 0) return [];
  const holes = collectBoardHoles(placed, config);
  const routedTargets: TraceSegment[] = [];

  targetTraces.forEach((tr, idx) => {
    if (tr.points.length < 2) {
      routedTargets.push(tr);
      return;
    }
    const p1 = tr.points[0];
    const p2 = tr.points[tr.points.length - 1];
    const others = [...obstacleTraces, ...routedTargets];
    const cands = buildRouteCandidates(p1, p2, idx, config.widthMm, config.heightMm);

    const tryLayer = (layer: 'F.Cu' | 'B.Cu') => {
      let best = pickBestCandidate(cands, others, holes, layer, tr.netName, tr.widthMm, tr.id);
      if (best.score > 0) {
        const aStar = findAStarTracePath(
          p1,
          p2,
          others,
          holes,
          layer,
          tr.netName,
          tr.widthMm,
          config,
          tr.id
        );
        if (aStar) {
          const score = scoreTracePath(aStar, others, holes, layer, tr.netName, tr.widthMm, tr.id);
          if (score.score < best.score) {
            best = { pts: aStar, ...score };
          }
        }
      }
      return best;
    };

    if (config.copperMode === '1-layer') {
      const best = tryLayer('B.Cu');
      routedTargets.push({ ...tr, layer: 'B.Cu', points: best.pts });
    } else {
      const primary = tryLayer(tr.layer);
      if (primary.score === 0) {
        routedTargets.push({ ...tr, points: primary.pts });
      } else {
        const oppLayer: 'F.Cu' | 'B.Cu' = tr.layer === 'F.Cu' ? 'B.Cu' : 'F.Cu';
        const secondary = tryLayer(oppLayer);
        if (secondary.score < primary.score) {
          routedTargets.push({ ...tr, layer: oppLayer, points: secondary.pts });
        } else {
          routedTargets.push({ ...tr, points: primary.pts });
        }
      }
    }
  });

  return routedTargets;
}

function roundMm2(v: number): number {
  return Number(v.toFixed(2));
}

function findPinAnchorNearPoint(
  pt: PointMm,
  components: PlacedComponent[],
  maxDistMm = 0.65
): TracePinAnchor | undefined {
  let bestDist = maxDistMm;
  let best: TracePinAnchor | undefined;
  for (const comp of components) {
    const def = resolveComponentDef(comp);
    if (!def) continue;
    for (const pin of def.pins) {
      const pos = getPinWorldPos(comp, pin);
      const d = Math.hypot(pt.x - pos.x, pt.y - pos.y);
      if (d <= bestDist) {
        bestDist = d;
        best = { uid: comp.uid, pinId: pin.id };
      }
    }
  }
  return best;
}

function resolveAnchoredPinPos(
  anchor: TracePinAnchor | undefined,
  compMap: Map<string, PlacedComponent>
): PointMm | null {
  if (!anchor) return null;
  const comp = compMap.get(anchor.uid);
  if (!comp) return null;
  const def = resolveComponentDef(comp);
  if (!def) return null;
  const pin = def.pins.find((p) => p.id === anchor.pinId);
  if (!pin) return null;
  const pos = getPinWorldPos(comp, pin);
  return { x: roundMm2(pos.x), y: roundMm2(pos.y) };
}

export function syncCustomTracesAfterComponentChange(
  traces: TraceSegment[],
  prevPlaced: PlacedComponent[],
  nextPlaced: PlacedComponent[]
): TraceSegment[] {
  if (traces.length === 0) return traces;

  const prevMap = new Map(prevPlaced.map((c) => [c.uid, c]));
  const nextMap = new Map(nextPlaced.map((c) => [c.uid, c]));
  let anyTraceChanged = false;

  const updated = traces.map((tr) => {
    if (tr.points.length < 2) return tr;

    let startAnchor = tr.startAnchor;
    let endAnchor = tr.endAnchor;

    if (!startAnchor) {
      startAnchor = findPinAnchorNearPoint(tr.points[0], prevPlaced);
    }
    if (!endAnchor) {
      endAnchor = findPinAnchorNearPoint(tr.points[tr.points.length - 1], prevPlaced);
    }

    // Clear anchors referencing deleted components or removed configurable pins
    const validStartPos = resolveAnchoredPinPos(startAnchor, nextMap);
    if (startAnchor && !validStartPos) {
      startAnchor = undefined;
    }
    const validEndPos = resolveAnchoredPinPos(endAnchor, nextMap);
    if (endAnchor && !validEndPos) {
      endAnchor = undefined;
    }

    let nextPoints = tr.points;
    let ptsChanged = false;

    // If both endpoints belong to the same rigidly translated component (same rotation & pin count),
    // shift all vertices uniformly so intermediate bends keep their exact shape.
    if (
      startAnchor &&
      endAnchor &&
      startAnchor.uid === endAnchor.uid
    ) {
      const prevComp = prevMap.get(startAnchor.uid);
      const nextComp = nextMap.get(startAnchor.uid);
      if (
        prevComp &&
        nextComp &&
        prevComp.rotation === nextComp.rotation &&
        prevComp.customPinCount === nextComp.customPinCount
      ) {
        const dx = nextComp.xMm - prevComp.xMm;
        const dy = nextComp.yMm - prevComp.yMm;
        if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
          nextPoints = tr.points.map((pt) => ({
            x: roundMm2(pt.x + dx),
            y: roundMm2(pt.y + dy),
          }));
          ptsChanged = true;
        }
      }
    }

    if (!ptsChanged) {
      const lastIdx = tr.points.length - 1;
      const startDiffers =
        validStartPos !== null &&
        (Math.abs(tr.points[0].x - validStartPos.x) > 0.005 ||
          Math.abs(tr.points[0].y - validStartPos.y) > 0.005);
      const endDiffers =
        validEndPos !== null &&
        (Math.abs(tr.points[lastIdx].x - validEndPos.x) > 0.005 ||
          Math.abs(tr.points[lastIdx].y - validEndPos.y) > 0.005);

      if (startDiffers || endDiffers) {
        nextPoints = tr.points.map((pt, idx) => {
          if (idx === 0 && startDiffers && validStartPos) return validStartPos;
          if (idx === lastIdx && endDiffers && validEndPos) return validEndPos;
          return pt;
        });
        ptsChanged = true;
      }
    }

    const startAnchorChanged =
      (startAnchor?.uid !== tr.startAnchor?.uid) ||
      (startAnchor?.pinId !== tr.startAnchor?.pinId);
    const endAnchorChanged =
      (endAnchor?.uid !== tr.endAnchor?.uid) ||
      (endAnchor?.pinId !== tr.endAnchor?.pinId);

    if (!ptsChanged && !startAnchorChanged && !endAnchorChanged) {
      return tr;
    }

    anyTraceChanged = true;
    const nextTrace: TraceSegment = {
      ...tr,
      points: nextPoints,
    };
    if (startAnchor) {
      nextTrace.startAnchor = startAnchor;
    } else {
      delete nextTrace.startAnchor;
    }
    if (endAnchor) {
      nextTrace.endAnchor = endAnchor;
    } else {
      delete nextTrace.endAnchor;
    }
    return nextTrace;
  });

  return anyTraceChanged ? updated : traces;
}


