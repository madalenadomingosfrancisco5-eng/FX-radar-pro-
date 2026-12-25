import { useState, useEffect, useRef, useCallback } from 'react';
import { ShieldCheck, AlertCircle, RefreshCcw, Trash2, TrendingUp } from 'lucide-react';
import { Candle, BacktestResult, runBacktest } from '../lib/indicators';
import { LiveSignalStats } from '../lib/types';
import { getSignalStats, clearSignalHistory } from '../lib/signalHistory';
import { RiskBanner } from './RiskBanner';

const BACKTEST_PAIRS = [
  { symbol: 'EUR/USD', label: 'EUR/USD' },
  { symbol: 'GBP/USD', label: 'GBP/USD' },
  { symbol: 'USD/JPY', label: 'USD/JPY' },
  { symbol: 'USD/CHF', label: 'USD/CHF' },
  { symbol: 'AUD/USD', label: 'AUD/USD' },
  { symbol: 'USD/CAD', label: 'USD/CAD' },
  { symbol: 'NZD/USD', label: 'NZD/USD' },
  { symbol: 'EUR/GBP', label: 'EUR/GBP' },
  { symbol: 'EUR/JPY', label: 'EUR/JPY' },
  { symbol: 'GBP/JPY', label: 'GBP/JPY' },
  { symbol: 'XAU/USD', label: 'XAU/USD — Ouro (futuros GC=F)' },
  { symbol: 'XAU/EUR', label: 'XAU/EUR — Ouro (futuros GC=F) / Euro' },
  { symbol: 'BTC/USD', label: 'BTC/USD — Bitcoin (Binance 24/7)' },
  { symbol: 'ETH/USD', label: 'ETH/USD — Ethereum (Binance 24/7)' },
  { symbol: 'SOL/USD', label: 'SOL/USD — Solana (Binance 24/7)' },
];

const BACKTEST_TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

function EquityCurveSvg({ points }: { points: Array<{ tradeIndex: number; equity: number }> }) {
  if (!points || points.length < 2) return null;
  const w = 640;
  const h = 150;
  const pad = 16;
  const vals = points.map(p => p.equity);
  const minVal = Math.min(...vals, 10000);
  const maxVal = Math.max(...vals, 10000);
  const span = Math.max(1, maxVal - minVal);
  const coords = points.map((p, idx) => {
    const x = pad + (idx / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.equity - minVal) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const baseY = h - pad - ((10000 - minVal) / span) * (h - pad * 2);
  const finalEquity = vals[vals.length - 1];
  const strokeColor = finalEquity >= 10000 ? '#10b981' : '#ef4444';

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-white flex items-center gap-1.5">
          <TrendingUp className="w-4 h-4 text-emerald-400" />
          Curva de Capital Real (Base $10.000, risco 1% / operação)
        </span>
        <span className={`font-mono font-bold ${finalEquity >= 10000 ? 'text-emerald-400' : 'text-red-400'}`}>
          Final: ${finalEquity.toFixed(2)} ({finalEquity >= 10000 ? '+' : ''}{(((finalEquity - 10000) / 10000) * 100).toFixed(2)}%)
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36 overflow-visible">
        <line x1={pad} y1={baseY} x2={w - pad} y2={baseY} stroke="#3f3f46" strokeDasharray="4 4" strokeWidth="1" />
        <polyline fill="none" stroke={strokeColor} strokeWidth="2.5" points={coords.join(' ')} />
      </svg>
    </div>
  );
}

export function BacktestView() {
  const [selectedPair, setSelectedPair] = useState('EUR/USD');
  const [selectedTimeframe, setSelectedTimeframe] = useState('H1');
  const [loading, setLoading] = useState(false);
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [liveStats, setLiveStats] = useState<LiveSignalStats | null>(null);
  const [sourceInfo, setSourceInfo] = useState<{ source: string; currentPrice: number; lastUpdated: string; isStale: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);

  const executeBacktest = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const myReqId = ++reqIdRef.current;

    setLoading(true);
    setError(null);
    setBacktest(null);
    setSourceInfo(null);
    setLiveStats(getSignalStats(selectedPair, selectedTimeframe));

    try {
      const res = await fetch(
        `/api/fx?pair=${encodeURIComponent(selectedPair)}&timeframe=${encodeURIComponent(selectedTimeframe)}`,
        { signal: controller.signal }
      );
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (myReqId !== reqIdRef.current) return;

      if (!res.ok || !data || data?.sourceUnavailable) {
        throw new Error(
          data?.detail
            ? `${data.error || 'Fonte indisponível'}: ${data.detail}`
            : data?.error || `Fonte indisponível (HTTP ${res.status})`
        );
      }
      const candles: Candle[] = data.allCandlesForBacktest || data.candles || [];
      if (candles.length < 100) {
        throw new Error(`Fonte indisponível: velas históricas reais insuficientes (${candles.length} recebidas, mínimo 100).`);
      }

      setSourceInfo({
        source: data.source || 'Fonte real de mercado',
        currentPrice: Number(data.currentPrice),
        lastUpdated: data.quoteTimestampIso || data.lastUpdated,
        isStale: Boolean(data.isStale),
      });

      const result = runBacktest(candles, selectedPair, selectedTimeframe);
      if (myReqId === reqIdRef.current) {
        setBacktest(result);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || myReqId !== reqIdRef.current) return;
      setBacktest(null);
      setSourceInfo(null);
      setError(err?.message || 'Fonte indisponível');
    } finally {
      if (myReqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [selectedPair, selectedTimeframe]);

  useEffect(() => {
    executeBacktest();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [executeBacktest]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <RiskBanner compact />

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            Backtest Honesto da Estratégia
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Executa as mesmas regras fixas (EMA 20/50/200, ADX, RSI, MACD, Bollinger, Price Action e SL/TP por ATR) apenas em velas reais fechadas, por ativo e tempo gráfico.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <select
            value={selectedPair}
            onChange={(e) => setSelectedPair(e.target.value)}
            className="bg-zinc-950 border border-zinc-800 text-white text-xs rounded-xl px-4 py-2.5 font-medium focus:outline-none focus:border-emerald-500"
          >
            {BACKTEST_PAIRS.map(p => (
              <option key={p.symbol} value={p.symbol}>{p.label}</option>
            ))}
          </select>

          <select
            value={selectedTimeframe}
            onChange={(e) => setSelectedTimeframe(e.target.value)}
            className="bg-zinc-950 border border-zinc-800 text-white text-xs rounded-xl px-3 py-2.5 font-mono font-bold focus:outline-none focus:border-emerald-500"
          >
            {BACKTEST_TIMEFRAMES.map(tf => (
              <option key={tf} value={tf}>{tf}</option>
            ))}
          </select>

          <button
            onClick={executeBacktest}
            disabled={loading}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <RefreshCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Recalcular
          </button>
        </div>
      </div>

      {sourceInfo && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300">
          <span>Fonte: <strong className="text-white">{sourceInfo.source}</strong></span>
          <span className="font-mono">Preço ref.: <strong className="text-emerald-400">{sourceInfo.currentPrice}</strong></span>
          <span className="text-zinc-400">
            Última cotação: <strong className="text-zinc-200 font-mono">{new Date(sourceInfo.lastUpdated).toLocaleString('pt-PT')}</strong>
          </span>
          {backtest?.evaluatedFromIso && backtest?.evaluatedToIso && (
            <span className="text-zinc-400 text-[11px]">
              Janela fechada: <strong className="text-zinc-200 font-mono">{new Date(backtest.evaluatedFromIso).toLocaleDateString('pt-PT')} – {new Date(backtest.evaluatedToIso).toLocaleDateString('pt-PT')}</strong>
            </span>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-950/50 border border-red-600/40 text-red-200 p-4 rounded-2xl flex items-center gap-3 text-xs">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
          <span><strong>Fonte indisponível:</strong> {error}</span>
        </div>
      )}

      {backtest && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-2">
              <span className="text-xs text-zinc-400 block">Total de Testes ({selectedTimeframe})</span>
              <span className="text-2xl font-black text-white">{backtest.totalTrades}</span>
              <div className="text-[10px] text-zinc-500">
                <strong className="text-emerald-400">{backtest.winCount} certos</strong> / <strong className="text-red-400">{backtest.lossCount} errados</strong>
              </div>
            </div>

            <div className={`border rounded-2xl p-5 space-y-2 ${backtest.hasEnoughSample ? 'bg-zinc-900 border-zinc-800' : 'bg-amber-950/35 border-amber-500/40'}`}>
              <span className="text-xs text-zinc-400 block">Confiança Histórica (Win Rate)</span>
              {backtest.hasEnoughSample ? (
                <>
                  <span className="text-2xl font-black text-emerald-400">{backtest.winRate}%</span>
                  <span className="text-[10px] text-zinc-500 block">Amostra suficiente (&ge;{backtest.minRequiredSample} testes reais)</span>
                </>
              ) : (
                <>
                  <span className="text-lg font-black text-amber-300 block">confiança desconhecida</span>
                  <span className="text-[10px] text-amber-200/90 block">
                    Amostra insuficiente: {backtest.totalTrades} testes (mínimo {backtest.minRequiredSample})
                  </span>
                </>
              )}
            </div>

            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-2">
              <span className="text-xs text-zinc-400 block">Drawdown Máximo</span>
              <span className="text-2xl font-black text-red-400">-{backtest.maxDrawdownPct}%</span>
              <span className="text-[10px] text-zinc-500 font-mono">
                Média G/P: +{backtest.avgWinPips} / -{backtest.avgLossPips} {backtest.unitLabel}
              </span>
            </div>

            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-2">
              <span className="text-xs text-zinc-400 block">Fator de Lucro & Expectativa</span>
              <span className="text-2xl font-black text-white">{backtest.profitFactor}</span>
              <span className={`text-[10px] font-mono block ${backtest.expectancyR >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                Expectativa: {backtest.expectancyR >= 0 ? '+' : ''}{backtest.expectancyR}R / operação
              </span>
            </div>
          </div>

          <EquityCurveSvg points={backtest.equityCurve} />
        </>
      )}

      {/* Separate Live Signal Ledger */}
      {liveStats && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Registo Ao Vivo Separado ({selectedPair} • {selectedTimeframe})
              </h3>
              <p className="text-[11px] text-zinc-400">
                Acertos e erros reais deste ativo e tempo gráfico guardados neste navegador (1m nunca se mistura com outros tempos).
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono text-zinc-300">
                {liveStats.hasEnoughSample
                  ? `${liveStats.winRatePct}% (${liveStats.wins}✓ / ${liveStats.losses}✗)`
                  : `confiança desconhecida (${liveStats.wins}✓ / ${liveStats.losses}✗ / ${liveStats.pending} pendentes)`}
              </span>
              {(liveStats.sampleSize > 0 || liveStats.pending > 0) && (
                <button
                  onClick={() => {
                    clearSignalHistory(selectedPair, selectedTimeframe);
                    setLiveStats(getSignalStats(selectedPair, selectedTimeframe));
                  }}
                  className="text-[11px] bg-zinc-800 hover:bg-red-950/60 border border-zinc-700 hover:border-red-500/40 text-zinc-300 hover:text-red-300 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpar
                </button>
              )}
            </div>
          </div>

          {liveStats.recentRecords.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400">
                    <th className="pb-2">Entrada</th>
                    <th className="pb-2">Direção</th>
                    <th className="pb-2">Preço</th>
                    <th className="pb-2">SL / TP1</th>
                    <th className="pb-2">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 font-mono">
                  {liveStats.recentRecords.map(r => (
                    <tr key={r.id}>
                      <td className="py-2 text-zinc-300 text-[11px]">{new Date(r.entryTimestampIso).toLocaleString('pt-PT')}</td>
                      <td className="py-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${r.direction === 'COMPRA' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
                          {r.direction}
                        </span>
                      </td>
                      <td className="py-2 text-zinc-200">{r.entryPrice}</td>
                      <td className="py-2 text-zinc-400 text-[11px]">{r.stopLoss} / {r.tp1}</td>
                      <td className="py-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          r.status === 'GANHO'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : r.status === 'PERDA'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}>
                          {r.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Ainda não existem sinais ao vivo registados para {selectedPair} • {selectedTimeframe}.</p>
          )}
        </div>
      )}

      {backtest && backtest.trades.length > 0 && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl space-y-4">
          <h3 className="text-sm font-semibold text-white">Registo de Operações do Backtest ({backtest.trades.length} mais recentes)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400">
                  <th className="pb-3">Tipo</th>
                  <th className="pb-3">Preço Entrada</th>
                  <th className="pb-3">Preço Saída</th>
                  <th className="pb-3">Resultado ({backtest.unitLabel})</th>
                  <th className="pb-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 font-mono">
                {backtest.trades.map((t, idx) => (
                  <tr key={idx} className="hover:bg-zinc-950/50">
                    <td className="py-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        t.type === 'COMPRA' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'
                      }`}>
                        {t.type}
                      </span>
                    </td>
                    <td className="py-3 text-zinc-300">{t.entryPrice}</td>
                    <td className="py-3 text-zinc-300">{t.exitPrice}</td>
                    <td className={`py-3 font-bold ${t.resultPips >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {t.resultPips >= 0 ? `+${t.resultPips}` : t.resultPips} {backtest.unitLabel}
                    </td>
                    <td className="py-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        t.status === 'GANHO' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
                      }`}>
                        {t.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-xs text-zinc-400 space-y-1">
        <strong className="text-zinc-200">Nota Legal Importante:</strong> Resultados passados não garantem resultados futuros. O backtest não inclui spread de corretora, comissões nem derrapagem (slippage).
      </div>
    </div>
  );
}
