import React from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Eye,
  Flame,
  Loader2,
  Play,
  ShieldAlert,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  AiRouteValidationResult,
  AiSimulationResult,
  BoardConfig,
  RoutedBoard,
  SimulationScenario,
} from '../types/pcb';
import { runDeterministicPowerAudit } from '../utils/aiSimulator';

interface AiSimPanelProps {
  routed: RoutedBoard;
  config: BoardConfig;
  scenario: SimulationScenario;
  onChangeScenario: (patch: Partial<SimulationScenario>) => void;
  aiSimResult: AiSimulationResult | null;
  aiRouteResult: AiRouteValidationResult | null;
  isSimulating: boolean;
  isValidatingRoute: boolean;
  aiError: string | null;
  onRunSimulation: () => void;
  onRunRouteValidation: () => void;
  onApplyAiRouting: () => void;
  onPreviewOnBoard: () => void;
}

const SUPPLY_PRESETS = [
  { label: '3.7V Li-Ion', v: 3.7 },
  { label: '5.0V USB/PSU', v: 5.0 },
  { label: '9.0V Adaptor', v: 9.0 },
  { label: '12.0V Aki/PSU', v: 12.0 },
];

export const AiSimPanel: React.FC<AiSimPanelProps> = ({
  routed,
  config,
  scenario,
  onChangeScenario,
  aiSimResult,
  aiRouteResult,
  isSimulating,
  isValidatingRoute,
  aiError,
  onRunSimulation,
  onRunRouteValidation,
  onApplyAiRouting,
  onPreviewOnBoard,
}) => {
  const localAudit = React.useMemo(
    () => runDeterministicPowerAudit(routed, config, scenario),
    [routed, config, scenario]
  );

  const previewStates = React.useMemo(
    () => Object.values(localAudit.componentPreview),
    [localAudit]
  );

  const displayRails = aiSimResult?.rails ?? localAudit.rails;
  const displayCompStates = aiSimResult?.componentStates ?? previewStates;
  const totalMa = aiSimResult?.totalCurrentMa ?? localAudit.estimatedCurrentMa;
  const totalWatts =
    aiSimResult?.totalPowerWatts ??
    Number(((scenario.supplyVoltageV * localAudit.estimatedCurrentMa) / 1000).toFixed(2));
  const maxTemp =
    aiSimResult?.estimatedMaxTempC ??
    Math.max(scenario.ambientTempC, ...previewStates.map((c) => c.tempC));

  const verdict =
    aiSimResult?.verdict ??
    (localAudit.findings.some((f) => f.severity === 'critical')
      ? 'BAHAYA'
      : localAudit.findings.some((f) => f.severity === 'warning')
      ? 'PERINGATAN'
      : 'AMAN');

  return (
    <div className="flex flex-col h-full bg-[#090C12] overflow-y-auto">
      {/* Top Simulation Control Header */}
      <div className="p-4 border-b border-slate-800 bg-[#0D1119] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            Simulasi Tegangan Rangkaian & Penyempurnaan AI Routing
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Uji perilaku papan saat semua komponen terpasang dan dialiri tegangan, serta optimasi rute dengan Gemini AI.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onPreviewOnBoard}
            disabled={routed.placed.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5 text-cyan-300" />
            Animasi Arus di PCB
          </button>
          <button
            onClick={onRunRouteValidation}
            disabled={isValidatingRoute || routed.placed.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/50 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {isValidatingRoute ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {isValidatingRoute ? 'Menganalisis AI...' : 'AI Routing & Validasi'}
          </button>
          <button
            onClick={onRunSimulation}
            disabled={isSimulating || routed.placed.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {isSimulating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            {isSimulating ? 'Mensimulasi Tegangan...' : 'Jalankan Simulasi AI'}
          </button>
        </div>
      </div>

      {/* Scenario Controls Bar */}
      <div className="px-4 py-3 border-b border-slate-800/80 bg-[#0B0F17] flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-400">Sumber Tegangan:</span>
          <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-md p-0.5">
            {SUPPLY_PRESETS.map((sp) => (
              <button
                key={sp.v}
                onClick={() => onChangeScenario({ supplyVoltageV: sp.v })}
                className={`px-2.5 py-1 text-xs font-mono-tabular rounded transition-colors whitespace-nowrap ${
                  Math.abs(scenario.supplyVoltageV - sp.v) < 0.05
                    ? 'bg-amber-500/20 text-amber-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={scenario.loadActive}
            onChange={(e) => onChangeScenario({ loadActive: e.target.checked })}
            className="rounded border-slate-700 bg-slate-900 text-cyan-500"
          />
          Beban Relay/LED/Motor Aktif
        </label>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={scenario.buttonPressed}
            onChange={(e) => onChangeScenario({ buttonPressed: e.target.checked })}
            className="rounded border-slate-700 bg-slate-900 text-cyan-500"
          />
          Tombol Input Ditekan
        </label>

        <label className="inline-flex items-center gap-2 text-xs text-rose-300 cursor-pointer">
          <input
            type="checkbox"
            checked={scenario.reversePolarityTest}
            onChange={(e) => onChangeScenario({ reversePolarityTest: e.target.checked })}
            className="rounded border-slate-700 bg-slate-900 text-rose-500"
          />
          Uji Polaritas Terbalik
        </label>
      </div>

      {/* Error Alert if API fails */}
      {aiError && (
        <div className="mx-4 mt-4 p-3 rounded-md bg-rose-950/50 border border-rose-500/50 flex items-start gap-2.5 text-xs text-rose-200">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-rose-300">Layanan AI Server Mengembalikan Error</div>
            <div className="mt-0.5 text-rose-200/90">{aiError}</div>
          </div>
        </div>
      )}

      {routed.placed.length === 0 ? (
        <div className="p-10 text-center text-xs text-slate-500">
          Papan PCB masih kosong. Tambahkan komponen atau pilih template proyek untuk mulai simulasi tegangan.
        </div>
      ) : (
        <div className="p-4 space-y-5">
          {/* Telemetry KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div
              className={`p-3 rounded-lg border ${
                verdict === 'BAHAYA'
                  ? 'bg-rose-950/30 border-rose-500/40'
                  : verdict === 'PERINGATAN'
                  ? 'bg-amber-950/30 border-amber-500/40'
                  : 'bg-emerald-950/25 border-emerald-500/40'
              }`}
            >
              <div className="text-[11px] text-slate-400">Status Saat Dialiri Listrik</div>
              <div
                className={`text-base font-bold font-mono-tabular mt-1 flex items-center gap-1.5 ${
                  verdict === 'BAHAYA'
                    ? 'text-rose-300'
                    : verdict === 'PERINGATAN'
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {verdict === 'AMAN' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                {verdict}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {aiSimResult ? 'Terverifikasi Gemini AI' : 'Audit Kelistrikan Lokal'}
              </div>
            </div>

            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-[11px] text-slate-400">Konsumsi Arus Total</div>
              <div className="text-base font-bold font-mono-tabular text-cyan-300 mt-1 flex items-center gap-1.5">
                <Activity className="w-4 h-4" />
                {totalMa} mA
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Suplai uji {scenario.supplyVoltageV.toFixed(1)}V DC
              </div>
            </div>

            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-[11px] text-slate-400">Total Daya Rangkaian</div>
              <div className="text-base font-bold font-mono-tabular text-amber-300 mt-1 flex items-center gap-1.5">
                <Zap className="w-4 h-4" />
                {totalWatts} W
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {routed.placed.length} komponen terpasang
              </div>
            </div>

            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-[11px] text-slate-400">Estimasi Suhu Puncak</div>
              <div
                className={`text-base font-bold font-mono-tabular mt-1 flex items-center gap-1.5 ${
                  maxTemp >= 75
                    ? 'text-rose-300'
                    : maxTemp >= 55
                    ? 'text-amber-300'
                    : 'text-slate-100'
                }`}
              >
                <Flame className="w-4 h-4" />
                {maxTemp.toFixed(1)} °C
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Ambient {scenario.ambientTempC} °C
              </div>
            </div>
          </div>

          {aiSimResult?.summary && (
            <div className="p-3.5 rounded-lg border border-cyan-500/30 bg-cyan-950/20 text-xs text-slate-200 leading-relaxed">
              <span className="font-semibold text-cyan-300 mr-1.5">Ringkasan Simulasi AI:</span>
              {aiSimResult.summary}
            </div>
          )}

          {/* Voltage Rails Section */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Distribusi Tegangan Rel PCB
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {displayRails.map((rail) => (
                <div
                  key={rail.name}
                  className="p-3 rounded-lg border border-slate-800 bg-slate-900/60 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{rail.name}</span>
                    <span
                      className={`text-[11px] font-mono-tabular font-semibold ${
                        rail.status === 'STABIL'
                          ? 'text-emerald-400'
                          : rail.status === 'DROP'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {rail.status}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between font-mono-tabular">
                    <span className="text-lg font-bold text-cyan-300">
                      {rail.simulatedV.toFixed(2)}V
                    </span>
                    <span className="text-xs text-slate-400">
                      Target {rail.nominalV.toFixed(1)}V · {rail.loadMa} mA
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">{rail.note}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Per-Component Operating Table */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Respons Setiap Komponen Saat Dialiri Tegangan
            </h3>
            <div className="overflow-x-auto border border-slate-800 rounded-lg bg-[#0D1119]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 bg-slate-900/70">
                    <th className="py-2.5 px-3 font-medium">Komponen</th>
                    <th className="py-2.5 px-3 font-medium">Tegangan</th>
                    <th className="py-2.5 px-3 font-medium">Arus</th>
                    <th className="py-2.5 px-3 font-medium">Daya</th>
                    <th className="py-2.5 px-3 font-medium">Suhu</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium">Perilaku Rangkaian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {displayCompStates.map((st) => (
                    <tr key={st.designator} className="hover:bg-slate-900/40">
                      <td className="py-2 px-3 font-mono-tabular font-semibold text-cyan-300">
                        {st.designator}
                      </td>
                      <td className="py-2 px-3 font-mono-tabular text-slate-200">
                        {st.operatingV.toFixed(2)} V
                      </td>
                      <td className="py-2 px-3 font-mono-tabular text-slate-200">
                        {st.currentMa} mA
                      </td>
                      <td className="py-2 px-3 font-mono-tabular text-slate-300">
                        {st.powerMw} mW
                      </td>
                      <td className="py-2 px-3 font-mono-tabular text-slate-300">
                        {st.tempC.toFixed(1)} °C
                      </td>
                      <td
                        className={`py-2 px-3 font-mono-tabular font-semibold ${
                          st.visualState === 'fault'
                            ? 'text-rose-400'
                            : st.visualState === 'warning'
                            ? 'text-amber-400'
                            : st.visualState === 'glow' || st.visualState === 'energized'
                            ? 'text-emerald-400'
                            : 'text-sky-300'
                        }`}
                      >
                        {st.status}
                      </td>
                      <td className="py-2 px-3 text-slate-300">{st.behavior}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Power-up Sequence & Protection Warnings */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-lg border border-slate-800 bg-[#0D1119] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                  Urutan Power-Up & Transien
                </h3>
              </div>
              {aiSimResult?.powerSequence && aiSimResult.powerSequence.length > 0 ? (
                <div className="space-y-2">
                  {aiSimResult.powerSequence.map((step, i) => (
                    <div key={i} className="flex items-start gap-2.5 text-xs">
                      <span className="font-mono-tabular text-[11px] text-cyan-300 w-14 shrink-0">
                        t={step.timeMs}ms
                      </span>
                      <div>
                        <div className="font-medium text-slate-100">{step.event}</div>
                        <div className="text-[11px] text-slate-400">{step.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Klik "Jalankan Simulasi AI" untuk mendapatkan timeline transien power-up dan analisis termal mendalam.
                </p>
              )}
            </div>

            <div className="p-3.5 rounded-lg border border-slate-800 bg-[#0D1119] space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                Validasi Proteksi & Catatan Kelistrikan
              </h3>
              {(aiSimResult?.protectionWarnings ?? []).length > 0 ? (
                <div className="space-y-2">
                  {aiSimResult!.protectionWarnings.map((w, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded border text-xs ${
                        w.severity === 'critical'
                          ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                          : w.severity === 'warning'
                          ? 'bg-amber-950/25 border-amber-500/40 text-amber-200'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      <div className="font-semibold">
                        [{w.component}] {w.title}
                      </div>
                      <div className="text-[11px] opacity-90 mt-0.5">{w.recommendation}</div>
                    </div>
                  ))}
                </div>
              ) : localAudit.findings.length > 0 ? (
                <div className="space-y-2">
                  {localAudit.findings.map((f, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded border text-xs ${
                        f.severity === 'critical'
                          ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                          : f.severity === 'warning'
                          ? 'bg-amber-950/25 border-amber-500/40 text-amber-200'
                          : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      <div className="font-semibold">
                        [{f.component}] {f.title}
                      </div>
                      <div className="text-[11px] opacity-90 mt-0.5">{f.detail}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-emerald-400">
                  Tidak ada temuan bahaya kelistrikan pada audit awal.
                </p>
              )}
            </div>
          </div>

          {/* AI Routing & Validation Section */}
          <div className="p-4 rounded-lg border border-indigo-500/35 bg-[#0D1119] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Hasil Penyempurnaan AI Routing & Validasi PCB
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Gemini mengevaluasi posisi komponen, pemetaan pin GPIO, lebar jalur, serta konflik DRC.
                </p>
              </div>
              {aiRouteResult && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono-tabular text-slate-200">
                    Skor: <strong className="text-indigo-300">{aiRouteResult.routingScore}/100</strong>
                  </span>
                  <button
                    onClick={onApplyAiRouting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-indigo-500 hover:bg-indigo-400 text-slate-950 transition-colors whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Terapkan Optimasi Routing AI
                  </button>
                </div>
              )}
            </div>

            {aiRouteResult ? (
              <div className="space-y-3">
                <div className="p-3 rounded bg-slate-900/80 border border-slate-800 text-xs text-slate-200">
                  <div>{aiRouteResult.summary}</div>
                  <div className="mt-1.5 text-[11px] font-mono-tabular text-slate-400">
                    Rekomendasi Layer: {aiRouteResult.recommendedCopperMode} · Lebar Jalur:{' '}
                    {aiRouteResult.recommendedTraceWidthMm}mm · Pin Re-map:{' '}
                    {aiRouteResult.pinReassignments.length} · Pindah Komponen:{' '}
                    {aiRouteResult.componentMoves.length}
                  </div>
                </div>

                {aiRouteResult.validationIssues.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {aiRouteResult.validationIssues.map((iss, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded border border-slate-800 bg-slate-900/50 text-xs space-y-1"
                      >
                        <div className="font-semibold text-slate-100">
                          <span
                            className={`mr-1.5 font-mono-tabular ${
                              iss.severity === 'critical'
                                ? 'text-rose-400'
                                : iss.severity === 'warning'
                                ? 'text-amber-300'
                                : 'text-cyan-300'
                            }`}
                          >
                            [{iss.severity.toUpperCase()}]
                          </span>
                          {iss.title} ({iss.component})
                        </div>
                        <div className="text-[11px] text-slate-400">{iss.detail}</div>
                        <div className="text-[11px] text-emerald-300">Solusi: {iss.fixHint}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Tekan tombol "AI Routing & Validasi" untuk menganalisis pinout, posisi optimal, dan validasi desain PCB sebelum dicetak.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
