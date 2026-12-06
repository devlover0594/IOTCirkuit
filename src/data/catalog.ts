import {
  ComponentDef,
  ConfigurablePinSpec,
  PinDef,
  PlacedComponent,
} from '../types/pcb';

const P = 2.54; // Standard 0.1" THT pitch in mm

export function clampConfigurablePinCount(
  spec: ConfigurablePinSpec,
  rawCount?: number
): number {
  const base =
    typeof rawCount === 'number' && Number.isFinite(rawCount)
      ? Math.round(rawCount)
      : spec.defaultPins;
  const clamped = Math.max(spec.minPins, Math.min(spec.maxPins, base));
  const steps = Math.round((clamped - spec.minPins) / spec.step);
  return Math.max(
    spec.minPins,
    Math.min(spec.maxPins, spec.minPins + steps * spec.step)
  );
}

function buildConfigurablePins(
  spec: ConfigurablePinSpec,
  count: number
): { widthMm: number; heightMm: number; pins: PinDef[]; footprint: string; shortName: string; name: string } {
  if (spec.kind === 'dip') {
    const perSide = Math.max(2, Math.floor(count / 2));
    const rowSpacing = spec.rowSpacingMm ?? 7.62;
    const leftX = 2.5;
    const rightX = Number((leftX + rowSpacing).toFixed(2));
    const widthMm = Number((leftX * 2 + rowSpacing).toFixed(2));
    const heightMm = Number(Math.max(10, (perSide - 1) * P + 5.6).toFixed(2));
    const startY = Number(((heightMm - (perSide - 1) * P) / 2).toFixed(2));
    const pins: PinDef[] = [];

    // Standard DIP counter-clockwise pinout: 1..N/2 down left side, N/2+1..N up right side
    for (let i = 0; i < perSide; i++) {
      const pinNum = i + 1;
      pins.push({
        id: `P${pinNum}`,
        label: String(pinNum),
        dx: leftX,
        dy: Number((startY + i * P).toFixed(2)),
        drillMm: 0.9,
        padMm: 1.75,
        padShape: pinNum === 1 ? 'rect' : 'circle',
        type: 'gpio',
      });
    }
    for (let i = 0; i < perSide; i++) {
      const pinNum = perSide + 1 + i;
      pins.push({
        id: `P${pinNum}`,
        label: String(pinNum),
        dx: rightX,
        dy: Number((startY + (perSide - 1 - i) * P).toFixed(2)),
        drillMm: 0.9,
        padMm: 1.75,
        padShape: 'circle',
        type: 'gpio',
      });
    }

    return {
      widthMm,
      heightMm,
      pins,
      footprint: `DIP-${count}-${rowSpacing}`,
      shortName: `DIP-${count}`,
      name: `Konektor / Socket DIP-${count} Pin (${rowSpacing}mm)`,
    };
  }

  if (spec.kind === 'dil') {
    const rows = Math.max(2, Math.floor(count / 2));
    const rowSpacing = spec.rowSpacingMm ?? P;
    const leftX = 3.23;
    const rightX = Number((leftX + rowSpacing).toFixed(2));
    const widthMm = Number((leftX * 2 + rowSpacing).toFixed(2));
    const heightMm = Number(Math.max(8, (rows - 1) * P + 5.6).toFixed(2));
    const startY = Number(((heightMm - (rows - 1) * P) / 2).toFixed(2));
    const pins: PinDef[] = [];

    for (let r = 0; r < rows; r++) {
      const oddNum = r * 2 + 1;
      const evenNum = r * 2 + 2;
      const y = Number((startY + r * P).toFixed(2));
      pins.push({
        id: `P${oddNum}`,
        label: String(oddNum),
        dx: leftX,
        dy: y,
        drillMm: 0.9,
        padMm: 1.7,
        padShape: oddNum === 1 ? 'rect' : 'circle',
        type: 'gpio',
      });
      pins.push({
        id: `P${evenNum}`,
        label: String(evenNum),
        dx: rightX,
        dy: y,
        drillMm: 0.9,
        padMm: 1.7,
        padShape: 'circle',
        type: 'gpio',
      });
    }

    return {
      widthMm,
      heightMm,
      pins,
      footprint: `DIL-2x${rows}-2.54`,
      shortName: `DIL 2×${rows} (${count}P)`,
      name: `Konektor Header DIL 2×${rows} (${count} Pin)`,
    };
  }

  // SIL single-row header 1×N
  const widthMm = 6.0;
  const heightMm = Number(Math.max(6, (count - 1) * P + 4.8).toFixed(2));
  const startY = Number(((heightMm - (count - 1) * P) / 2).toFixed(2));
  const pins: PinDef[] = [];
  for (let i = 0; i < count; i++) {
    const pinNum = i + 1;
    pins.push({
      id: `P${pinNum}`,
      label: String(pinNum),
      dx: 3.0,
      dy: Number((startY + i * P).toFixed(2)),
      drillMm: 0.9,
      padMm: 1.7,
      padShape: pinNum === 1 ? 'rect' : 'circle',
      type: 'gpio',
    });
  }

  return {
    widthMm,
    heightMm,
    pins,
    footprint: `SIL-1x${count}-2.54`,
    shortName: `SIL 1×${count}`,
    name: `Konektor Header SIL 1×${count} (${count} Pin)`,
  };
}

export const COMPONENT_CATALOG: ComponentDef[] = [
  // ================= MIKROKONTROLER (MCU) =================
  {
    id: 'esp32-devkit',
    name: 'ESP32 DevKit V1 (30-Pin)',
    shortName: 'ESP32 DevKit',
    category: 'mcu',
    description: 'WiFi + BLE Dual-Core MCU, 3.3V logic, header 2×15 pin pitch 2.54mm',
    footprint: 'ESP32-DEVKIT-30P',
    widthMm: 28,
    heightMm: 52,
    voltage: '3.3V-5V',
    pins: [
      // Left column (dx = 2.54)
      { id: '3V3', label: '3V3', dx: 2.54, dy: 6 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND1', label: 'GND', dx: 2.54, dy: 6 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'D15', label: 'GPIO15', dx: 2.54, dy: 6 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 15, isPwmCapable: true },
      { id: 'D2', label: 'GPIO2', dx: 2.54, dy: 6 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 2, isPwmCapable: true },
      { id: 'D4', label: 'GPIO4', dx: 2.54, dy: 6 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 4, isPwmCapable: true },
      { id: 'RX2', label: 'GPIO16', dx: 2.54, dy: 6 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 16, isPwmCapable: true },
      { id: 'TX2', label: 'GPIO17', dx: 2.54, dy: 6 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 17, isPwmCapable: true },
      { id: 'D5', label: 'GPIO5', dx: 2.54, dy: 6 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 5, isPwmCapable: true },
      { id: 'D18', label: 'GPIO18', dx: 2.54, dy: 6 + 8 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 18, isPwmCapable: true },
      { id: 'D19', label: 'GPIO19', dx: 2.54, dy: 6 + 9 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 19, isPwmCapable: true },
      { id: 'D21', label: 'SDA (21)', dx: 2.54, dy: 6 + 10 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda', gpioNum: 21 },
      { id: 'RX0', label: 'GPIO3', dx: 2.54, dy: 6 + 11 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 3 },
      { id: 'TX0', label: 'GPIO1', dx: 2.54, dy: 6 + 12 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 1 },
      { id: 'D22', label: 'SCL (22)', dx: 2.54, dy: 6 + 13 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl', gpioNum: 22 },
      { id: 'D23', label: 'GPIO23', dx: 2.54, dy: 6 + 14 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 23, isPwmCapable: true },

      // Right column (dx = 25.46, 22.92mm spacing or 25.4mm)
      { id: 'VIN', label: 'VIN 5V', dx: 25.46, dy: 6 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND2', label: 'GND', dx: 25.46, dy: 6 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'D13', label: 'GPIO13', dx: 25.46, dy: 6 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 13, isPwmCapable: true },
      { id: 'D12', label: 'GPIO12', dx: 25.46, dy: 6 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 12, isPwmCapable: true },
      { id: 'D14', label: 'GPIO14', dx: 25.46, dy: 6 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 14, isPwmCapable: true },
      { id: 'D27', label: 'GPIO27', dx: 25.46, dy: 6 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 27, isPwmCapable: true },
      { id: 'D26', label: 'GPIO26', dx: 25.46, dy: 6 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 26, isPwmCapable: true },
      { id: 'D25', label: 'GPIO25', dx: 25.46, dy: 6 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 25, isPwmCapable: true },
      { id: 'D33', label: 'GPIO33', dx: 25.46, dy: 6 + 8 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 33, isAnalogCapable: true, isPwmCapable: true },
      { id: 'D32', label: 'GPIO32', dx: 25.46, dy: 6 + 9 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 32, isAnalogCapable: true, isPwmCapable: true },
      { id: 'D35', label: 'GPIO35', dx: 25.46, dy: 6 + 10 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 35, isInputOnly: true, isAnalogCapable: true },
      { id: 'D34', label: 'GPIO34', dx: 25.46, dy: 6 + 11 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 34, isInputOnly: true, isAnalogCapable: true },
      { id: 'VN', label: 'GPIO39', dx: 25.46, dy: 6 + 12 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 39, isInputOnly: true, isAnalogCapable: true },
      { id: 'VP', label: 'GPIO36', dx: 25.46, dy: 6 + 13 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 36, isInputOnly: true, isAnalogCapable: true },
      { id: 'EN', label: 'EN', dx: 25.46, dy: 6 + 14 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
    ],
    supportParts: [
      {
        designatorPrefix: 'H',
        name: 'Female Pin Header 1×15 (2 pcs)',
        spec: 'Pitch 2.54mm',
        footprint: 'HDR-1x15-2.54',
        note: 'Socket agar ESP32 mudah dilepas-pasang',
      },
      {
        designatorPrefix: 'C',
        name: 'Kapasitor Keramik Decoupling',
        spec: '100nF 50V',
        footprint: 'RAD-5mm',
        note: 'Pasang dekat pin VIN/3V3 dan GND',
      },
    ],
  },
  {
    id: 'esp8266-nodemcu',
    name: 'NodeMCU ESP8266 v3',
    shortName: 'NodeMCU v3',
    category: 'mcu',
    description: 'WiFi MCU hemat biaya, 3.3V logic, header 2×15 pin',
    footprint: 'NODEMCU-V3-30P',
    widthMm: 31,
    heightMm: 54,
    voltage: '3.3V-5V',
    pins: [
      { id: '3V3', label: '3V3', dx: 2.54, dy: 7 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND1', label: 'GND', dx: 2.54, dy: 7 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'D0', label: 'D0 (16)', dx: 2.54, dy: 7 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 16 },
      { id: 'D1', label: 'SCL D1(5)', dx: 2.54, dy: 7 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl', gpioNum: 5 },
      { id: 'D2', label: 'SDA D2(4)', dx: 2.54, dy: 7 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda', gpioNum: 4 },
      { id: 'D3', label: 'D3 (0)', dx: 2.54, dy: 7 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 0 },
      { id: 'D4', label: 'D4 (2)', dx: 2.54, dy: 7 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 2 },
      { id: 'D5', label: 'D5 (14)', dx: 2.54, dy: 7 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 14, isPwmCapable: true },
      { id: 'D6', label: 'D6 (12)', dx: 2.54, dy: 7 + 8 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 12, isPwmCapable: true },
      { id: 'D7', label: 'D7 (13)', dx: 2.54, dy: 7 + 9 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 13, isPwmCapable: true },
      { id: 'D8', label: 'D8 (15)', dx: 2.54, dy: 7 + 10 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 15, isPwmCapable: true },
      { id: 'VIN', label: 'VIN 5V', dx: 28.46, dy: 7 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND2', label: 'GND', dx: 28.46, dy: 7 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'A0', label: 'A0 (ADC)', dx: 28.46, dy: 7 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 0, isAnalogCapable: true, isInputOnly: true },
    ],
  },
  {
    id: 'arduino-nano',
    name: 'Arduino Nano v3 (ATmega328P)',
    shortName: 'Arduino Nano',
    category: 'mcu',
    description: 'Board AVR klasik 5V logic, compact DIP-30, ideal untuk kontrol relay & sensor 5V',
    footprint: 'ARDUINO-NANO-DIP30',
    widthMm: 18,
    heightMm: 45,
    voltage: '5V',
    pins: [
      { id: 'D12', label: 'D12', dx: 1.5, dy: 5 + 0 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 12 },
      { id: 'D11', label: 'D11', dx: 1.5, dy: 5 + 1 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 11, isPwmCapable: true },
      { id: 'D10', label: 'D10', dx: 1.5, dy: 5 + 2 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 10, isPwmCapable: true },
      { id: 'D9', label: 'D9', dx: 1.5, dy: 5 + 3 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 9, isPwmCapable: true },
      { id: 'D8', label: 'D8', dx: 1.5, dy: 5 + 4 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 8 },
      { id: 'D7', label: 'D7', dx: 1.5, dy: 5 + 5 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 7 },
      { id: 'D6', label: 'D6', dx: 1.5, dy: 5 + 6 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 6, isPwmCapable: true },
      { id: 'D5', label: 'D5', dx: 1.5, dy: 5 + 7 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 5, isPwmCapable: true },
      { id: 'D4', label: 'D4', dx: 1.5, dy: 5 + 8 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 4 },
      { id: 'D3', label: 'D3', dx: 1.5, dy: 5 + 9 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 3, isPwmCapable: true },
      { id: 'D2', label: 'D2', dx: 1.5, dy: 5 + 10 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 2 },
      { id: 'GND1', label: 'GND', dx: 1.5, dy: 5 + 11 * P, drillMm: 0.9, padMm: 1.65, type: 'gnd' },
      { id: 'D13', label: 'D13', dx: 16.5, dy: 5 + 0 * P, drillMm: 0.9, padMm: 1.65, type: 'gpio', gpioNum: 13 },
      { id: '3V3', label: '3V3', dx: 16.5, dy: 5 + 1 * P, drillMm: 0.9, padMm: 1.65, type: 'power_3v3' },
      { id: 'A0', label: 'A0', dx: 16.5, dy: 5 + 3 * P, drillMm: 0.9, padMm: 1.65, type: 'adc', gpioNum: 14, isAnalogCapable: true },
      { id: 'A1', label: 'A1', dx: 16.5, dy: 5 + 4 * P, drillMm: 0.9, padMm: 1.65, type: 'adc', gpioNum: 15, isAnalogCapable: true },
      { id: 'A2', label: 'A2', dx: 16.5, dy: 5 + 5 * P, drillMm: 0.9, padMm: 1.65, type: 'adc', gpioNum: 16, isAnalogCapable: true },
      { id: 'A3', label: 'A3', dx: 16.5, dy: 5 + 6 * P, drillMm: 0.9, padMm: 1.65, type: 'adc', gpioNum: 17, isAnalogCapable: true },
      { id: 'A4', label: 'SDA (A4)', dx: 16.5, dy: 5 + 7 * P, drillMm: 0.9, padMm: 1.65, type: 'i2c_sda', gpioNum: 18 },
      { id: 'A5', label: 'SCL (A5)', dx: 16.5, dy: 5 + 8 * P, drillMm: 0.9, padMm: 1.65, type: 'i2c_scl', gpioNum: 19 },
      { id: '5V', label: '5V', dx: 16.5, dy: 5 + 10 * P, drillMm: 0.9, padMm: 1.65, type: 'power_5v' },
      { id: 'GND2', label: 'GND', dx: 16.5, dy: 5 + 12 * P, drillMm: 0.9, padMm: 1.65, type: 'gnd' },
    ],
  },
  {
    id: 'esp32-c3-supermini',
    name: 'ESP32-C3 SuperMini (WiFi + BLE)',
    shortName: 'ESP32-C3 Mini',
    category: 'mcu',
    mountType: 'THT',
    description: 'Board RISC-V ultra-compact 16-pin pitch 2.54mm (USB-C, WiFi, BLE, ADC 12-bit)',
    footprint: 'ESP32-C3-SUPERMINI-16P',
    widthMm: 20,
    heightMm: 24,
    voltage: '3.3V-5V',
    pins: [
      // Left row (dx = 2.38, top-to-bottom 8 pins)
      { id: 'D5', label: 'GPIO5 (A5)', dx: 2.38, dy: 3.11 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 5, isAnalogCapable: true, isPwmCapable: true },
      { id: 'D6', label: 'GPIO6', dx: 2.38, dy: 3.11 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 6, isPwmCapable: true },
      { id: 'D7', label: 'GPIO7', dx: 2.38, dy: 3.11 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 7, isPwmCapable: true },
      { id: 'D8', label: 'SDA (8)', dx: 2.38, dy: 3.11 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda', gpioNum: 8 },
      { id: 'D9', label: 'SCL (9)', dx: 2.38, dy: 3.11 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl', gpioNum: 9 },
      { id: 'D10', label: 'GPIO10', dx: 2.38, dy: 3.11 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 10, isPwmCapable: true },
      { id: 'RX', label: 'RX (20)', dx: 2.38, dy: 3.11 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 20 },
      { id: 'TX', label: 'TX (21)', dx: 2.38, dy: 3.11 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 21 },
      // Right row (dx = 17.62, spacing 15.24mm)
      { id: '5V', label: '5V', dx: 17.62, dy: 3.11 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 17.62, dy: 3.11 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: '3V3', label: '3V3', dx: 17.62, dy: 3.11 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'D4', label: 'GPIO4 (A4)', dx: 17.62, dy: 3.11 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 4, isAnalogCapable: true, isPwmCapable: true },
      { id: 'D3', label: 'GPIO3 (A3)', dx: 17.62, dy: 3.11 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 3, isAnalogCapable: true, isPwmCapable: true },
      { id: 'D2', label: 'GPIO2 (A2)', dx: 17.62, dy: 3.11 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 2, isAnalogCapable: true, isPwmCapable: true },
      { id: 'D1', label: 'GPIO1 (A1)', dx: 17.62, dy: 3.11 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 1, isAnalogCapable: true, isPwmCapable: true },
      { id: 'D0', label: 'GPIO0 (A0)', dx: 17.62, dy: 3.11 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 0, isAnalogCapable: true, isPwmCapable: true },
    ],
    supportParts: [
      {
        designatorPrefix: 'H',
        name: 'Female Header 1×8 (2 pcs)',
        spec: 'Pitch 2.54mm',
        footprint: 'HDR-1x8-2.54',
        note: 'Socket agar ESP32-C3 SuperMini mudah dilepas-pasang',
      },
    ],
  },
  {
    id: 'wemos-d1-mini',
    name: 'Wemos D1 Mini (ESP8266)',
    shortName: 'Wemos D1 Mini',
    category: 'mcu',
    mountType: 'THT',
    description: 'Board WiFi mini 16-pin populer (ESP8266EX, 3.3V logic, microUSB)',
    footprint: 'WEMOS-D1-MINI-16P',
    widthMm: 26,
    heightMm: 35,
    voltage: '3.3V-5V',
    pins: [
      { id: 'RST', label: 'RST', dx: 2.84, dy: 8.61 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'A0', label: 'A0 (ADC)', dx: 2.84, dy: 8.61 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 0, isAnalogCapable: true, isInputOnly: true },
      { id: 'D0', label: 'D0 (16)', dx: 2.84, dy: 8.61 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 16 },
      { id: 'D5', label: 'D5 (14)', dx: 2.84, dy: 8.61 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 14, isPwmCapable: true },
      { id: 'D6', label: 'D6 (12)', dx: 2.84, dy: 8.61 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 12, isPwmCapable: true },
      { id: 'D7', label: 'D7 (13)', dx: 2.84, dy: 8.61 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 13, isPwmCapable: true },
      { id: 'D8', label: 'D8 (15)', dx: 2.84, dy: 8.61 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 15, isPwmCapable: true },
      { id: '3V3', label: '3V3', dx: 2.84, dy: 8.61 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'TX', label: 'TX (1)', dx: 23.16, dy: 8.61 + 0 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 1 },
      { id: 'RX', label: 'RX (3)', dx: 23.16, dy: 8.61 + 1 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 3 },
      { id: 'D1', label: 'SCL D1(5)', dx: 23.16, dy: 8.61 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl', gpioNum: 5 },
      { id: 'D2', label: 'SDA D2(4)', dx: 23.16, dy: 8.61 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda', gpioNum: 4 },
      { id: 'D3', label: 'D3 (0)', dx: 23.16, dy: 8.61 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 0 },
      { id: 'D4', label: 'D4 (2)', dx: 23.16, dy: 8.61 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 2, isPwmCapable: true },
      { id: 'GND', label: 'GND', dx: 23.16, dy: 8.61 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: '5V', label: '5V', dx: 23.16, dy: 8.61 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
    ],
  },
  {
    id: 'arduino-uno',
    name: 'Arduino Uno R3 (Shield Footprint)',
    shortName: 'Arduino Uno',
    category: 'mcu',
    mountType: 'THT',
    description: 'Board standar Arduino Uno R3 ATmega328P (5V logic, Digital D0–D13 + Analog A0–A5)',
    footprint: 'ARDUINO-UNO-R3',
    widthMm: 69,
    heightMm: 54,
    voltage: '5V',
    pins: [
      // Top Digital & I2C header (dy = 2.54)
      { id: 'SCL', label: 'SCL (A5)', dx: 16.0, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl', gpioNum: 19 },
      { id: 'SDA', label: 'SDA (A4)', dx: 18.54, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda', gpioNum: 18 },
      { id: 'GND1', label: 'GND', dx: 21.08, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'D13', label: 'D13', dx: 26.16, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 13 },
      { id: 'D12', label: 'D12', dx: 28.70, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 12 },
      { id: 'D11', label: 'D11', dx: 31.24, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 11, isPwmCapable: true },
      { id: 'D10', label: 'D10', dx: 33.78, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 10, isPwmCapable: true },
      { id: 'D9', label: 'D9', dx: 36.32, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 9, isPwmCapable: true },
      { id: 'D8', label: 'D8', dx: 38.86, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 8 },
      { id: 'D7', label: 'D7', dx: 43.94, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 7 },
      { id: 'D6', label: 'D6', dx: 46.48, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 6, isPwmCapable: true },
      { id: 'D5', label: 'D5', dx: 49.02, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 5, isPwmCapable: true },
      { id: 'D4', label: 'D4', dx: 51.56, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 4 },
      { id: 'D3', label: 'D3', dx: 54.10, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 3, isPwmCapable: true },
      { id: 'D2', label: 'D2', dx: 56.64, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio', gpioNum: 2 },
      // Bottom Power & Analog header (dy = 51.46)
      { id: '3V3', label: '3V3', dx: 28.70, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: '5V', label: '5V', dx: 31.24, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND2', label: 'GND', dx: 33.78, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'GND3', label: 'GND', dx: 36.32, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'VIN', label: 'VIN', dx: 38.86, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'A0', label: 'A0', dx: 43.94, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 14, isAnalogCapable: true },
      { id: 'A1', label: 'A1', dx: 46.48, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 15, isAnalogCapable: true },
      { id: 'A2', label: 'A2', dx: 49.02, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 16, isAnalogCapable: true },
      { id: 'A3', label: 'A3', dx: 51.56, dy: 51.46, drillMm: 0.9, padMm: 1.7, type: 'adc', gpioNum: 17, isAnalogCapable: true },
    ],
    supportParts: [
      {
        designatorPrefix: 'H',
        name: 'Arduino Shield Stackable Pin Header Set',
        spec: '1×8, 1×10, 1×6 (Pitch 2.54mm)',
        footprint: 'HDR-SHIELD-UNO',
        note: 'Pin header male/female untuk menancapkan modul ke Arduino Uno R3',
      },
    ],
  },

  // ================= POWER BUCK, BOOST & CHARGER =================
  {
    id: 'boost-xl6009',
    name: 'Modul Step-Up Boost XL6009E1 (4A DC-DC)',
    shortName: 'XL6009 Boost',
    category: 'power',
    mountType: 'THT',
    symbolType: 'power_module',
    description: 'Konverter DC-DC Step-Up 3.2–32V ke 5–35V (4A), ukuran modul PCB standar 43.2×21mm dengan 4 pad sudut (IN+, IN-, OUT+, OUT-)',
    footprint: 'MOD-XL6009-43.2x21',
    widthMm: 43.2,
    heightMm: 21.0,
    voltage: '5V-12V',
    pins: [
      { id: 'OUTN', label: 'OUT-', dx: 2.5, dy: 2.5, drillMm: 1.2, padMm: 2.4, padShape: 'rect', padW: 2.6, padH: 2.6, type: 'gnd' },
      { id: 'OUTP', label: 'OUT+', dx: 2.5, dy: 18.5, drillMm: 1.2, padMm: 2.4, padShape: 'rect', padW: 2.6, padH: 2.6, type: 'load' },
      { id: 'INP', label: 'IN+', dx: 40.7, dy: 2.5, drillMm: 1.2, padMm: 2.4, padShape: 'rect', padW: 2.6, padH: 2.6, type: 'power_5v' },
      { id: 'INN', label: 'IN-', dx: 40.7, dy: 18.5, drillMm: 1.2, padMm: 2.4, padShape: 'rect', padW: 2.6, padH: 2.6, type: 'gnd' },
    ],
  },
  {
    id: 'buck-mp1584',
    name: 'Modul Step-Down Buck Mini360 MP1584EN (3A)',
    shortName: 'Mini360 MP1584',
    category: 'power',
    mountType: 'THT',
    symbolType: 'power_module',
    description: 'Konverter DC-DC Step-Down 5–28V ke 1–20V / 3A ukuran 22.2×17mm (pitch pin 17.78×12.7mm)',
    footprint: 'MOD-MP1584-22.2x17',
    widthMm: 22.2,
    heightMm: 17.0,
    voltage: '5V-12V',
    pins: [
      { id: 'INP', label: 'IN+', dx: 2.21, dy: 2.15, drillMm: 1.0, padMm: 2.0, type: 'power_12v' },
      { id: 'INN', label: 'IN-', dx: 2.21, dy: 14.85, drillMm: 1.0, padMm: 2.0, type: 'gnd' },
      { id: 'OUTP', label: '+5V', dx: 19.99, dy: 2.15, drillMm: 1.0, padMm: 2.0, type: 'power_5v' },
      { id: 'OUTN', label: 'OUT-', dx: 19.99, dy: 14.85, drillMm: 1.0, padMm: 2.0, type: 'gnd' },
    ],
  },
  {
    id: 'charger-tp4056',
    name: 'Modul Charger Li-Ion TP4056 + Proteksi (03962A)',
    shortName: 'TP4056 Charger',
    category: 'power',
    mountType: 'THT',
    symbolType: 'charger_module',
    description: 'Charger baterai 18650/LiPo 5V 1A (USB Type-C/Micro) + proteksi DW01A, ukuran 26×17.2mm (IN+, IN-, OUT+, B+, B-, OUT-)',
    footprint: 'MOD-TP4056-26x17.2',
    widthMm: 26.0,
    heightMm: 17.2,
    voltage: '5V',
    pins: [
      { id: 'INP', label: 'IN+', dx: 2.1, dy: 2.2, drillMm: 1.0, padMm: 2.0, type: 'power_5v' },
      { id: 'INN', label: 'IN-', dx: 2.1, dy: 15.0, drillMm: 1.0, padMm: 2.0, type: 'gnd' },
      { id: 'OUTP', label: 'OUT+', dx: 23.9, dy: 2.2, drillMm: 1.0, padMm: 2.0, type: 'load' },
      { id: 'BP', label: 'B+', dx: 23.9, dy: 6.2, drillMm: 1.0, padMm: 2.0, type: 'load' },
      { id: 'BN', label: 'B-', dx: 23.9, dy: 11.0, drillMm: 1.0, padMm: 2.0, type: 'gnd' },
      { id: 'OUTN', label: 'OUT-', dx: 23.9, dy: 15.0, drillMm: 1.0, padMm: 2.0, type: 'gnd' },
    ],
  },
  {
    id: 'buck-lm2596',
    name: 'Modul Step-Down Buck LM2596S (3A DC-DC)',
    shortName: 'LM2596 Buck',
    category: 'power',
    mountType: 'THT',
    symbolType: 'power_module',
    description: 'Konverter DC-DC Step-Down 4.5–40V ke 1.25–35V / 3A (HW-411) ukuran 43.2×21mm (IN+, IN-, OUT+, OUT-)',
    footprint: 'MOD-LM2596-43.2x21',
    widthMm: 43.2,
    heightMm: 21.0,
    voltage: '5V-12V',
    pins: [
      { id: 'INP', label: 'IN+', dx: 2.5, dy: 4.15, drillMm: 1.2, padMm: 2.4, type: 'power_12v' },
      { id: 'INN', label: 'IN-', dx: 2.5, dy: 16.85, drillMm: 1.2, padMm: 2.4, type: 'gnd' },
      { id: 'OUTP', label: '+5V', dx: 40.7, dy: 4.15, drillMm: 1.2, padMm: 2.4, type: 'power_5v' },
      { id: 'OUTN', label: 'OUT-', dx: 40.7, dy: 16.85, drillMm: 1.2, padMm: 2.4, type: 'gnd' },
    ],
  },
  {
    id: 'boost-mt3608',
    name: 'Modul Step-Up Boost MT3608 (2A Mini)',
    shortName: 'MT3608 Boost',
    category: 'power',
    mountType: 'THT',
    symbolType: 'power_module',
    description: 'Konverter DC-DC Step-Up 2–24V ke 5–28V / 2A ukuran 36×17mm, cocok naikkan baterai 3.7V ke rel 5V',
    footprint: 'MOD-MT3608-36x17',
    widthMm: 36.0,
    heightMm: 17.0,
    voltage: '5V',
    pins: [
      { id: 'INP', label: 'IN+', dx: 2.2, dy: 2.5, drillMm: 1.0, padMm: 2.0, type: 'power_3v3' },
      { id: 'INN', label: 'IN-', dx: 2.2, dy: 14.5, drillMm: 1.0, padMm: 2.0, type: 'gnd' },
      { id: 'OUTP', label: '+5V', dx: 33.8, dy: 2.5, drillMm: 1.0, padMm: 2.0, type: 'power_5v' },
      { id: 'OUTN', label: 'OUT-', dx: 33.8, dy: 14.5, drillMm: 1.0, padMm: 2.0, type: 'gnd' },
    ],
  },
  {
    id: 'buck-mini360',
    name: 'Modul Step-Down Ultra-Mini MP2307 (Mini-360)',
    shortName: 'Mini-360 MP2307',
    category: 'power',
    mountType: 'THT',
    symbolType: 'power_module',
    description: 'Konverter Step-Down ultra-kompak 4.75–23V ke 1–17V / 1.8A ukuran 17×11mm untuk PCB sangat sempit',
    footprint: 'MOD-MINI360-17x11',
    widthMm: 17.0,
    heightMm: 11.0,
    voltage: '5V-12V',
    pins: [
      { id: 'INP', label: 'IN+', dx: 1.8, dy: 1.9, drillMm: 0.9, padMm: 1.8, type: 'power_12v' },
      { id: 'INN', label: 'IN-', dx: 1.8, dy: 9.1, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
      { id: 'OUTP', label: '+5V', dx: 15.2, dy: 1.9, drillMm: 0.9, padMm: 1.8, type: 'power_5v' },
      { id: 'OUTN', label: 'OUT-', dx: 15.2, dy: 9.1, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
    ],
  },
  {
    id: 'fuse-ptc-resettable',
    name: 'Sekering Resettable Fuse PTC / Polyfuse (THT)',
    shortName: 'PTC Polyfuse',
    category: 'power',
    mountType: 'THT',
    symbolType: 'fuse',
    description: 'Sekering otomatis resettable 500mA–2A pitch 5.08mm untuk proteksi hubung singkat rel suplai utama',
    footprint: 'FUSE-PTC-P5.08',
    widthMm: 10.0,
    heightMm: 6.0,
    voltage: '5V-12V',
    pins: [
      { id: 'IN', label: 'F_IN', dx: 2.46, dy: 3.0, drillMm: 0.9, padMm: 1.8, type: 'load' },
      { id: 'OUT', label: '+5V', dx: 7.54, dy: 3.0, drillMm: 0.9, padMm: 1.8, type: 'power_5v' },
    ],
  },

  // ================= AKTUATOR & RELAY =================
  {
    id: 'relay-1ch',
    name: 'Modul Relay 1-Channel (5V)',
    shortName: 'Relay 1-CH',
    category: 'actuator',
    description: 'Relay SPDT 10A/250VAC dengan optocoupler, aktif LOW/HIGH + terminal beban',
    footprint: 'RELAY-MOD-1CH',
    widthMm: 24,
    heightMm: 34,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: 'VCC', dx: 4, dy: 4, drillMm: 0.9, padMm: 1.8, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 4 + P, dy: 4, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
      { id: 'IN', label: 'IN', dx: 4 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.8, type: 'gpio' },
    ],
    supportParts: [
      {
        designatorPrefix: 'D',
        name: 'Dioda Flyback Proteksi',
        spec: '1N4007 / 1N4148',
        footprint: 'DO-41',
        note: 'Opsional jika memakai relay bare SRD-05VDC langsung',
      },
    ],
  },
  {
    id: 'relay-2ch',
    name: 'Modul Relay 2-Channel (5V)',
    shortName: 'Relay 2-CH',
    category: 'actuator',
    description: 'Dual relay 10A/250VAC terisolasi optocoupler untuk kontrol 2 beban AC/DC',
    footprint: 'RELAY-MOD-2CH',
    widthMm: 38,
    heightMm: 34,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: 'VCC', dx: 6, dy: 4, drillMm: 0.9, padMm: 1.8, type: 'power_5v' },
      { id: 'IN1', label: 'IN1', dx: 6 + P, dy: 4, drillMm: 0.9, padMm: 1.8, type: 'gpio' },
      { id: 'IN2', label: 'IN2', dx: 6 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.8, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 6 + 3 * P, dy: 4, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
    ],
  },
  {
    id: 'buzzer-5v',
    name: 'Buzzer Aktif / Pasif 5V (12mm)',
    shortName: 'Buzzer 5V',
    category: 'actuator',
    description: 'Buzzer piezo diameter 12mm, pitch 7.62mm untuk alarm & notifikasi suara',
    footprint: 'BUZZER-12MM',
    widthMm: 14,
    heightMm: 14,
    voltage: '5V',
    pins: [
      { id: 'SIG', label: '+', dx: 3.19, dy: 7, drillMm: 0.9, padMm: 1.9, type: 'pwm' },
      { id: 'GND', label: '-', dx: 10.81, dy: 7, drillMm: 0.9, padMm: 1.9, type: 'gnd' },
    ],
  },
  {
    id: 'mosfet-irlz44n',
    name: 'Driver MOSFET IRLZ44N (TO-220 THT)',
    shortName: 'MOSFET THT',
    category: 'actuator',
    mountType: 'THT',
    symbolType: 'mosfet',
    description: 'Logic-level N-MOSFET THT untuk pompa DC, LED strip, atau kipas PWM 12V',
    footprint: 'TO-220-3P',
    widthMm: 14,
    heightMm: 16,
    voltage: '3.3V-5V',
    pins: [
      { id: 'GATE', label: 'G (PWM)', dx: 4.46, dy: 5, drillMm: 1.0, padMm: 1.9, type: 'pwm' },
      { id: 'DRAIN', label: 'D (LOAD)', dx: 4.46 + P, dy: 5, drillMm: 1.0, padMm: 1.9, type: 'load' },
      { id: 'SOURCE', label: 'S (GND)', dx: 4.46 + 2 * P, dy: 5, drillMm: 1.0, padMm: 1.9, type: 'gnd' },
    ],
    supportParts: [
      {
        designatorPrefix: 'R',
        name: 'Resistor Pull-Down Gate MOSFET',
        spec: '10kΩ 1/4W',
        footprint: 'AXIAL-0.4',
        note: 'Mencegah MOSFET menyala tidak sengaja saat boot',
      },
      {
        designatorPrefix: 'R',
        name: 'Resistor Seri Gate',
        spec: '220Ω 1/4W',
        footprint: 'AXIAL-0.4',
        note: 'Membatasi arus inrush ke Gate dari pin GPIO',
      },
    ],
  },
  {
    id: 'driver-tb6612',
    name: 'Driver Motor Dual TB6612FNG (PWM)',
    shortName: 'Driver Motor TB6612',
    category: 'actuator',
    mountType: 'THT',
    description: 'Driver dual motor DC/stepper MOSFET efisien 1.2A per kanal (VCC, GND, PWMA, AIN1, AIN2, PWMB)',
    footprint: 'MOD-TB6612-22x20',
    widthMm: 22,
    heightMm: 20,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 4.65, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 4.65 + P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'PWMA', label: 'PWMA', dx: 4.65 + 2 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'pwm' },
      { id: 'AIN1', label: 'AIN1', dx: 4.65 + 3 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'AIN2', label: 'AIN2', dx: 4.65 + 4 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'PWMB', label: 'PWMB', dx: 4.65 + 5 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'pwm' },
    ],
  },
  {
    id: 'driver-pca9685',
    name: 'Driver Servo & PWM 16-Channel PCA9685 (I2C)',
    shortName: 'PCA9685 16-CH',
    category: 'actuator',
    mountType: 'THT',
    description: 'Ekspansi 16 kanal PWM/Servo 12-bit via I2C ukuran 62.5×25.4mm (GND, OE, SCL, SDA, VCC 3V3, V+ 5V)',
    footprint: 'MOD-PCA9685-62.5x25.4',
    widthMm: 62.5,
    heightMm: 25.4,
    voltage: '5V',
    pins: [
      { id: 'GND', label: 'GND', dx: 3.5, dy: 6.35, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'SCL', label: 'SCL', dx: 3.5, dy: 6.35 + P, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', dx: 3.5, dy: 6.35 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda' },
      { id: 'VCC', label: '3V3', dx: 3.5, dy: 6.35 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'VPLUS', label: '+5V', dx: 3.5, dy: 6.35 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
    ],
  },
  {
    id: 'audio-dfplayer',
    name: 'Modul Audio MP3 DFPlayer Mini (UART + Speaker)',
    shortName: 'DFPlayer Mini',
    category: 'actuator',
    mountType: 'THT',
    description: 'Pemutar audio MP3 MicroSD ukuran 21×20.5mm DIP-16 (lebar baris 15.24mm, pitch 2.54mm: VCC, RX, TX, GND, SPK1/2)',
    footprint: 'MOD-DFPLAYER-21x20.5',
    widthMm: 21.0,
    heightMm: 20.5,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 2.88, dy: 2.0, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'RX', label: 'RX', dx: 2.88, dy: 2.0 + P, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'TX', label: 'TX', dx: 2.88, dy: 2.0 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'SPK1', label: 'SPK+', dx: 2.88, dy: 2.0 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'GND', label: 'GND', dx: 2.88, dy: 2.0 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'SPK2', label: 'SPK-', dx: 2.88, dy: 2.0 + 7 * P, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'BUSY', label: 'BUSY', dx: 18.12, dy: 2.0, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'GND2', label: 'GND', dx: 18.12, dy: 2.0 + 6 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
    ],
  },

  // ================= MODUL SENSOR =================
  {
    id: 'dht22',
    name: 'Sensor Suhu & Kelembaban DHT22/11',
    shortName: 'DHT22 / DHT11',
    category: 'sensor',
    description: 'Sensor digital suhu & RH 3-pin breakout module (VCC, DATA, GND)',
    footprint: 'HDR-1x3-2.54',
    widthMm: 14,
    heightMm: 18,
    voltage: '3.3V-5V',
    pins: [
      { id: 'VCC', label: 'VCC', dx: 4.46, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'DATA', label: 'DATA', dx: 4.46 + P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 4.46 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
    ],
    supportParts: [
      {
        designatorPrefix: 'R',
        name: 'Resistor Pull-Up Data DHT',
        spec: '10kΩ 1/4W',
        footprint: 'AXIAL-0.4',
        note: 'Wajib jika memakai sensor DHT22 bare 4-pin (sudah terintegrasi di modul PCB)',
      },
    ],
  },
  {
    id: 'bme280',
    name: 'Sensor BME280 / BMP280 (I2C)',
    shortName: 'BME280 I2C',
    category: 'sensor',
    description: 'Sensor tekanan udara, suhu & kelembaban presisi tinggi via bus I2C',
    footprint: 'HDR-1x4-2.54',
    widthMm: 15,
    heightMm: 16,
    voltage: '3.3V',
    pins: [
      { id: 'VCC', label: '3V3', dx: 3.69, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND', label: 'GND', dx: 3.69 + P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'SCL', label: 'SCL', dx: 3.69 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', dx: 3.69 + 3 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda' },
    ],
  },
  {
    id: 'oled-ssd1306',
    name: 'Layar OLED 0.96" SSD1306 (I2C)',
    shortName: 'OLED 0.96"',
    category: 'sensor',
    description: 'Display grafis 128×64 I2C 4-pin (GND, VCC, SCL, SDA)',
    footprint: 'OLED-096-I2C',
    widthMm: 27,
    heightMm: 27,
    voltage: '3.3V-5V',
    pins: [
      { id: 'GND', label: 'GND', dx: 9.69, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'VCC', label: 'VCC', dx: 9.69 + P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'SCL', label: 'SCL', dx: 9.69 + 2 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', dx: 9.69 + 3 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda' },
    ],
  },
  {
    id: 'hcsr04',
    name: 'Sensor Ultrasonik HC-SR04',
    shortName: 'HC-SR04',
    category: 'sensor',
    description: 'Pengukur jarak non-kontak 2cm–400cm (VCC, TRIG, ECHO, GND)',
    footprint: 'HDR-1x4-2.54',
    widthMm: 24,
    heightMm: 18,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 8.19, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'TRIG', label: 'TRIG', dx: 8.19 + P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'ECHO', label: 'ECHO', dx: 8.19 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 8.19 + 3 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
    ],
  },
  {
    id: 'pir-hcsr501',
    name: 'Sensor Gerak PIR HC-SR501',
    shortName: 'PIR Gerak',
    category: 'sensor',
    description: 'Detektor inframerah pasif manusia untuk lampu/keamanan otomatis',
    footprint: 'HDR-1x3-2.54',
    widthMm: 16,
    heightMm: 16,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 5.46, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'OUT', label: 'OUT', dx: 5.46 + P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 5.46 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
    ],
  },
  {
    id: 'soil-moisture',
    name: 'Sensor Kelembaban Tanah (Analog)',
    shortName: 'Soil Moisture',
    category: 'sensor',
    description: 'Pembaca kadar air tanah kapasitif/resistif output Analog ADC',
    footprint: 'HDR-1x3-2.54',
    widthMm: 15,
    heightMm: 14,
    voltage: '3.3V-5V',
    pins: [
      { id: 'VCC', label: 'VCC', dx: 4.96, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND', label: 'GND', dx: 4.96 + P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'AOUT', label: 'AOUT', dx: 4.96 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'adc' },
    ],
  },
  {
    id: 'mq2-gas',
    name: 'Sensor Gas & Asap MQ-2 / MQ-135',
    shortName: 'Sensor Gas MQ-2',
    category: 'sensor',
    description: 'Deteksi kebocoran LPG, metana, asap via output Analog & Digital',
    footprint: 'HDR-1x4-2.54',
    widthMm: 18,
    heightMm: 18,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 5.19, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 5.19 + P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'DO', label: 'DOUT', dx: 5.19 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'AO', label: 'AOUT', dx: 5.19 + 3 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'adc' },
    ],
  },
  {
    id: 'ds18b20',
    name: 'Sensor Suhu DS18B20 (1-Wire)',
    shortName: 'DS18B20',
    category: 'sensor',
    description: 'Sensor suhu tahan air digital 1-Wire (membutuhkan pull-up 4.7kΩ)',
    footprint: 'HDR-1x3-2.54',
    widthMm: 14,
    heightMm: 14,
    voltage: '3.3V-5V',
    pins: [
      { id: 'GND', label: 'GND', dx: 4.46, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'DQ', label: 'DQ', dx: 4.46 + P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'VCC', label: '3V3', dx: 4.46 + 2 * P, dy: 4, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
    ],
    supportParts: [
      {
        designatorPrefix: 'R',
        name: 'Resistor Pull-Up 1-Wire DS18B20',
        spec: '4.7kΩ 1/4W',
        footprint: 'AXIAL-0.4',
        note: 'Hubungkan antara pin DQ dan VCC 3.3V/5V',
      },
    ],
  },
  {
    id: 'rtc-ds3231',
    name: 'Modul Jam Real-Time RTC DS3231 (I2C)',
    shortName: 'RTC DS3231',
    category: 'sensor',
    mountType: 'THT',
    description: 'Pewaktu presisi tinggi berkompensasi suhu dengan baterai backup via bus I2C',
    footprint: 'HDR-1x4-2.54',
    widthMm: 22,
    heightMm: 16,
    voltage: '3.3V-5V',
    pins: [
      { id: 'GND', label: 'GND', dx: 7.19, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'VCC', label: '3V3', dx: 7.19 + P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'SDA', label: 'SDA', dx: 7.19 + 2 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda' },
      { id: 'SCL', label: 'SCL', dx: 7.19 + 3 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl' },
    ],
  },
  {
    id: 'sd-card-spi',
    name: 'Modul MicroSD Card Data Logger (SPI)',
    shortName: 'MicroSD SPI',
    category: 'sensor',
    mountType: 'THT',
    description: 'Slot penyimpanan data log sensor ke kartu MicroSD via SPI (VCC, GND, MISO, MOSI, SCK, CS)',
    footprint: 'MICROSD-SPI-6P',
    widthMm: 22,
    heightMm: 18,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 4.65, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 4.65 + P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'CS', label: 'CS', dx: 4.65 + 2 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'MOSI', label: 'MOSI', dx: 4.65 + 3 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'SCK', label: 'SCK', dx: 4.65 + 4 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'MISO', label: 'MISO', dx: 4.65 + 5 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
    ],
  },
  {
    id: 'sensor-ina219',
    name: 'Sensor Arus & Daya DC INA219 (I2C)',
    shortName: 'INA219 I2C',
    category: 'sensor',
    mountType: 'THT',
    description: 'Monitor tegangan & arus DC hingga 26V/3.2A via I2C, ukuran 25.5×20.4mm (3V3, GND, SCL, SDA, VIN+, VIN-)',
    footprint: 'MOD-INA219-25.5x20.4',
    widthMm: 25.5,
    heightMm: 20.4,
    voltage: '3.3V-5V',
    pins: [
      { id: 'VCC', label: '3V3', dx: 5.13, dy: 17.5, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND', label: 'GND', dx: 5.13 + P, dy: 17.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'SCL', label: 'SCL', dx: 5.13 + 2 * P, dy: 17.5, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', dx: 5.13 + 3 * P, dy: 17.5, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda' },
      { id: 'VINN', label: 'IN-', dx: 5.13 + 4 * P, dy: 17.5, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'VINP', label: 'IN+', dx: 5.13 + 5 * P, dy: 17.5, drillMm: 0.9, padMm: 1.7, type: 'load' },
    ],
  },
  {
    id: 'sensor-ads1115',
    name: 'Modul ADC Presisi 16-Bit 4-CH ADS1115 (I2C)',
    shortName: 'ADS1115 ADC',
    category: 'sensor',
    mountType: 'THT',
    description: 'ADC eksternal 16-bit 4-channel I2C untuk sensor analog presisi, ukuran 25.4×17.8mm (pitch 2.54mm)',
    footprint: 'MOD-ADS1115-25.4x17.8',
    widthMm: 25.4,
    heightMm: 17.8,
    voltage: '3.3V-5V',
    pins: [
      { id: 'VDD', label: '3V3', dx: 3.81, dy: 14.8, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND', label: 'GND', dx: 3.81 + P, dy: 14.8, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'SCL', label: 'SCL', dx: 3.81 + 2 * P, dy: 14.8, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', dx: 3.81 + 3 * P, dy: 14.8, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda' },
      { id: 'ALRT', label: 'ALRT', dx: 3.81 + 4 * P, dy: 14.8, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'A0', label: 'A0', dx: 3.81 + 5 * P, dy: 14.8, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'A1', label: 'A1', dx: 3.81 + 6 * P, dy: 14.8, drillMm: 0.9, padMm: 1.7, type: 'load' },
    ],
  },
  {
    id: 'comm-max485',
    name: 'Modul Transceiver RS-485 MAX485 (Modbus)',
    shortName: 'MAX485 RS485',
    category: 'sensor',
    mountType: 'THT',
    description: 'Konverter UART TTL ke RS-485 jarak jauh / Modbus RTU industri ukuran 44×14mm (RO, RE, DE, DI, VCC 5V, GND)',
    footprint: 'MOD-MAX485-44x14',
    widthMm: 44.0,
    heightMm: 14.0,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 4.5, dy: 3.2, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 4.5, dy: 3.2 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'RO', label: 'RO', dx: 12.0, dy: 3.2, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'DE', label: 'DE', dx: 12.0 + P, dy: 3.2, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'DI', label: 'DI', dx: 12.0 + 2 * P, dy: 3.2, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'A', label: 'RS485_A', dx: 39.5, dy: 4.46, drillMm: 1.1, padMm: 2.2, type: 'load' },
      { id: 'B', label: 'RS485_B', dx: 39.5, dy: 9.54, drillMm: 1.1, padMm: 2.2, type: 'load' },
    ],
  },
  {
    id: 'comm-rfid-rc522',
    name: 'Modul RFID Reader MFRC522 13.56MHz (SPI)',
    shortName: 'RFID RC522',
    category: 'sensor',
    mountType: 'THT',
    description: 'Pembaca kartu RFID/NFC 13.56MHz antarmuka SPI 3.3V ukuran 40×60mm (SDA, SCK, MOSI, MISO, RST, GND, 3V3)',
    footprint: 'MOD-RC522-40x60',
    widthMm: 40.0,
    heightMm: 60.0,
    voltage: '3.3V',
    pins: [
      { id: 'SDA', label: 'SS', dx: 11.11, dy: 56.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'SCK', label: 'SCK', dx: 11.11 + P, dy: 56.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'MOSI', label: 'MOSI', dx: 11.11 + 2 * P, dy: 56.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'MISO', label: 'MISO', dx: 11.11 + 3 * P, dy: 56.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 11.11 + 5 * P, dy: 56.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'RST', label: 'RST', dx: 11.11 + 6 * P, dy: 56.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'VCC', label: '3V3', dx: 11.11 + 7 * P, dy: 56.5, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
    ],
  },
  {
    id: 'level-shifter-4ch',
    name: 'Logic Level Converter 4-CH Bi-Directional (3.3V↔5V)',
    shortName: 'Level Shifter 4CH',
    category: 'sensor',
    mountType: 'THT',
    description: 'Konverter level logika dua arah 4 kanal I2C/UART antara MCU 3.3V dan modul 5V ukuran 16×15.2mm',
    footprint: 'MOD-LVLSHIFT-16x15.2',
    widthMm: 16.0,
    heightMm: 15.24,
    voltage: '3.3V-5V',
    pins: [
      { id: 'LV1', label: 'LV1', dx: 2.92, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'LV2', label: 'LV2', dx: 2.92, dy: 2.54 + P, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'LV', label: '3V3', dx: 2.92, dy: 2.54 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND1', label: 'GND', dx: 2.92, dy: 2.54 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'LV3', label: 'LV3', dx: 2.92, dy: 2.54 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'LV4', label: 'LV4', dx: 2.92, dy: 2.54 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'HV1', label: 'HV1', dx: 13.08, dy: 2.54, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'HV2', label: 'HV2', dx: 13.08, dy: 2.54 + P, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'HV', label: '5V', dx: 13.08, dy: 2.54 + 2 * P, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND2', label: 'GND', dx: 13.08, dy: 2.54 + 3 * P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'HV3', label: 'HV3', dx: 13.08, dy: 2.54 + 4 * P, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'HV4', label: 'HV4', dx: 13.08, dy: 2.54 + 5 * P, drillMm: 0.9, padMm: 1.7, type: 'load' },
    ],
  },
  {
    id: 'usb-uart-cp2102',
    name: 'Modul USB-to-TTL UART CP2102 / CH340 (6-Pin)',
    shortName: 'USB-UART CP2102',
    category: 'sensor',
    mountType: 'THT',
    symbolType: 'usb_c',
    description: 'Antarmuka pemrograman & serial debug USB ke UART TTL 6-pin (3V3, TXD, RXD, GND, 5V, DTR)',
    footprint: 'MOD-CP2102-22x16',
    widthMm: 22.0,
    heightMm: 16.0,
    voltage: '3.3V-5V',
    pins: [
      { id: 'DTR', label: 'DTR', dx: 4.65, dy: 13.5, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'RXD', label: 'RXD', dx: 4.65 + P, dy: 13.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'TXD', label: 'TXD', dx: 4.65 + 2 * P, dy: 13.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'VCC', label: '5V', dx: 4.65 + 3 * P, dy: 13.5, drillMm: 0.9, padMm: 1.7, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 4.65 + 4 * P, dy: 13.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'V33', label: '3V3', dx: 4.65 + 5 * P, dy: 13.5, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
    ],
  },

  // ================= TOMBOL TACTILE & INDIKATOR =================
  {
    id: 'tactile-btn',
    name: 'Tombol Tactile 6×6mm (Push Button)',
    shortName: 'Tactile 6×6mm',
    category: 'tactile',
    description: 'Switch momentary 4-pin THT standar (jarak kaki 6.5mm × 4.5mm)',
    footprint: 'SW-TACT-6x6mm',
    widthMm: 10,
    heightMm: 10,
    voltage: '3.3V-5V',
    pins: [
      { id: 'SIG', label: 'GPIO', dx: 1.75, dy: 2.75, drillMm: 1.0, padMm: 1.8, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 8.25, dy: 7.25, drillMm: 1.0, padMm: 1.8, type: 'gnd' },
    ],
    supportParts: [
      {
        designatorPrefix: 'R',
        name: 'Resistor Pull-Up (Opsional jika non-INTERNAL_PULLUP)',
        spec: '10kΩ 1/4W',
        footprint: 'AXIAL-0.4',
        note: 'Bisa diaktifkan via pinMode(PIN, INPUT_PULLUP) di kode',
      },
    ],
  },
  {
    id: 'switch-slide-spdt',
    name: 'Saklar Slide / Power Switch SPDT 3-Pin (THT)',
    shortName: 'Slide Switch',
    category: 'tactile',
    mountType: 'THT',
    symbolType: 'switch',
    description: 'Saklar geser SPDT 3-pin pitch 2.54mm untuk pemilih mode atau saklar on/off jalur kontrol',
    footprint: 'SW-SLIDE-SS12D00',
    widthMm: 11.0,
    heightMm: 7.0,
    voltage: '3.3V-5V',
    pins: [
      { id: 'P1', label: 'NO', dx: 2.96, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'COM', label: 'COM', dx: 2.96 + P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'P3', label: 'GND', dx: 2.96 + 2 * P, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
    ],
  },
  {
    id: 'rotary-ec11',
    name: 'Rotary Encoder EC11 + Tombol',
    shortName: 'Rotary EC11',
    category: 'tactile',
    description: 'Knob putar 5-pin (CLK, DT, SW, +, GND) untuk menu OLED & dimmer',
    footprint: 'ENC-EC11-5P',
    widthMm: 16,
    heightMm: 16,
    voltage: '3.3V-5V',
    pins: [
      { id: 'CLK', label: 'CLK', dx: 3, dy: 3, drillMm: 1.0, padMm: 1.7, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 8, dy: 3, drillMm: 1.0, padMm: 1.7, type: 'gnd' },
      { id: 'DT', label: 'DT', dx: 13, dy: 3, drillMm: 1.0, padMm: 1.7, type: 'gpio' },
      { id: 'SW', label: 'SW', dx: 5, dy: 13, drillMm: 1.0, padMm: 1.7, type: 'gpio' },
      { id: 'VCC', label: '3V3', dx: 11, dy: 13, drillMm: 1.0, padMm: 1.7, type: 'power_3v3' },
    ],
  },
  {
    id: 'pot-trimpot',
    name: 'Potensiometer Trimpot 10kΩ (Analog ADC)',
    shortName: 'Trimpot 10kΩ',
    category: 'tactile',
    mountType: 'THT',
    symbolType: 'potentiometer',
    description: 'Potensiometer trimpot 3-kaki untuk kalibrasi ambang sensor atau pengatur PWM via input ADC',
    footprint: 'TRIMPOT-3362P',
    widthMm: 11,
    heightMm: 11,
    voltage: '3.3V-5V',
    pins: [
      { id: 'VCC', label: '3V3', dx: 2.96, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'WIPER', label: 'ADC', dx: 5.5, dy: 7.5, drillMm: 0.9, padMm: 1.7, type: 'adc' },
      { id: 'GND', label: 'GND', dx: 8.04, dy: 3.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
    ],
  },
  {
    id: 'led-5mm',
    name: 'LED Indikator 5mm THT',
    shortName: 'LED 5mm THT',
    category: 'tactile',
    mountType: 'THT',
    symbolType: 'led',
    description: 'LED status 5mm THT pitch 2.54mm (Anoda GPIO, Katoda GND)',
    footprint: 'LED-5MM',
    widthMm: 9,
    heightMm: 9,
    voltage: '3.3V-5V',
    pins: [
      { id: 'A', label: 'ANODA', dx: 3.23, dy: 4.5, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'K', label: 'KATODA', dx: 5.77, dy: 4.5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
    ],
    supportParts: [
      {
        designatorPrefix: 'R',
        name: 'Resistor Pembatas Arus LED',
        spec: '220Ω 1/4W',
        footprint: 'AXIAL-0.4',
        note: 'Seri di jalur Anoda LED agar GPIO MCU aman',
      },
    ],
  },
  {
    id: 'led-smd',
    name: 'LED Indikator SMD 0805',
    shortName: 'LED SMD 0805',
    category: 'tactile',
    mountType: 'SMD',
    symbolType: 'led',
    description: 'LED surface-mount 0805 hemat ruang tanpa lubang bor (Anoda GPIO, Katoda GND)',
    footprint: 'LED-SMD-0805',
    widthMm: 8,
    heightMm: 5,
    voltage: '3.3V-5V',
    pins: [
      { id: 'A', label: 'A', dx: 1.9, dy: 2.5, drillMm: 0, padMm: 1.5, padShape: 'rect', padW: 1.3, padH: 1.5, type: 'gpio' },
      { id: 'K', label: 'K', dx: 6.1, dy: 2.5, drillMm: 0, padMm: 1.5, padShape: 'rect', padW: 1.3, padH: 1.5, type: 'gnd' },
    ],
    supportParts: [
      {
        designatorPrefix: 'R',
        name: 'Resistor SMD Pembatas LED',
        spec: '220Ω SMD 0805',
        footprint: 'R-0805',
        note: 'Pasang seri di jalur Anoda LED SMD',
      },
    ],
  },

  // ================= KOMPONEN PASIF & DISKRIT (THT & SMD) =================
  {
    id: 'resistor-tht',
    name: 'Resistor Axial 1/4W (THT)',
    shortName: 'Resistor THT',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'resistor',
    description: 'Resistor karbon/metal film 1/4W through-hole pitch 10.16mm (pull-up/down, pembatas arus)',
    footprint: 'AXIAL-0.4-10.16',
    widthMm: 14,
    heightMm: 6,
    voltage: '3.3V-5V',
    pins: [
      { id: 'P1', label: 'P1', dx: 1.92, dy: 3, drillMm: 0.8, padMm: 1.6, type: 'gpio' },
      { id: 'P2', label: 'P2', dx: 12.08, dy: 3, drillMm: 0.8, padMm: 1.6, type: 'load' },
    ],
  },
  {
    id: 'resistor-smd',
    name: 'Resistor Chip SMD 0805',
    shortName: 'Resistor SMD',
    category: 'passive',
    mountType: 'SMD',
    symbolType: 'resistor',
    description: 'Resistor chip surface-mount 0805 compact tanpa bor PCB untuk rangkaian padat',
    footprint: 'R-SMD-0805',
    widthMm: 8,
    heightMm: 5,
    voltage: '3.3V-5V',
    pins: [
      { id: 'P1', label: 'P1', dx: 1.9, dy: 2.5, drillMm: 0, padMm: 1.5, padShape: 'rect', padW: 1.3, padH: 1.5, type: 'gpio' },
      { id: 'P2', label: 'P2', dx: 6.1, dy: 2.5, drillMm: 0, padMm: 1.5, padShape: 'rect', padW: 1.3, padH: 1.5, type: 'load' },
    ],
  },
  {
    id: 'elco-tht',
    name: 'Kapasitor Elco Radial 100µF–470µF (THT)',
    shortName: 'Elco THT',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'elco',
    description: 'Kapasitor elektrolit terpolarisasi (+ ke 5V, - ke GND) untuk filter & stabilisasi catu daya',
    footprint: 'CP-RADIAL-D8-P3.5',
    widthMm: 10,
    heightMm: 10,
    voltage: '5V-12V',
    pins: [
      { id: 'POS', label: '+', dx: 3.25, dy: 5, drillMm: 0.9, padMm: 1.8, type: 'power_5v' },
      { id: 'NEG', label: '-', dx: 6.75, dy: 5, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
    ],
  },
  {
    id: 'elco-smd',
    name: 'Kapasitor Elco SMD Aluminium 6.3×5.4mm',
    shortName: 'Elco SMD',
    category: 'passive',
    mountType: 'SMD',
    symbolType: 'elco',
    description: 'Kapasitor elektrolit aluminium SMD V-Chip (+ ke 5V, - ke GND) untuk filter daya bebas bor',
    footprint: 'CP-ELEC-SMD-6.3x5.4',
    widthMm: 9,
    heightMm: 8,
    voltage: '5V-12V',
    pins: [
      { id: 'POS', label: '+', dx: 2.0, dy: 4, drillMm: 0, padMm: 1.8, padShape: 'rect', padW: 1.8, padH: 1.6, type: 'power_5v' },
      { id: 'NEG', label: '-', dx: 7.0, dy: 4, drillMm: 0, padMm: 1.8, padShape: 'rect', padW: 1.8, padH: 1.6, type: 'gnd' },
    ],
  },
  {
    id: 'transistor-npn-tht',
    name: 'Transistor NPN 2N2222 / BC547 (TO-92 THT)',
    shortName: 'Transistor THT',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'transistor',
    description: 'Transistor BJT NPN TO-92 saklar beban kecil/relay driver (Base PWM, Collector Load, Emitter GND)',
    footprint: 'TO-92-3P',
    widthMm: 10,
    heightMm: 8,
    voltage: '3.3V-5V',
    pins: [
      { id: 'E', label: 'E', dx: 2.46, dy: 4, drillMm: 0.8, padMm: 1.6, type: 'gnd' },
      { id: 'B', label: 'B', dx: 2.46 + P, dy: 4, drillMm: 0.8, padMm: 1.6, type: 'pwm' },
      { id: 'C', label: 'C', dx: 2.46 + 2 * P, dy: 4, drillMm: 0.8, padMm: 1.6, type: 'load' },
    ],
    supportParts: [
      {
        designatorPrefix: 'R',
        name: 'Resistor Basis Transistor',
        spec: '1kΩ 1/4W',
        footprint: 'AXIAL-0.4',
        note: 'Pembatas arus Base dari pin GPIO MCU',
      },
    ],
  },
  {
    id: 'transistor-npn-smd',
    name: 'Transistor NPN SMD MMBT2222A (SOT-23)',
    shortName: 'Transistor SMD',
    category: 'passive',
    mountType: 'SMD',
    symbolType: 'transistor',
    description: 'Transistor BJT NPN paket SOT-23 SMD 3-pad (Base PWM, Emitter GND, Collector Load)',
    footprint: 'SOT-23-BJT',
    widthMm: 8,
    heightMm: 7,
    voltage: '3.3V-5V',
    pins: [
      { id: 'B', label: 'B', dx: 2.0, dy: 1.8, drillMm: 0, padMm: 1.4, padShape: 'rect', padW: 1.3, padH: 1.3, type: 'pwm' },
      { id: 'E', label: 'E', dx: 6.0, dy: 1.8, drillMm: 0, padMm: 1.4, padShape: 'rect', padW: 1.3, padH: 1.3, type: 'gnd' },
      { id: 'C', label: 'C', dx: 4.0, dy: 5.4, drillMm: 0, padMm: 1.4, padShape: 'rect', padW: 1.3, padH: 1.3, type: 'load' },
    ],
  },
  {
    id: 'mosfet-smd',
    name: 'MOSFET N-Channel SMD AO3400 (SOT-23)',
    shortName: 'MOSFET SMD',
    category: 'passive',
    mountType: 'SMD',
    symbolType: 'mosfet',
    description: 'Logic-level N-MOSFET SMD SOT-23 arus hingga 5A (Gate PWM, Source GND, Drain Load)',
    footprint: 'SOT-23-MOSFET',
    widthMm: 8,
    heightMm: 7,
    voltage: '3.3V-5V',
    pins: [
      { id: 'GATE', label: 'G', dx: 2.0, dy: 1.8, drillMm: 0, padMm: 1.4, padShape: 'rect', padW: 1.3, padH: 1.3, type: 'pwm' },
      { id: 'SOURCE', label: 'S', dx: 6.0, dy: 1.8, drillMm: 0, padMm: 1.4, padShape: 'rect', padW: 1.3, padH: 1.3, type: 'gnd' },
      { id: 'DRAIN', label: 'D', dx: 4.0, dy: 5.4, drillMm: 0, padMm: 1.4, padShape: 'rect', padW: 1.3, padH: 1.3, type: 'load' },
    ],
  },
  {
    id: 'diode-tht',
    name: 'Dioda Penyearah / Flyback 1N4007 (DO-41 THT)',
    shortName: 'Dioda THT',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'diode',
    description: 'Dioda silikon 1A 1000V THT (Anoda & Katoda) untuk proteksi polaritas & flyback koil relay',
    footprint: 'DO-41-10.16',
    widthMm: 14,
    heightMm: 6,
    voltage: '5V-12V',
    pins: [
      { id: 'A', label: 'A', dx: 1.92, dy: 3, drillMm: 0.9, padMm: 1.8, type: 'gpio' },
      { id: 'K', label: 'K', dx: 12.08, dy: 3, drillMm: 0.9, padMm: 1.8, type: 'load' },
    ],
  },
  {
    id: 'diode-smd',
    name: 'Dioda Schottky / Fast SMD SS14 (SMA/SOD-123)',
    shortName: 'Dioda SMD',
    category: 'passive',
    mountType: 'SMD',
    symbolType: 'diode',
    description: 'Dioda SMD drop tegangan rendah untuk proteksi reverse polarity & flyback bebas lubang bor',
    footprint: 'SMA-DO214AC',
    widthMm: 9,
    heightMm: 5,
    voltage: '5V-12V',
    pins: [
      { id: 'A', label: 'A', dx: 1.9, dy: 2.5, drillMm: 0, padMm: 1.7, padShape: 'rect', padW: 1.5, padH: 1.7, type: 'gpio' },
      { id: 'K', label: 'K', dx: 7.1, dy: 2.5, drillMm: 0, padMm: 1.7, padShape: 'rect', padW: 1.5, padH: 1.7, type: 'load' },
    ],
  },
  {
    id: 'cap-100nf-tht',
    name: 'Kapasitor Keramik 100nF Decoupling (THT)',
    shortName: 'Cap 100nF THT',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'capacitor',
    description: 'Kapasitor keramik non-polar 100nF (104) pitch 5.08mm untuk meredam noise catu daya 3.3V/GND',
    footprint: 'C-DISC-P5.08',
    widthMm: 10,
    heightMm: 5,
    voltage: '3.3V-5V',
    pins: [
      { id: 'P1', label: '3V3', dx: 2.46, dy: 2.5, drillMm: 0.8, padMm: 1.6, type: 'power_3v3' },
      { id: 'P2', label: 'GND', dx: 7.54, dy: 2.5, drillMm: 0.8, padMm: 1.6, type: 'gnd' },
    ],
  },
  {
    id: 'cap-100nf-smd',
    name: 'Kapasitor Keramik 100nF SMD 0805',
    shortName: 'Cap 100nF SMD',
    category: 'passive',
    mountType: 'SMD',
    symbolType: 'capacitor',
    description: 'Kapasitor MLCC 100nF SMD 0805 untuk decoupling noise frekuensi tinggi di dekat IC/MCU',
    footprint: 'C-SMD-0805',
    widthMm: 8,
    heightMm: 5,
    voltage: '3.3V-5V',
    pins: [
      { id: 'P1', label: '3V3', dx: 1.9, dy: 2.5, drillMm: 0, padMm: 1.5, padShape: 'rect', padW: 1.3, padH: 1.5, type: 'power_3v3' },
      { id: 'P2', label: 'GND', dx: 6.1, dy: 2.5, drillMm: 0, padMm: 1.5, padShape: 'rect', padW: 1.3, padH: 1.5, type: 'gnd' },
    ],
  },
  {
    id: 'reg-ams1117-smd',
    name: 'Regulator LDO AMS1117-3.3 SMD (SOT-223)',
    shortName: 'AMS1117-3.3 SMD',
    category: 'passive',
    mountType: 'SMD',
    symbolType: 'regulator',
    description: 'Regulator linear 5V ke 3.3V 800mA paket SOT-223 SMD (GND, VOUT 3.3V, VIN 5V)',
    footprint: 'SOT-223-3',
    widthMm: 10,
    heightMm: 9,
    voltage: '5V',
    pins: [
      { id: 'GND', label: 'GND', dx: 2.4, dy: 7.0, drillMm: 0, padMm: 1.6, padShape: 'rect', padW: 1.3, padH: 1.6, type: 'gnd' },
      { id: 'VOUT', label: '3V3', dx: 5.0, dy: 2.0, drillMm: 0, padMm: 2.6, padShape: 'rect', padW: 3.4, padH: 1.8, type: 'power_3v3' },
      { id: 'VIN', label: '5V', dx: 7.6, dy: 7.0, drillMm: 0, padMm: 1.6, padShape: 'rect', padW: 1.3, padH: 1.6, type: 'power_5v' },
    ],
  },
  {
    id: 'reg-7805-tht',
    name: 'Regulator Tegangan 5V LM7805 (TO-220 THT)',
    shortName: 'LM7805 5V',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'regulator',
    description: 'IC penurun tegangan 7–12V DC ke 5V teregulasi 1A (VIN, GND, VOUT +5V)',
    footprint: 'TO-220-3P-REG',
    widthMm: 14,
    heightMm: 14,
    voltage: '5V-12V',
    pins: [
      { id: 'VIN', label: 'VIN', dx: 4.46, dy: 5, drillMm: 1.0, padMm: 1.9, type: 'power_12v' },
      { id: 'GND', label: 'GND', dx: 4.46 + P, dy: 5, drillMm: 1.0, padMm: 1.9, type: 'gnd' },
      { id: 'VOUT', label: '+5V', dx: 4.46 + 2 * P, dy: 5, drillMm: 1.0, padMm: 1.9, type: 'power_5v' },
    ],
  },
  {
    id: 'opto-pc817',
    name: 'Optocoupler Isolator PC817 (DIP-4 THT)',
    shortName: 'Opto PC817',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'ic',
    description: 'Isolator optik 4-pin proteksi MCU dari tegangan eksternal/industri (Anoda GPIO, Katoda GND, Collector, Emitter)',
    footprint: 'DIP-4-7.62',
    widthMm: 12,
    heightMm: 10,
    voltage: '3.3V-5V',
    pins: [
      { id: 'A', label: 'IN+', dx: 2.19, dy: 3.73, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'K', label: 'GND', dx: 2.19, dy: 3.73 + P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'E', label: 'E', dx: 9.81, dy: 3.73 + P, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'C', label: 'OUT', dx: 9.81, dy: 3.73, drillMm: 0.9, padMm: 1.7, type: 'load' },
    ],
  },
  {
    id: 'crystal-hc49s',
    name: 'Kristal Osilator 16MHz HC-49S (THT)',
    shortName: 'Crystal 16MHz',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'crystal',
    description: 'Resonator kristal 16MHz/8MHz paket HC-49S pitch 4.88mm untuk clock mikrokontroler ATmega/STM32',
    footprint: 'XTAL-HC49S-4.88',
    widthMm: 12.0,
    heightMm: 6.5,
    voltage: '3.3V-5V',
    pins: [
      { id: 'X1', label: 'XTAL1', dx: 3.56, dy: 3.25, drillMm: 0.8, padMm: 1.6, type: 'load' },
      { id: 'X2', label: 'XTAL2', dx: 8.44, dy: 3.25, drillMm: 0.8, padMm: 1.6, type: 'load' },
    ],
    supportParts: [
      {
        designatorPrefix: 'C',
        name: 'Kapasitor Load Kristal (2 pcs)',
        spec: '22pF Keramik 50V',
        footprint: 'RAD-2.5mm',
        note: 'Hubungkan dari masing-masing kaki kristal ke GND',
      },
    ],
  },
  {
    id: 'ic-ne555-dip8',
    name: 'IC Timer / Osilator NE555 (DIP-8 THT)',
    shortName: 'IC NE555 DIP8',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'ic',
    description: 'IC timer & pembangkit pulsa PWM klasik DIP-8 7.62mm (GND, TRIG, OUT, RST, CTRL, THRS, DISCH, VCC 5V)',
    footprint: 'DIP-8-7.62',
    widthMm: 12.62,
    heightMm: 13.22,
    voltage: '5V-12V',
    pins: [
      { id: 'GND', label: 'GND', dx: 2.5, dy: 2.8, drillMm: 0.9, padMm: 1.75, padShape: 'rect', type: 'gnd' },
      { id: 'TRIG', label: 'TRIG', dx: 2.5, dy: 2.8 + P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'OUT', label: 'OUT', dx: 2.5, dy: 2.8 + 2 * P, drillMm: 0.9, padMm: 1.75, type: 'gpio' },
      { id: 'RST', label: 'RST', dx: 2.5, dy: 2.8 + 3 * P, drillMm: 0.9, padMm: 1.75, type: 'power_5v' },
      { id: 'CTRL', label: 'CTRL', dx: 10.12, dy: 2.8 + 3 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'THRS', label: 'THRS', dx: 10.12, dy: 2.8 + 2 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'DIS', label: 'DIS', dx: 10.12, dy: 2.8 + P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'VCC', label: '5V', dx: 10.12, dy: 2.8, drillMm: 0.9, padMm: 1.75, type: 'power_5v' },
    ],
  },
  {
    id: 'ic-74hc595-dip16',
    name: 'IC Shift Register 74HC595 8-Bit (DIP-16 THT)',
    shortName: 'IC 74HC595',
    category: 'passive',
    mountType: 'THT',
    symbolType: 'ic',
    description: 'IC ekspansi 8 output digital via 3 pin SPI/GPIO (DS, SHCP, STCP) kemasan DIP-16 7.62mm',
    footprint: 'DIP-16-7.62',
    widthMm: 12.62,
    heightMm: 23.38,
    voltage: '3.3V-5V',
    pins: [
      { id: 'QB', label: 'Q1', dx: 2.5, dy: 2.8, drillMm: 0.9, padMm: 1.75, padShape: 'rect', type: 'load' },
      { id: 'QC', label: 'Q2', dx: 2.5, dy: 2.8 + P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'QD', label: 'Q3', dx: 2.5, dy: 2.8 + 2 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'QE', label: 'Q4', dx: 2.5, dy: 2.8 + 3 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'QF', label: 'Q5', dx: 2.5, dy: 2.8 + 4 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'QG', label: 'Q6', dx: 2.5, dy: 2.8 + 5 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'QH', label: 'Q7', dx: 2.5, dy: 2.8 + 6 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'GND', label: 'GND', dx: 2.5, dy: 2.8 + 7 * P, drillMm: 0.9, padMm: 1.75, type: 'gnd' },
      { id: 'QHS', label: 'Q7S', dx: 10.12, dy: 2.8 + 7 * P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'MR', label: 'MR', dx: 10.12, dy: 2.8 + 6 * P, drillMm: 0.9, padMm: 1.75, type: 'power_5v' },
      { id: 'SHCP', label: 'CLK', dx: 10.12, dy: 2.8 + 5 * P, drillMm: 0.9, padMm: 1.75, type: 'gpio' },
      { id: 'STCP', label: 'LAT', dx: 10.12, dy: 2.8 + 4 * P, drillMm: 0.9, padMm: 1.75, type: 'gpio' },
      { id: 'OE', label: 'OE', dx: 10.12, dy: 2.8 + 3 * P, drillMm: 0.9, padMm: 1.75, type: 'gnd' },
      { id: 'DS', label: 'DATA', dx: 10.12, dy: 2.8 + 2 * P, drillMm: 0.9, padMm: 1.75, type: 'gpio' },
      { id: 'QA', label: 'Q0', dx: 10.12, dy: 2.8 + P, drillMm: 0.9, padMm: 1.75, type: 'load' },
      { id: 'VCC', label: '5V', dx: 10.12, dy: 2.8, drillMm: 0.9, padMm: 1.75, type: 'power_5v' },
    ],
  },

  // ================= JUMPER J (BRIDGE 1-LAYER ANTI-PERSINGGUNGAN) =================
  {
    id: 'jumper-wire',
    name: 'Simbol Jumper Kawat J (Bridge 1-Layer)',
    shortName: 'Jumper (J)',
    category: 'jumper',
    mountType: 'THT',
    symbolType: 'jumper',
    description: 'Jembatan kawat 0Ω (simbol J) agar jalur bisa melompati jalur lain di PCB 1-Layer tanpa bersinggungan',
    footprint: 'JUMPER-WIRE-7.62',
    widthMm: 11,
    heightMm: 4.5,
    voltage: '3.3V-5V',
    pins: [
      { id: 'P1', label: '1', dx: 1.69, dy: 2.25, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'P2', label: '2', dx: 9.31, dy: 2.25, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
    ],
  },
  {
    id: 'jumper-smd',
    name: 'Jumper SMD 0Ω 1206 J (Bridge 1-Layer)',
    shortName: 'Jumper SMD (J)',
    category: 'jumper',
    mountType: 'SMD',
    symbolType: 'jumper',
    description: 'Resistor 0Ω SMD 1206 (simbol J) yang memungkinkan 1 jalur tembaga lewat di bawah bodi komponen',
    footprint: 'JUMPER-SMD-1206',
    widthMm: 8,
    heightMm: 4.5,
    voltage: '3.3V-5V',
    pins: [
      { id: 'P1', label: '1', dx: 1.6, dy: 2.25, drillMm: 0, padMm: 1.6, padShape: 'rect', padW: 1.4, padH: 1.6, type: 'gpio' },
      { id: 'P2', label: '2', dx: 6.4, dy: 2.25, drillMm: 0, padMm: 1.6, padShape: 'rect', padW: 1.4, padH: 1.6, type: 'gpio' },
    ],
  },

  // ================= KONEKTOR & TERMINAL =================
  {
    id: 'term-2p',
    name: 'Terminal Blok KF301 2-Pin (Power 5V)',
    shortName: 'Terminal 2P 5V',
    category: 'connector',
    description: 'Screw terminal pitch 5.08mm untuk input catu daya 5V DC & GND',
    footprint: 'KF301-2P-5.08',
    widthMm: 12,
    heightMm: 10,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '+5V', dx: 3.46, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 8.54, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'gnd' },
    ],
  },
  {
    id: 'term-3p',
    name: 'Terminal Blok KF301 3-Pin (Eksternal)',
    shortName: 'Terminal 3P',
    category: 'connector',
    description: 'Screw terminal 3-pin pitch 5.08mm (VCC, DATA, GND) untuk kabel panjang',
    footprint: 'KF301-3P-5.08',
    widthMm: 17,
    heightMm: 10,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '5V', dx: 3.42, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'power_5v' },
      { id: 'SIG', label: 'SIG', dx: 8.5, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'gpio' },
      { id: 'GND', label: 'GND', dx: 13.58, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'gnd' },
    ],
  },
  {
    id: 'jst-4p',
    name: 'Konektor JST-XH 4-Pin (I2C / UART)',
    shortName: 'JST-XH 4P I2C',
    category: 'connector',
    description: 'Konektor modular 4-pin pitch 2.54mm untuk ekspansi sensor I2C eksternal',
    footprint: 'JST-XH-4P',
    widthMm: 14,
    heightMm: 10,
    voltage: '3.3V',
    pins: [
      { id: 'VCC', label: '3V3', dx: 3.19, dy: 5, drillMm: 0.9, padMm: 1.7, type: 'power_3v3' },
      { id: 'GND', label: 'GND', dx: 3.19 + P, dy: 5, drillMm: 0.9, padMm: 1.7, type: 'gnd' },
      { id: 'SCL', label: 'SCL', dx: 3.19 + 2 * P, dy: 5, drillMm: 0.9, padMm: 1.7, type: 'i2c_scl' },
      { id: 'SDA', label: 'SDA', dx: 3.19 + 3 * P, dy: 5, drillMm: 0.9, padMm: 1.7, type: 'i2c_sda' },
    ],
  },
  {
    id: 'barrel-dc',
    name: 'Jack Power DC Barrel 5.5×2.1mm',
    shortName: 'DC Jack 5V',
    category: 'connector',
    description: 'Soket adaptor DC 5V teregulasi untuk power supply papan PCB',
    footprint: 'DC-JACK-PJ002',
    widthMm: 12,
    heightMm: 15,
    voltage: '5V',
    pins: [
      { id: 'VCC', label: '+5V', dx: 6, dy: 3, drillMm: 1.3, padMm: 2.6, type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 6, dy: 11, drillMm: 1.3, padMm: 2.6, type: 'gnd' },
    ],
  },
  {
    id: 'term-12v-2p',
    name: 'Terminal Blok Power 12V DC KF301 2-Pin',
    shortName: 'Terminal 12V 2P',
    category: 'connector',
    mountType: 'THT',
    symbolType: 'dc_12v',
    description: 'Screw terminal pitch 5.08mm khusus suplai input 12V DC (+12V & GND) ke Buck Converter / LM7805',
    footprint: 'KF301-2P-12V-5.08',
    widthMm: 12,
    heightMm: 10,
    voltage: '12V',
    pins: [
      { id: 'V12', label: '+12V', dx: 3.46, dy: 5, drillMm: 1.2, padMm: 2.4, padShape: 'rect', type: 'power_12v' },
      { id: 'GND', label: 'GND', dx: 8.54, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'gnd' },
    ],
  },
  {
    id: 'barrel-dc-12v',
    name: 'Jack Barrel Adaptor 12V DC (5.5×2.1mm)',
    shortName: 'DC Jack 12V',
    category: 'connector',
    mountType: 'THT',
    symbolType: 'dc_12v',
    description: 'Soket DC barrel 5.5×2.1mm untuk adaptor 12V DC terhubung otomatis ke rel +12V Buck/Regulator',
    footprint: 'DC-JACK-PJ002-12V',
    widthMm: 12,
    heightMm: 15,
    voltage: '12V',
    pins: [
      { id: 'V12', label: '+12V', dx: 6, dy: 3, drillMm: 1.3, padMm: 2.6, padShape: 'rect', type: 'power_12v' },
      { id: 'GND', label: 'GND', dx: 6, dy: 11, drillMm: 1.3, padMm: 2.6, type: 'gnd' },
    ],
  },
  {
    id: 'term-12v-4p',
    name: 'Terminal Blok 12V + Beban 4-Pin (KF301 5.08mm)',
    shortName: 'Terminal 12V 4P',
    category: 'connector',
    mountType: 'THT',
    symbolType: 'dc_12v',
    description: 'Screw terminal 4-pin pitch 5.08mm untuk input 12V DC, GND, serta 2 jalur output beban/motor/RS485',
    footprint: 'KF301-4P-12V-5.08',
    widthMm: 22,
    heightMm: 10,
    voltage: '12V',
    pins: [
      { id: 'V12', label: '+12V', dx: 3.38, dy: 5, drillMm: 1.2, padMm: 2.4, padShape: 'rect', type: 'power_12v' },
      { id: 'GND', label: 'GND', dx: 3.38 + 5.08, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'gnd' },
      { id: 'OUT1', label: 'OUT1', dx: 3.38 + 2 * 5.08, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'load' },
      { id: 'OUT2', label: 'OUT2', dx: 3.38 + 3 * 5.08, dy: 5, drillMm: 1.2, padMm: 2.4, type: 'load' },
    ],
  },
  {
    id: 'usb-c-power-mod',
    name: 'Modul Konektor USB Type-C Power 4-Pin (5V)',
    shortName: 'USB-C Power Mod',
    category: 'connector',
    mountType: 'THT',
    symbolType: 'usb_c',
    description: 'Modul breakout konektor USB Type-C dengan resistor CC 5.1kΩ untuk suplai 5V stabil (VBUS, GND, CC1, GND)',
    footprint: 'MOD-USBC-PWR-15x12',
    widthMm: 15.0,
    heightMm: 12.0,
    voltage: '5V',
    pins: [
      { id: 'VBUS', label: '+5V', dx: 3.69, dy: 9.8, drillMm: 0.9, padMm: 1.8, padShape: 'rect', type: 'power_5v' },
      { id: 'GND1', label: 'GND', dx: 6.23, dy: 9.8, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
      { id: 'CC1', label: 'CC1', dx: 8.77, dy: 9.8, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'GND2', label: 'GND', dx: 11.31, dy: 9.8, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
    ],
  },
  {
    id: 'usb-c-data-mod',
    name: 'Modul Konektor USB Type-C 6-Pin (Power + Data)',
    shortName: 'USB-C 6-Pin Mod',
    category: 'connector',
    mountType: 'THT',
    symbolType: 'usb_c',
    description: 'Modul breakout USB Type-C 6-pin lengkap (VBUS 5V, GND, CC1, CC2, D+, D-) ukuran standar 18×13.5mm',
    footprint: 'MOD-USBC-6P-18x13.5',
    widthMm: 18.0,
    heightMm: 13.5,
    voltage: '5V',
    pins: [
      { id: 'VBUS', label: '+5V', dx: 2.65, dy: 11.2, drillMm: 0.9, padMm: 1.8, padShape: 'rect', type: 'power_5v' },
      { id: 'GND', label: 'GND', dx: 2.65 + P, dy: 11.2, drillMm: 0.9, padMm: 1.8, type: 'gnd' },
      { id: 'CC1', label: 'CC1', dx: 2.65 + 2 * P, dy: 11.2, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'CC2', label: 'CC2', dx: 2.65 + 3 * P, dy: 11.2, drillMm: 0.9, padMm: 1.7, type: 'load' },
      { id: 'DP', label: 'D+', dx: 2.65 + 4 * P, dy: 11.2, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
      { id: 'DM', label: 'D-', dx: 2.65 + 5 * P, dy: 11.2, drillMm: 0.9, padMm: 1.7, type: 'gpio' },
    ],
  },
  {
    ...(() => {
      const spec = {
        kind: 'dip' as const,
        minPins: 4,
        maxPins: 40,
        step: 2,
        defaultPins: 8,
        rowSpacingMm: 7.62,
      };
      const geo = buildConfigurablePins(spec, 8);
      return {
        id: 'dip-socket',
        name: 'Konektor / Socket DIP (Jumlah Pin Atur 4–40 Pin)',
        shortName: 'DIP-8',
        category: 'connector' as const,
        mountType: 'THT' as const,
        symbolType: 'dip_connector' as const,
        description:
          'Konektor/socket IC 2 baris jarak 7.62mm dengan jumlah pin bisa diatur (4 s.d. 40 pin) & pemetaan pin bebas di Inspector',
        configurablePins: spec,
        footprint: geo.footprint,
        widthMm: geo.widthMm,
        heightMm: geo.heightMm,
        pins: geo.pins,
        voltage: '3.3V-5V' as const,
      };
    })(),
  },
  {
    ...(() => {
      const spec = {
        kind: 'dil' as const,
        minPins: 4,
        maxPins: 40,
        step: 2,
        defaultPins: 10,
        rowSpacingMm: 2.54,
      };
      const geo = buildConfigurablePins(spec, 10);
      return {
        id: 'dil-header',
        name: 'Konektor Header DIL 2×N (Jumlah Pin Atur 4–40 Pin)',
        shortName: 'DIL 2×5 (10P)',
        category: 'connector' as const,
        mountType: 'THT' as const,
        symbolType: 'dil_header' as const,
        description:
          'Konektor pin header 2 baris (IDC/ISP 2.54mm) dengan jumlah pin dapat diatur (4 s.d. 40 pin) di panel kanan',
        configurablePins: spec,
        footprint: geo.footprint,
        widthMm: geo.widthMm,
        heightMm: geo.heightMm,
        pins: geo.pins,
        voltage: '3.3V-5V' as const,
      };
    })(),
  },
  {
    ...(() => {
      const spec = {
        kind: 'sil' as const,
        minPins: 2,
        maxPins: 24,
        step: 1,
        defaultPins: 6,
      };
      const geo = buildConfigurablePins(spec, 6);
      return {
        id: 'sil-header',
        name: 'Konektor Header SIL 1×N (Jumlah Pin Atur 2–24 Pin)',
        shortName: 'SIL 1×6',
        category: 'connector' as const,
        mountType: 'THT' as const,
        symbolType: 'sil_header' as const,
        description:
          'Konektor pin header 1 baris (Single In-Line 2.54mm) yang jumlah pinnya dapat diatur (2 s.d. 24 pin)',
        configurablePins: spec,
        footprint: geo.footprint,
        widthMm: geo.widthMm,
        heightMm: geo.heightMm,
        pins: geo.pins,
        voltage: '3.3V-5V' as const,
      };
    })(),
  },
];

export const CATALOG_MAP: Record<string, ComponentDef> = Object.fromEntries(
  COMPONENT_CATALOG.map((c) => [c.id, c])
);

export function buildConfiguredComponentDef(
  base: ComponentDef,
  customPinCount?: number
): ComponentDef {
  if (!base.configurablePins) return base;
  const count = clampConfigurablePinCount(base.configurablePins, customPinCount);
  if (count === base.pins.length) return base;
  const generated = buildConfigurablePins(base.configurablePins, count);
  return {
    ...base,
    ...generated,
  };
}

export function resolveComponentDef(comp: PlacedComponent): ComponentDef | undefined {
  const base = CATALOG_MAP[comp.defId];
  if (!base) return undefined;
  return buildConfiguredComponentDef(base, comp.customPinCount);
}

export interface ProjectPreset {
  id: string;
  name: string;
  description: string;
  componentIds: string[];
  boardWidthMm: number;
  boardHeightMm: number;
}

export const PROJECT_PRESETS: ProjectPreset[] = [
  {
    id: 'smart-relay-dht',
    name: 'Smart Home Relay + DHT22 + Tombol',
    description: 'ESP32 mengontrol Relay 1-CH, membaca suhu DHT22, tombol manual, LED, dan terminal daya 5V.',
    componentIds: ['esp32-devkit', 'relay-1ch', 'dht22', 'tactile-btn', 'led-5mm', 'term-2p'],
    boardWidthMm: 95,
    boardHeightMm: 72,
  },
  {
    id: 'water-level-oled',
    name: 'Monitor Tangki Ultrasonik + OLED + Buzzer',
    description: 'ESP32 + HC-SR04 mengukur jarak air, tampil ke OLED 0.96" I2C, alarm buzzer & terminal power.',
    componentIds: ['esp32-devkit', 'hcsr04', 'oled-ssd1306', 'buzzer-5v', 'tactile-btn', 'term-2p'],
    boardWidthMm: 100,
    boardHeightMm: 75,
  },
  {
    id: 'arduino-garden',
    name: 'Penyiram Tanaman Otomatis Arduino Nano',
    description: 'Arduino Nano membaca sensor tanah analog & BME280 I2C, memicu MOSFET/Relay pompa + LED.',
    componentIds: ['arduino-nano', 'soil-moisture', 'bme280', 'relay-1ch', 'led-5mm', 'barrel-dc'],
    boardWidthMm: 92,
    boardHeightMm: 70,
  },
  {
    id: 'esp32-c3-compact',
    name: 'IoT Mini ESP32-C3 SuperMini + OLED + Sensor',
    description: 'Papan ringkas berbasis ESP32-C3 SuperMini, OLED I2C, DHT22, kapasitor decoupling SMD & LED SMD.',
    componentIds: ['esp32-c3-supermini', 'oled-ssd1306', 'dht22', 'cap-100nf-smd', 'led-smd', 'term-2p'],
    boardWidthMm: 86,
    boardHeightMm: 62,
  },
  {
    id: 'arduino-uno-logger',
    name: 'Data Logger Arduino Uno R3 + RTC + MicroSD + Relay',
    description: 'Shield berbasis Arduino Uno R3 lengkap dengan RTC DS3231, MicroSD SPI, Trimpot ADC, dan Relay 1-CH.',
    componentIds: ['arduino-uno', 'rtc-ds3231', 'sd-card-spi', 'relay-1ch', 'pot-trimpot', 'term-2p'],
    boardWidthMm: 122,
    boardHeightMm: 86,
  },
  {
    id: 'iot-power-buck-charger',
    name: 'Node IoT ESP32-C3 + Charger TP4056 + Buck MP1584 + INA219',
    description: 'Sistem bertenaga baterai 18650 dengan TP4056, step-down Mini360 MP1584, monitor arus INA219 I2C & OLED.',
    componentIds: ['esp32-c3-supermini', 'charger-tp4056', 'buck-mp1584', 'sensor-ina219', 'oled-ssd1306', 'term-2p'],
    boardWidthMm: 116,
    boardHeightMm: 80,
  },
  {
    id: 'industrial-12v-dip-usbc',
    name: 'Kontrol 12V + Buck MP1584 + USB-C + Konektor DIP/DIL',
    description: 'Suplai input 12V DC diturunkan Buck MP1584 ke 5V, konektor ekspansi DIP & DIL, Level Shifter 4-CH & Relay.',
    componentIds: ['esp32-devkit', 'term-12v-2p', 'buck-mp1584', 'usb-c-power-mod', 'dip-socket', 'dil-header', 'relay-1ch'],
    boardWidthMm: 118,
    boardHeightMm: 82,
  },
];

export const SAMPLE_SKETCHES: { id: string; title: string; code: string }[] = [
  {
    id: 'esp32-smart-relay',
    title: 'ESP32 Smart Relay + DHT22 + OLED + Tombol',
    code: `#include <WiFi.h>
#include <Wire.h>
#include <DHT.h>
#include <Adafruit_SSD1306.h>

#define DHTPIN 4
#define DHTTYPE DHT22
#define RELAY_PIN 26
#define BTN_PIN 13
#define LED_PIN 2
#define BUZZER_PIN 27

DHT dht(DHTPIN, DHTTYPE);
Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);
  pinMode(RELAY_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(BTN_PIN, INPUT_PULLUP);
  dht.begin();
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
}

void loop() {
  float t = dht.readTemperature();
  if (digitalRead(BTN_PIN) == LOW || t > 32.0) {
    digitalWrite(RELAY_PIN, HIGH);
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(RELAY_PIN, LOW);
    digitalWrite(LED_PIN, LOW);
  }
  delay(500);
}`,
  },
  {
    id: 'arduino-gas-alarm',
    title: 'Arduino Nano Alarm Gas MQ-2 + Relay + Buzzer',
    code: `#include <Arduino.h>

const int MQ2_AOUT = A0;
const int MQ2_DOUT = 4;
const int RELAY_FAN = 7;
const int BUZZER_PIN = 9;
const int BTN_RESET = 2;
const int LED_ALERT = 13;

void setup() {
  pinMode(MQ2_DOUT, INPUT);
  pinMode(BTN_RESET, INPUT_PULLUP);
  pinMode(RELAY_FAN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_ALERT, OUTPUT);
}

void loop() {
  int gasVal = analogRead(MQ2_AOUT);
  if (gasVal > 450) {
    digitalWrite(RELAY_FAN, HIGH);
    tone(BUZZER_PIN, 2000);
    digitalWrite(LED_ALERT, HIGH);
  } else if (digitalRead(BTN_RESET) == LOW) {
    digitalWrite(RELAY_FAN, LOW);
    noTone(BUZZER_PIN);
    digitalWrite(LED_ALERT, LOW);
  }
}`,
  },
  {
    id: 'esp32-ultrasonic-tank',
    title: 'ESP32 Sensor Ultrasonik HC-SR04 + Pump Relay + BME280',
    code: `#include <WiFi.h>
#include <Wire.h>
#include <Adafruit_BME280.h>

#define TRIG_PIN 18
#define ECHO_PIN 19
#define RELAY_PUMP 25
#define SOIL_ADC 34

Adafruit_BME280 bme;

void setup() {
  Wire.begin(21, 22);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(RELAY_PUMP, OUTPUT);
  bme.begin(0x76);
}

void loop() {
  int moisture = analogRead(SOIL_ADC);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  if (moisture < 1500) {
    digitalWrite(RELAY_PUMP, HIGH);
  } else {
    digitalWrite(RELAY_PUMP, LOW);
  }
}`,
  },
];
