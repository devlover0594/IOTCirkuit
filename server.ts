import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada panel Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getHttpStatusFromError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY')) {
    return { status: 400, message: msg };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Akses Gemini API ditolak atau API key tidak valid. Periksa Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Batas kuota Gemini API tercapai sementara. Coba beberapa saat lagi.',
    };
  }
  return { status: 500, message: msg || 'Terjadi kesalahan pada layanan AI server.' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.post('/api/ai/route-validate', async (req, res) => {
    try {
      const ai = getGeminiClient();
      const payload = req.body ?? {};

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: JSON.stringify(payload),
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          systemInstruction:
            'Anda adalah insinyur senior desain PCB & elektronika ESP32/Arduino. Analisis tata letak komponen, daftar pin (beserta koordinat X/Y mm), koneksi netlist, lebar jalur, mode 1-layer/2-layer, serta daftar konflik DRC. ' +
            'Tugas Anda: (1) Validasi aspek kelistrikan (level logika 3.3V vs 5V, beban arus Buck/Boost/Relay terhadap lebar jalur mm, kebutuhan resistor seri LED/MOSFET, kapasitor decoupling 100nF, dioda flyback, ground return, dan clearance lubang komponen). ' +
            '(2) Berikan saran penyempurnaan routing yang konkret dan aman secara fisik: pinReassignments (hanya ganti suggestedMcuPinId ke ID pin GPIO/ADC/PWM yang VALID milik MCU di input, hindari pin strapping/input-only untuk output), serta componentMoves (hanya ubah posisi/rotasi bila benar-benar mengurangi jalur bersilangan dan tetap berada dalam batas widthMm x heightMm dengan margin >= 4mm tanpa menabrak komponen lain). ' +
            'Jawab seluruh teks penjelasan dalam Bahasa Indonesia yang ringkas, teknis, dan jelas.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallStatus: {
                type: Type.STRING,
                enum: ['PASS', 'WARNING', 'CRITICAL'],
              },
              routingScore: {
                type: Type.INTEGER,
                description: 'Skor kualitas routing dan DFM 0 sampai 100',
              },
              summary: {
                type: Type.STRING,
                description: 'Ringkasan 1-2 kalimat hasil validasi dan potensi optimasi routing PCB.',
              },
              recommendedCopperMode: {
                type: Type.STRING,
                enum: ['1-layer', '2-layer'],
              },
              recommendedTraceWidthMm: {
                type: Type.NUMBER,
                description: 'Rekomendasi lebar jalur standar (0.4, 0.6, 0.8, atau 1.0)',
              },
              pinReassignments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    compUid: { type: Type.STRING },
                    compDesignator: { type: Type.STRING },
                    pinId: { type: Type.STRING },
                    suggestedMcuPinId: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['compUid', 'compDesignator', 'pinId', 'suggestedMcuPinId', 'reason'],
                },
              },
              componentMoves: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    uid: { type: Type.STRING },
                    designator: { type: Type.STRING },
                    newXMm: { type: Type.NUMBER },
                    newYMm: { type: Type.NUMBER },
                    newRotation: { type: Type.INTEGER },
                    reason: { type: Type.STRING },
                  },
                  required: ['uid', 'designator', 'newXMm', 'newYMm', 'newRotation', 'reason'],
                },
              },
              validationIssues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    severity: {
                      type: Type.STRING,
                      enum: ['critical', 'warning', 'info'],
                    },
                    title: { type: Type.STRING },
                    component: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    fixHint: { type: Type.STRING },
                  },
                  required: ['severity', 'title', 'component', 'detail', 'fixHint'],
                },
              },
              recommendedParts: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    defId: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['defId', 'reason'],
                },
              },
            },
            required: [
              'overallStatus',
              'routingScore',
              'summary',
              'recommendedCopperMode',
              'recommendedTraceWidthMm',
              'pinReassignments',
              'componentMoves',
              'validationIssues',
              'recommendedParts',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = getHttpStatusFromError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/simulate', async (req, res) => {
    try {
      const ai = getGeminiClient();
      const payload = req.body ?? {};

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: JSON.stringify(payload),
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          systemInstruction:
            'Anda adalah simulator rangkaian elektronika & analisis daya AI untuk papan PCB ESP32/Arduino. ' +
            'Berdasarkan skema komponen yang terpasang, koneksi netlist (+5V, +3V3, GND, I2C, Signal, Buck/Boost/Charger), serta skenario tegangan suplai (supplyVoltageV, loadActive, buttonPressed, reversePolarityTest), simulasikan perilaku rangkaian SAAT SEMUA KOMPONEN TERPASANG DAN DIALIRI TEGANGAN. ' +
            'Hitung estimasi realistis tegangan tiap rel, arus total (mA), daya total (W), kenaikan suhu (°C) pada regulator/MCU/relay/buck-boost, status operasional tiap komponen (active, glow, energized, warning, fault, off), urutan power-up (0ms..250ms), serta bahaya seperti overvoltage (misal 12V masuk langsung ke pin 5V tanpa Buck/LM7805), LED tanpa resistor pembatas arus, atau pin I2C tanpa pull-up/GND terputus. ' +
            'Jawab sepenuhnya dalam Bahasa Indonesia yang akurat dan praktis.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verdict: {
                type: Type.STRING,
                enum: ['AMAN', 'PERINGATAN', 'BAHAYA'],
              },
              summary: { type: Type.STRING },
              totalCurrentMa: { type: Type.NUMBER },
              totalPowerWatts: { type: Type.NUMBER },
              estimatedMaxTempC: { type: Type.NUMBER },
              rails: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    nominalV: { type: Type.NUMBER },
                    simulatedV: { type: Type.NUMBER },
                    loadMa: { type: Type.NUMBER },
                    status: {
                      type: Type.STRING,
                      enum: ['STABIL', 'DROP', 'OVERVOLTAGE', 'TERPUTUS'],
                    },
                    note: { type: Type.STRING },
                  },
                  required: ['name', 'nominalV', 'simulatedV', 'loadMa', 'status', 'note'],
                },
              },
              componentStates: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    designator: { type: Type.STRING },
                    status: { type: Type.STRING },
                    operatingV: { type: Type.NUMBER },
                    currentMa: { type: Type.NUMBER },
                    powerMw: { type: Type.NUMBER },
                    tempC: { type: Type.NUMBER },
                    behavior: { type: Type.STRING },
                    visualState: {
                      type: Type.STRING,
                      enum: ['active', 'glow', 'energized', 'warning', 'fault', 'off'],
                    },
                  },
                  required: [
                    'designator',
                    'status',
                    'operatingV',
                    'currentMa',
                    'powerMw',
                    'tempC',
                    'behavior',
                    'visualState',
                  ],
                },
              },
              powerSequence: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    timeMs: { type: Type.NUMBER },
                    event: { type: Type.STRING },
                    detail: { type: Type.STRING },
                  },
                  required: ['timeMs', 'event', 'detail'],
                },
              },
              protectionWarnings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    severity: {
                      type: Type.STRING,
                      enum: ['critical', 'warning', 'info'],
                    },
                    title: { type: Type.STRING },
                    component: { type: Type.STRING },
                    recommendation: { type: Type.STRING },
                  },
                  required: ['severity', 'title', 'component', 'recommendation'],
                },
              },
            },
            required: [
              'verdict',
              'summary',
              'totalCurrentMa',
              'totalPowerWatts',
              'estimatedMaxTempC',
              'rails',
              'componentStates',
              'powerSequence',
              'protectionWarnings',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      const { status, message } = getHttpStatusFromError(err);
      res.status(status).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/')) {
        return next();
      }
      try {
        const htmlPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(htmlPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TraceForge PCB server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
