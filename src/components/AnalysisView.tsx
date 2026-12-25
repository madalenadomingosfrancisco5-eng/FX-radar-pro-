import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  Calculator,
  TrendingUp,
  TrendingDown,
  Minus,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Clock,
  Upload,
  X,
  Layers,
  Globe,
  Timer,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Camera,
} from 'lucide-react';
import {
  Candle,
  AnalysisReport,
  IndicatorResult,
  TimeframeBiasSummary,
  analyzeMarket,
  computeIndicators,
  filterClosedCandles,
  summarizeTimeframeBias,
} from '../lib/indicators';
import { LiveSignalStats, DataQualityInfo } from '../lib/types';
import { recordSignalIfNew, settlePendingSignals, getSignalStats } from '../lib/signalHistory';
import { Chart } from './Chart';
import { RiskBanner } from './RiskBanner';
import { playSound } from '../lib/sound';
import {
  CountryTimezone,
  formatTimeInZone,
  formatCountdownMs,
  formatMarketReopenMessage,
  getDynamicOffsetLabel,
  getMarketStatus,
  getTradingSessionsStatus,
  isCryptoPair,
} from '../lib/timezone';
import { LiveCameraModal } from './LiveCameraModal';

const PAIRS = [
  { symbol: 'EUR/USD', name: 'Euro / Dólar Americano', category: 'Major', bestSessionLocalStart: 8, bestSessionLocalEnd: 17 },
  { symbol: 'GBP/USD', name: 'Libra Esterlina / Dólar', category: 'Major', bestSessionLocalStart: 8, bestSessionLocalEnd: 16 },
  { symbol: 'USD/JPY', name: 'Dólar / Iene Japonês', category: 'Major', bestSessionLocalStart: 12, bestSessionLocalEnd: 21 },
  { symbol: 'USD/CHF', name: 'Dólar / Franco Suíço', category: 'Major', bestSessionLocalStart: 8, bestSessionLocalEnd: 16 },
  { symbol: 'AUD/USD', name: 'Dólar Australiano / Dólar', category: 'Commodity', bestSessionLocalStart: 23, bestSessionLocalEnd: 7 },
  { symbol: 'USD/CAD', name: 'Dólar / Dólar Canadense', category: 'Commodity', bestSessionLocalStart: 13, bestSessionLocalEnd: 21 },
  { symbol: 'NZD/USD', name: 'Dólar Neozelandês / Dólar', category: 'Commodity', bestSessionLocalStart: 22, bestSessionLocalEnd: 6 },
  { symbol: 'EUR/GBP', name: 'Euro / Libra Esterlina', category: 'Cross', bestSessionLocalStart: 8, bestSessionLocalEnd: 16 },
  { symbol: 'EUR/JPY', name: 'Euro / Iene Japonês', category: 'Cross', bestSessionLocalStart: 8, bestSessionLocalEnd: 15 },
  { symbol: 'GBP/JPY', name: 'Libra / Iene Japonês', category: 'Cross', bestSessionLocalStart: 8, bestSessionLocalEnd: 16 },
  { symbol: 'XAU/USD', name: 'Ouro (futuros GC=F) / USD', category: 'Metal', bestSessionLocalStart: 8, bestSessionLocalEnd: 17 },
  { symbol: 'XAU/EUR', name: 'Ouro (futuros GC=F) / Euro', category: 'Metal', bestSessionLocalStart: 8, bestSessionLocalEnd: 17 },
  { symbol: 'BTC/USD', name: 'Bitcoin / Dólar (Binance 24/7)', category: 'Crypto', bestSessionLocalStart: 0, bestSessionLocalEnd: 24 },
  { symbol: 'ETH/USD', name: 'Ethereum / Dólar (Binance 24/7)', category: 'Crypto', bestSessionLocalStart: 0, bestSessionLocalEnd: 24 },
  { symbol: 'SOL/USD', name: 'Solana / Dólar (Binance 24/7)', category: 'Crypto', bestSessionLocalStart: 0, bestSessionLocalEnd: 24 },
];

const PAIR_CATEGORIES = ['Todos', 'Crypto', 'Major', 'Metal', 'Cross', 'Commodity'] as const;

const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

const TIMEFRAME_MS: Record<string, number> = {
  'M1': 60 * 1000,
  'M5': 5 * 60 * 1000,
  'M15': 15 * 60 * 1000,
  'M30': 30 * 60 * 1000,
  'H1': 60 * 60 * 1000,
  'H4': 4 * 60 * 60 * 1000,
  'D1': 24 * 60 * 60 * 1000,
};

interface MarketSourceInfo {
  source: string;
  currentPrice: number;
  quoteTimestamp: number;
  quoteTimestampIso: string;
  lastUpdated: string;
  dataAgeSeconds: number;
  isStale: boolean;
  formula?: string | null;
  marketNote?: string | null;
  dataQuality?: DataQualityInfo | null;
}

interface RadarRow {
  pair: string;
  price: number | null;
  source: string;
  ageSec: number;
  isStale: boolean;
  isClosed: boolean;
  decision: 'COMPRA' | 'VENDA' | 'AGUARDAR' | 'SEM SINAL' | 'ERRO';
  bias: string;
  score: number | null;
  confidenceLabel: string;
  setupType?: string;
  note: string | null;
}

interface AnalysisViewProps {
  soundEnabled: boolean;
  selectedCountry: CountryTimezone;
}

function formatAgeLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ${seconds % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatPriceByPair(price: number, pair: string): string {
  const decimals = pair.includes('JPY') || pair.includes('XAU') || isCryptoPair(pair) ? 2 : 5;
  return Number.isFinite(price) ? price.toFixed(decimals) : '—';
}

function getDefaultStopDistance(pair: string): number {
  if (pair.includes('BTC')) return 300;
  if (pair.includes('ETH')) return 50;
  if (pair.includes('SOL')) return 5;
  if (pair.includes('XAU')) return 30;
  return 25;
}

async function parseJsonSafely(res: Response): Promise<any> {
  const raw = await res.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function AnalysisView({ soundEnabled, selectedCountry }: AnalysisViewProps) {
  const [selectedPair, setSelectedPair] = useState('EUR/USD');
  const [selectedTimeframe, setSelectedTimeframe] = useState('H1');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceInfo, setSourceInfo] = useState<MarketSourceInfo | null>(null);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [indicators, setIndicators] = useState<IndicatorResult | null>(null);
  const [report, setReport] = useState<AnalysisReport | null>(null);

  // Screenshot and Live Camera states
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [aiAnalysisResult, setAiAnalysisResult] = useState<any | null>(null);
  const [aiWarning, setAiWarning] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [isLiveCameraOpen, setIsLiveCameraOpen] = useState(false);

  // Expandable report section
  const [isReportExpanded, setIsReportExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  // Live clock & countdown
  const [nowTime, setNowTime] = useState<Date>(new Date());
  const [nextCandleTime, setNextCandleTime] = useState<number>(Date.now() + 3600000);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [liveStats, setLiveStats] = useState<LiveSignalStats | null>(null);
  const [radarRows, setRadarRows] = useState<RadarRow[]>([]);
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarScope, setRadarScope] = useState<'core' | 'all'>('core');

  // Risk calculator
  const [accountBalance, setAccountBalance] = useState(10000);
  const [riskPct, setRiskPct] = useState(1.0);
  const [stopPips, setStopPips] = useState(25);

  const prevBiasRef = useRef<string | null>(null);
  const prevMarketOpenRef = useRef<boolean | null>(null);
  const lastAutoBucketRef = useRef<number>(-1);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);
  const reqIdRef = useRef<number>(0);
  const radarAbortRef = useRef<AbortController | null>(null);
  const radarReqIdRef = useRef<number>(0);
  const aiReqIdRef = useRef<number>(0);
  const aiAbortRef = useRef<AbortController | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const prevAssetClassRef = useRef<string>('FX');
  const intervalMs = TIMEFRAME_MS[selectedTimeframe] || TIMEFRAME_MS['H1'];

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Close pair selector on outside click or Escape key
  useEffect(() => {
    if (!isDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isDropdownOpen]);

  // Reset stop distance to a sensible default when changing asset class (BTC / ETH / SOL / XAU / FX)
  useEffect(() => {
    const assetClass = selectedPair.includes('BTC')
      ? 'BTC'
      : selectedPair.includes('ETH')
      ? 'ETH'
      : selectedPair.includes('SOL')
      ? 'SOL'
      : selectedPair.includes('XAU')
      ? 'XAU'
      : 'FX';
    if (prevAssetClassRef.current !== assetClass) {
      setStopPips(getDefaultStopDistance(selectedPair));
      prevAssetClassRef.current = assetClass;
    }
  }, [selectedPair]);

  // Clean up pending requests and timers on unmount
  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      radarAbortRef.current?.abort();
      aiAbortRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const dynamicOffset = getDynamicOffsetLabel(nowTime, selectedCountry.timeZoneId);
  const marketStatus = getMarketStatus(nowTime, selectedPair);
  const tradingSessions = getTradingSessionsStatus(nowTime, selectedCountry.timeZoneId);

  const analyzeScreenshotFile = useCallback(async (file: File, previewDataUrl: string) => {
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const myAiReqId = ++aiReqIdRef.current;

    setAiLoading(true);
    setAiWarning(null);
    setAiAnalysisResult(null);

    try {
      const resAi = await fetch('/api/ai-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: previewDataUrl,
          mimeType: file.type || 'image/png',
          pair: selectedPair,
          timeframe: selectedTimeframe,
        }),
      });
      const aiData = await parseJsonSafely(resAi);
      if (myAiReqId !== aiReqIdRef.current) return;

      if (!resAi.ok || !aiData) {
        setAiAnalysisResult(null);
        setAiWarning(aiData?.error || 'Falha ao classificar/analisar imagem na IA.');
      } else if (aiData.isTradingChart === false) {
        setAiAnalysisResult(null);
        setAiWarning(aiData.message || 'Isto não parece ser um gráfico de trading');
      } else if (aiData.success && aiData.analysis) {
        setAiAnalysisResult(aiData.analysis);
        setAiWarning(null);
      } else {
        setAiWarning(aiData?.error || 'Resposta inesperada do analisador de imagem.');
      }
    } catch (aiErr: any) {
      if (aiErr?.name === 'AbortError' || myAiReqId !== aiReqIdRef.current) return;
      setAiAnalysisResult(null);
      setAiWarning(aiErr?.message || 'Erro de ligação ao classificador de imagem.');
    } finally {
      if (myAiReqId === aiReqIdRef.current) {
        setAiLoading(false);
      }
    }
  }, [selectedPair, selectedTimeframe]);

  const handleAnalyzeMarket = useCallback(async (isAuto = false) => {
    const requestKey = `${selectedPair}|${selectedTimeframe}`;
    // Skip only duplicate auto-refreshes for the exact same pair/timeframe already in flight
    if (isAuto && inFlightKeyRef.current === requestKey) return;

    // Abort any older in-flight request so rapid pair/TF switches never race or show stale data
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    inFlightKeyRef.current = requestKey;
    const myReqId = ++reqIdRef.current;

    if (!isAuto) setLoading(true);
    setError(null);

    try {
      const currentMarketStatus = getMarketStatus(new Date(), selectedPair);
      lastAutoBucketRef.current = Math.floor(Date.now() / intervalMs);
      const res = await fetch(
        `/api/fx?pair=${encodeURIComponent(selectedPair)}&timeframe=${encodeURIComponent(selectedTimeframe)}&withMtf=1`,
        { signal: controller.signal }
      );
      const data = await parseJsonSafely(res);
      if (myReqId !== reqIdRef.current) return;

      if (!res.ok || !data || data?.sourceUnavailable) {
        throw new Error(data?.detail ? `${data.error || 'Fonte indisponível'}: ${data.detail}` : (data?.error || 'Fonte indisponível'));
      }

      const fetchedCandles: Candle[] = Array.isArray(data.candles) ? data.candles : [];
      if (fetchedCandles.length < 30) {
        throw new Error('Fonte indisponível: dados reais insuficientes (mínimo 30 velas).');
      }

      const info: MarketSourceInfo = {
        source: data.source || 'Fonte real de mercado',
        currentPrice: Number(data.currentPrice),
        quoteTimestamp: Number(data.quoteTimestamp),
        quoteTimestampIso: data.quoteTimestampIso || data.lastUpdated,
        lastUpdated: data.lastUpdated || new Date().toISOString(),
        dataAgeSeconds: Number(data.dataAgeSeconds) || 0,
        isStale: Boolean(data.isStale) || Number(data.dataAgeSeconds) > 90,
        formula: data.formula || null,
        marketNote: data.marketNote || null,
        dataQuality: data.dataQuality || null,
      };
      setSourceInfo(info);
      setCandles(fetchedCandles);

      const ind = computeIndicators(fetchedCandles);
      setIndicators(ind);

      // Summarize real closed higher-timeframe candles returned by the server
      const mtfConfirmations: TimeframeBiasSummary[] = Array.isArray(data.higherTimeframes)
        ? data.higherTimeframes
            .filter((h: any) => Array.isArray(h?.candles) && h.candles.length >= 30 && typeof h?.timeframe === 'string')
            .map((h: any) => summarizeTimeframeBias(h.candles, h.timeframe))
            .filter((summary: TimeframeBiasSummary | null): summary is TimeframeBiasSummary => summary !== null)
        : [];

      const historicalPool: Candle[] = Array.isArray(data.allCandlesForBacktest) && data.allCandlesForBacktest.length > 0
        ? data.allCandlesForBacktest
        : fetchedCandles;

      // Always settle pending live signals for this exact pair + timeframe using real closed candles
      const closedForSettlement = filterClosedCandles(historicalPool, selectedTimeframe);
      settlePendingSignals(selectedPair, selectedTimeframe, closedForSettlement);

      // Strict rules: NEVER generate a signal when market is closed (Forex/Gold) OR data is older than 90s
      if (!currentMarketStatus.isOpen || info.isStale) {
        setReport(null);
        prevBiasRef.current = null;
        setLiveStats(getSignalStats(selectedPair, selectedTimeframe));
      } else {
        const rep = analyzeMarket(fetchedCandles, selectedPair, selectedTimeframe, mtfConfirmations, historicalPool);
        setReport(rep);

        // Record ONLY active non-expired real COMPRA/VENDA signals (1m kept strictly separate from other TFs)
        const expiresMs = new Date(rep.expiresAtIso).getTime();
        if (
          (rep.recommendation === 'COMPRA' || rep.recommendation === 'VENDA') &&
          Date.now() <= expiresMs
        ) {
          recordSignalIfNew({
            pair: selectedPair,
            timeframe: selectedTimeframe,
            direction: rep.recommendation,
            entryPrice: rep.levels.currentPrice,
            stopLoss: rep.levels.stopLoss,
            tp1: rep.levels.tp1,
            source: info.source,
            entryTimestampIso: rep.entryTimestampIso,
            expiresAtIso: rep.expiresAtIso,
            lastClosedCandleIso: rep.lastClosedCandleIso,
          });
        }
        setLiveStats(getSignalStats(selectedPair, selectedTimeframe));

        if (prevBiasRef.current && prevBiasRef.current !== rep.bias) {
          playSound('change', soundEnabledRef.current);
        } else if (
          !isAuto &&
          (rep.recommendation === 'COMPRA' || rep.recommendation === 'VENDA') &&
          rep.score >= 75
        ) {
          playSound('success', soundEnabledRef.current);
        }
        prevBiasRef.current = rep.bias;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || myReqId !== reqIdRef.current) return;
      // STRICT HONESTY: no fallback candles, no signal on failure
      setCandles([]);
      setIndicators(null);
      setReport(null);
      setSourceInfo(null);
      prevBiasRef.current = null;
      setError(err?.message || 'Fonte indisponível');
    } finally {
      if (myReqId === reqIdRef.current) {
        inFlightKeyRef.current = null;
        if (!isAuto) {
          setLoading(false);
        }
      }
    }
  }, [selectedPair, selectedTimeframe, intervalMs]);

  // Automatically enable minute-aligned updates when using 1m (user can still toggle it off)
  useEffect(() => {
    if (selectedTimeframe === 'M1') {
      setAutoRefresh(true);
    }
    lastAutoBucketRef.current = -1;
    prevBiasRef.current = null;
  }, [selectedTimeframe, selectedPair]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setNowTime(now);

      const currentMs = now.getTime();
      const currentBucket = Math.floor(currentMs / intervalMs);
      const msIntoBucket = currentMs - currentBucket * intervalMs;
      const nextCandle = (currentBucket + 1) * intervalMs;

      // Fire ONCE per newly closed candle, +2s after rollover (zero repeated requests inside the same minute)
      if (
        autoRefresh &&
        lastAutoBucketRef.current !== currentBucket &&
        msIntoBucket >= 2000 &&
        msIntoBucket < 15000
      ) {
        lastAutoBucketRef.current = currentBucket;
        handleAnalyzeMarket(true);
      }

      setNextCandleTime(nextCandle);
    }, 1000);

    return () => clearInterval(timer);
  }, [intervalMs, autoRefresh, handleAnalyzeMarket]);

  // Verify market open/close state every minute and auto-transition without page reload
  useEffect(() => {
    const checkTransition = () => {
      const status = getMarketStatus(new Date(), selectedPair);
      if (prevMarketOpenRef.current !== null && prevMarketOpenRef.current !== status.isOpen) {
        if (status.isOpen) {
          // Market just opened -> re-fetch real data and resume signals automatically
          handleAnalyzeMarket(false);
        } else {
          // Market just closed -> clear any active signal immediately
          setReport(null);
          prevBiasRef.current = null;
        }
      }
      prevMarketOpenRef.current = status.isOpen;
    };

    checkTransition();
    const minuteTimer = setInterval(checkTransition, 60 * 1000);
    return () => clearInterval(minuteTimer);
  }, [selectedPair, handleAnalyzeMarket]);

  useEffect(() => {
    prevMarketOpenRef.current = getMarketStatus(new Date(), selectedPair).isOpen;
    handleAnalyzeMarket(false);
  }, [selectedPair, selectedTimeframe, handleAnalyzeMarket]);

  const scanMainPairs = useCallback(async (overrideScope?: 'core' | 'all') => {
    const scope = overrideScope ?? radarScope;
    radarAbortRef.current?.abort();
    const controller = new AbortController();
    radarAbortRef.current = controller;
    const myRadarReqId = ++radarReqIdRef.current;

    setRadarLoading(true);
    const targetPairs =
      scope === 'all'
        ? PAIRS.map(p => p.symbol)
        : ['BTC/USD', 'ETH/USD', 'SOL/USD', 'EUR/USD', 'GBP/USD', 'XAU/USD'];
    const nowUnix = Math.floor(Date.now() / 1000);
    const results = await Promise.all(
      targetPairs.map(async (pairSymbol): Promise<RadarRow | null> => {
        const mkt = getMarketStatus(new Date(), pairSymbol);
        try {
          const res = await fetch(
            `/api/fx?pair=${encodeURIComponent(pairSymbol)}&timeframe=${encodeURIComponent(selectedTimeframe)}&withMtf=1`,
            { signal: controller.signal }
          );
          const data = await parseJsonSafely(res);
          if (!res.ok || !data || data?.sourceUnavailable) {
            return {
              pair: pairSymbol,
              price: null,
              source: 'Fonte indisponível',
              ageSec: 0,
              isStale: true,
              isClosed: !mkt.isOpen,
              decision: 'ERRO',
              bias: '—',
              score: null,
              confidenceLabel: '—',
              note: data?.detail || data?.error || 'Falha na fonte',
            };
          }
          const isStale = Boolean(data.isStale) || Number(data.dataAgeSeconds) > 90;
          if (!mkt.isOpen) {
            return {
              pair: pairSymbol,
              price: Number(data.currentPrice),
              source: data.source || 'Fonte real',
              ageSec: Number(data.dataAgeSeconds) || 0,
              isStale,
              isClosed: true,
              decision: 'SEM SINAL',
              bias: '—',
              score: null,
              confidenceLabel: '—',
              note: 'Mercado fechado',
            };
          }
          if (isStale) {
            return {
              pair: pairSymbol,
              price: Number(data.currentPrice),
              source: data.source || 'Fonte real',
              ageSec: Number(data.dataAgeSeconds) || 0,
              isStale: true,
              isClosed: false,
              decision: 'SEM SINAL',
              bias: '—',
              score: null,
              confidenceLabel: '—',
              note: `Atraso ${formatAgeLabel(Number(data.dataAgeSeconds) || 0)} (>90s)`,
            };
          }
          const mtf = Array.isArray(data.higherTimeframes)
            ? data.higherTimeframes
                .filter((h: any) => Array.isArray(h?.candles) && h.candles.length >= 30 && typeof h?.timeframe === 'string')
                .map((h: any) => summarizeTimeframeBias(h.candles, h.timeframe, nowUnix))
                .filter((s: TimeframeBiasSummary | null): s is TimeframeBiasSummary => s !== null)
            : [];
          const pool: Candle[] = Array.isArray(data.allCandlesForBacktest) && data.allCandlesForBacktest.length > 0
            ? data.allCandlesForBacktest
            : data.candles;
          const rep = analyzeMarket(data.candles, pairSymbol, selectedTimeframe, mtf, pool, nowUnix);
          return {
            pair: pairSymbol,
            price: Number(data.currentPrice),
            source: data.source || 'Fonte real',
            ageSec: Number(data.dataAgeSeconds) || 0,
            isStale: false,
            isClosed: false,
            decision: rep.recommendation,
            bias: rep.bias,
            score: rep.score,
            confidenceLabel: rep.historicalConfidence.label,
            setupType: rep.setupType,
            note: rep.failureReason,
          };
        } catch (err: any) {
          if (err?.name === 'AbortError') return null;
          return {
            pair: pairSymbol,
            price: null,
            source: 'Fonte indisponível',
            ageSec: 0,
            isStale: true,
            isClosed: !mkt.isOpen,
            decision: 'ERRO',
            bias: '—',
            score: null,
            confidenceLabel: '—',
            note: err?.message || 'Erro de rede',
          };
        }
      })
    );
    if (myRadarReqId !== radarReqIdRef.current) return;
    const rank = (d: RadarRow['decision']) =>
      d === 'COMPRA' || d === 'VENDA' ? 0 : d === 'AGUARDAR' ? 1 : d === 'SEM SINAL' ? 2 : 3;
    const sorted = results
      .filter((r): r is RadarRow => r !== null)
      .sort((a, b) => {
        const diff = rank(a.decision) - rank(b.decision);
        if (diff !== 0) return diff;
        return (b.score ?? -1) - (a.score ?? -1);
      });
    setRadarRows(sorted);
    setRadarLoading(false);
  }, [selectedTimeframe, radarScope]);

  // Clear outdated radar rows if the user switches timeframe while old scan was running
  useEffect(() => {
    radarAbortRef.current?.abort();
    radarReqIdRef.current += 1;
    setRadarLoading(false);
    setRadarRows([]);
  }, [selectedTimeframe]);

  const filteredPairs = PAIRS.filter(p => {
    const matchesCat = selectedCategory === 'Todos' || p.category === selectedCategory;
    const q = searchQuery.toLowerCase();
    const matchesSearch = !q || p.symbol.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  // Accurate real position sizing per asset class (with safe NaN / negative guards)
  const safeBalance = Number.isFinite(accountBalance) ? Math.max(0, accountBalance) : 0;
  const safeRiskPct = Number.isFinite(riskPct) ? Math.min(100, Math.max(0, riskPct)) : 0;
  const safeStopPips = Number.isFinite(stopPips) ? Math.max(0, stopPips) : 0;
  const riskAmountUSD = safeBalance * (safeRiskPct / 100);
  const isCrypto = isCryptoPair(selectedPair);
  const cryptoSymbol = selectedPair.split('/')[0];
  const isXau = selectedPair.includes('XAU');
  const isJpy = selectedPair.includes('JPY');
  const currentPriceForCalc = sourceInfo?.currentPrice ?? report?.levels.currentPrice ?? 0;

  let stopUnitLabel = 'Pips';
  let positionLabel = 'Lotes';
  let positionSizeStr = '0.00';
  let pipCostNote = '';
  if (safeStopPips > 0) {
    if (isCrypto) {
      stopUnitLabel = 'USD';
      positionLabel = cryptoSymbol;
      const val = riskAmountUSD / safeStopPips;
      positionSizeStr = Number.isFinite(val) ? val.toFixed(4) : '0.0000';
      pipCostNote = `Risco de $${safeStopPips} por 1 ${cryptoSymbol}`;
    } else if (isXau) {
      stopUnitLabel = 'pts (0.1)';
      positionLabel = 'Lotes (100 oz)';
      const val = riskAmountUSD / (safeStopPips * 10);
      positionSizeStr = Number.isFinite(val) ? val.toFixed(2) : '0.00';
      pipCostNote = '$10 por 0.1 pt (lote padrão 100 oz)';
    } else if (isJpy) {
      stopUnitLabel = 'Pips';
      positionLabel = 'Lotes padrão';
      const jpyPipValue = currentPriceForCalc > 0 ? 1000 / currentPriceForCalc : 6.5;
      const val = riskAmountUSD / (safeStopPips * jpyPipValue);
      positionSizeStr = Number.isFinite(val) ? val.toFixed(2) : '0.00';
      pipCostNote = `≈$${jpyPipValue.toFixed(2)}/pip por lote`;
    } else {
      stopUnitLabel = 'Pips';
      positionLabel = 'Lotes padrão';
      const val = riskAmountUSD / (safeStopPips * 10);
      positionSizeStr = Number.isFinite(val) ? val.toFixed(2) : '0.00';
      pipCostNote = '$10/pip por lote padrão (100k)';
    }
  } else {
    pipCostNote = 'Defina um Stop > 0';
  }

  const rawDecision = report?.recommendation || 'SEM SINAL';
  const isActionableSignal = rawDecision === 'COMPRA' || rawDecision === 'VENDA';
  const entryMs = report?.entryTimestampIso ? new Date(report.entryTimestampIso).getTime() : 0;
  const expiresMs = report?.expiresAtIso ? new Date(report.expiresAtIso).getTime() : 0;
  const isSignalExpired = Boolean(report && isActionableSignal && expiresMs > 0 && nowTime.getTime() > expiresMs);
  const displayDecision: 'COMPRA' | 'VENDA' | 'AGUARDAR' | 'EXPIRADO' | 'SEM SINAL' =
    isSignalExpired ? 'EXPIRADO' : rawDecision;

  const ruleScore = report?.score ?? 0;
  const historicalConfidence = report?.historicalConfidence ?? null;
  const isStrongSignal = isActionableSignal && !isSignalExpired && ruleScore >= 75;
  const isModerateSignal = isActionableSignal && !isSignalExpired && ruleScore >= 65 && ruleScore < 75;

  const currentPrice = sourceInfo?.currentPrice ?? report?.levels.currentPrice ?? null;

  const formattedNowTime = formatTimeInZone(nowTime, selectedCountry.timeZoneId, dynamicOffset);
  const formattedQuoteTime = sourceInfo
    ? formatTimeInZone(new Date(sourceInfo.quoteTimestampIso), selectedCountry.timeZoneId, dynamicOffset)
    : null;
  const formattedLastClosedCandle = report?.lastClosedCandleIso
    ? formatTimeInZone(new Date(report.lastClosedCandleIso), selectedCountry.timeZoneId, dynamicOffset)
    : null;
  const entryTimeDate = entryMs > 0 ? new Date(entryMs) : new Date(nextCandleTime);
  const formattedEntryTime = formatTimeInZone(entryTimeDate, selectedCountry.timeZoneId, dynamicOffset);
  const expiryTimeDate = expiresMs > 0 ? new Date(expiresMs) : new Date(nextCandleTime + intervalMs);
  const formattedExpiryTime = formatTimeInZone(expiryTimeDate, selectedCountry.timeZoneId, dynamicOffset);

  const diffSecs = Math.max(0, Math.floor((nextCandleTime - nowTime.getTime()) / 1000));
  const countdownStr = `${Math.floor(diffSecs / 60).toString().padStart(2, '0')}:${(diffSecs % 60).toString().padStart(2, '0')}`;

  const handleCopySignal = () => {
    if (!report) return;
    const hc = report.historicalConfidence;
    const confLine = hc.hasEnoughSample
      ? `${hc.winRatePct}% (${hc.wins} certos / ${hc.losses} errados em ${hc.sampleSize} testes reais | PF ${hc.profitFactor})`
      : `confiança desconhecida (${hc.sampleSize} testes: ${hc.wins} certos / ${hc.losses} errados; mínimo ${hc.minRequiredSample})`;
    const liveLine = liveStats
      ? liveStats.hasEnoughSample
        ? `${liveStats.winRatePct}% (${liveStats.wins} certos / ${liveStats.losses} errados em ${liveStats.sampleSize} sinais fechados)`
        : `confiança desconhecida (${liveStats.sampleSize} fechados: ${liveStats.wins} certos / ${liveStats.losses} errados, ${liveStats.pending} pendentes)`
      : 'sem registos';
    const reasonsText = [
      ...report.reasonsFor.map(r => `+ ${r}`),
      ...report.filtersTriggered.map(f => `! ${f}`),
    ].join('\n');
    const text = `FX RADAR - RELATÓRIO (${selectedCountry.abbrev})
Ativo: ${selectedPair} | TF: ${selectedTimeframe}
Fonte: ${sourceInfo?.source || 'N/D'}
Preço real: ${formatPriceByPair(report.levels.currentPrice, selectedPair)}
Hora dos dados: ${formattedQuoteTime || 'N/D'}
Última vela fechada: ${formattedLastClosedCandle || report.lastClosedCandleIso} (${report.closedCandlesUsed} velas fechadas)
Decisão: ${displayDecision}
Hora exata de entrada: ${formattedEntryTime} (validade até ${formattedExpiryTime})
Pontuação das regras: ${report.score}/100 pts
Confiança histórica (backtest ${selectedPair} ${selectedTimeframe}): ${confLine}
Registo ao vivo (${selectedTimeframe} separado): ${liveLine}
${isActionableSignal && !isSignalExpired ? `Stop Loss: ${report.levels.stopLoss}\nTake Profit (TP1): ${report.levels.tp1}\nTake Profit (TP2): ${report.levels.tp2}\n` : ''}Razões / Filtros:
${reasonsText || 'Sem razões registadas.'}`;
    const onCopied = () => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
    };
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(onCopied).catch(() => {});
      }
    } catch {
      // Ignore clipboard denials in restricted iframe contexts
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <RiskBanner compact />

      {/* Live Camera & Screenshot Dropzone Box */}
      <div className="bg-gradient-to-br from-zinc-900 via-zinc-900 to-zinc-950 border border-zinc-800 rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Camera className="w-5 h-5 text-emerald-400" />
              Câmara Ao Vivo & Análise de Gráfico
            </h2>
            <p className="text-xs text-zinc-400">
              Opinião visual opcional sobre uma imagem (NÃO é cálculo sobre velas reais nem gera sinal oficial). A IA verifica primeiro se a imagem é um gráfico de trading.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsLiveCameraOpen(true)}
              className="bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold px-5 py-2.5 rounded-xl text-xs shadow-lg shadow-emerald-500/20 flex items-center gap-2 transition-all"
            >
              <Camera className="w-4 h-4" />
              Abrir Câmara Ao Vivo
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-zinc-400 bg-zinc-950 px-3 py-2 rounded-xl border border-zinc-800">
              <Globe className="w-4 h-4 text-emerald-400" />
              <span>Relógio: <strong className="text-white font-mono">{formattedNowTime}</strong></span>
            </div>
          </div>
        </div>

        {/* Secondary Screenshot Upload */}
        <div className="border border-zinc-800 hover:border-zinc-700 rounded-xl p-3 bg-zinc-950/40 relative group flex items-center justify-between transition-colors">
          <input
            type="file"
            accept="image/png, image/jpeg, image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                setScreenshotFile(file);
                setAiWarning(null);
                setAiAnalysisResult(null);
                const reader = new FileReader();
                reader.onload = (event) => {
                  const preview = event.target?.result;
                  if (typeof preview === 'string') {
                    setScreenshotPreview(preview);
                    analyzeScreenshotFile(file, preview);
                  }
                };
                reader.readAsDataURL(file);
              }
            }}
            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
          />

          {screenshotPreview ? (
            <div className="flex items-center gap-3 relative z-20 w-full justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <img src={screenshotPreview} alt="Preview" className="w-10 h-10 object-cover rounded-lg border border-zinc-700 shrink-0" />
                <span className="text-xs text-emerald-400 font-medium truncate">
                  {aiLoading ? `A analisar imagem (${screenshotFile?.name})...` : `Screenshot anexado (${screenshotFile?.name})`}
                </span>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  aiAbortRef.current?.abort();
                  aiReqIdRef.current += 1;
                  setAiLoading(false);
                  setScreenshotFile(null);
                  setScreenshotPreview(null);
                  setAiAnalysisResult(null);
                  setAiWarning(null);
                }}
                className="bg-red-600 hover:bg-red-500 text-white p-1.5 rounded-full shadow-md z-30 shrink-0"
                title="Remover imagem"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full relative z-20 text-xs text-zinc-400">
              <span className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-zinc-500" />
                Ou enviar print de imagem (opcional)
              </span>
              <span className="text-[11px] text-zinc-500 underline">Selecionar ficheiro</span>
            </div>
          )}
        </div>

        {aiWarning && (
          <div className="bg-amber-950/60 border border-amber-500/50 rounded-xl p-4 flex items-center gap-3 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{aiWarning}</span>
          </div>
        )}

        {aiAnalysisResult && (
          <div className="bg-zinc-950 border border-amber-500/40 rounded-xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
              <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Opinião visual de imagem (NÃO é cálculo sobre velas reais nem gera sinal)
              </span>
              <span className="text-[11px] bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded-full font-medium">
                Leitura visual (sem backtest)
              </span>
            </div>
            <p className="text-xs text-zinc-300">
              <strong>Observação da imagem:</strong> {aiAnalysisResult.explanation}
            </p>
            <div className="flex flex-wrap gap-3 text-[11px] text-zinc-400 font-mono">
              <span>Tendência aparente: <strong className="text-white">{aiAnalysisResult.trend}</strong></span>
              <span>Padrão aparente: <strong className="text-white">{aiAnalysisResult.candlestickPattern}</strong></span>
              <span>Par detetado: <strong className="text-zinc-200">{aiAnalysisResult.detectedPair || 'N/D'}</strong></span>
            </div>
            <p className="text-[10px] text-zinc-500">
              Esta leitura não altera o par ativo, não usa velas reais da API e não substitui o sinal calculado por código abaixo.
            </p>
          </div>
        )}
      </div>

      <LiveCameraModal
        isOpen={isLiveCameraOpen}
        onClose={() => setIsLiveCameraOpen(false)}
        selectedCountry={selectedCountry}
        selectedPair={selectedPair}
        selectedTimeframe={selectedTimeframe}
        soundEnabled={soundEnabled}
        onAnalysisResult={(analysis) => {
          setAiWarning(null);
          setAiAnalysisResult(analysis);
        }}
      />

      {/* Honest Real Market Hours, Clock & Global Sessions Status */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
              marketStatus.is24x7
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : marketStatus.isOpen
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-red-500/15 text-red-300 border-red-500/40'
            }`}>
              <span className={`w-2 h-2 rounded-full ${marketStatus.isOpen ? 'bg-emerald-400' : 'bg-red-400'}`}></span>
              {selectedPair}: {marketStatus.statusLabel}
            </span>
            <span className="text-xs text-zinc-400">
              Fuso ativo: <strong className="text-white font-mono">{selectedCountry.timeZoneId} ({dynamicOffset})</strong>
            </span>
            <span className="text-xs text-zinc-400">
              Nova Iorque: <strong className="text-zinc-200 font-mono">{marketStatus.nyTimeFormatted}</strong>
            </span>
          </div>
          <div className="text-xs text-zinc-300 font-mono flex items-center gap-2 bg-zinc-950 border border-zinc-800 px-3 py-1.5 rounded-xl">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            <span>{formattedNowTime}</span>
          </div>
        </div>

        {/* Global Trading Sessions (Sydney, Tokyo, London, New York) converted via Intl IANA */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {tradingSessions.map(session => (
            <div
              key={session.id}
              className={`rounded-xl border p-3 text-xs space-y-1 ${
                session.isOpen
                  ? 'bg-emerald-950/30 border-emerald-500/35'
                  : 'bg-zinc-950 border-zinc-800/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-white">{session.name}</strong>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  session.isOpen
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-400'
                }`}>
                  {session.isOpen ? 'Aberta' : 'Fechada'}
                </span>
              </div>
              <div className="text-[11px] text-zinc-300 font-mono">
                {session.openLocalUser} – {session.closeLocalUser}
              </div>
              <div className="text-[10px] text-zinc-500 font-mono">
                Local ({session.timeZoneId.split('/').pop()?.replace('_', ' ')}): {session.currentTimeSession}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 pt-1 border-t border-zinc-800/70">
          <span>
            Forex & Ouro: domingo 17:00 – sexta 17:00 (<strong className="text-zinc-200 font-mono">America/New_York</strong>, horário de verão automático). Cripto (BTC, ETH, SOL): 24/7.
          </span>
          <span>
            Notícias: <strong className="text-amber-400">Sem fonte ligada</strong>
          </span>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-xl flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {/* Pair Selector */}
          <div className="relative" ref={dropdownRef}>
            <label className="block text-[11px] font-medium text-zinc-400 mb-1">Par de Moedas / Ativo ({PAIRS.length} disponíveis)</label>
            <button
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="w-full sm:w-72 bg-zinc-950 border border-zinc-800 hover:border-zinc-700 rounded-xl px-4 py-2.5 text-left text-white flex items-center justify-between text-sm font-medium transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-emerald-400 shrink-0">{selectedPair}</span>
                <span className="text-xs text-zinc-400 truncate">
                  {PAIRS.find(p => p.symbol === selectedPair)?.name}
                </span>
              </div>
              <Search className="w-4 h-4 text-zinc-400 shrink-0 ml-2" />
            </button>

            {isDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-full sm:w-88 bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl z-50 p-3 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder="Pesquisar par (ex: BTC, ETH, SOL, XAU/EUR)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                    autoFocus
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {PAIR_CATEGORIES.map(cat => (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                        selectedCategory === cat
                          ? 'bg-emerald-600 text-white'
                          : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="max-h-72 overflow-y-auto space-y-1">
                  {filteredPairs.map(p => (
                    <button
                      key={p.symbol}
                      onClick={() => {
                        setSelectedPair(p.symbol);
                        setIsDropdownOpen(false);
                        setSearchQuery('');
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition-colors ${
                        selectedPair === p.symbol
                          ? 'bg-emerald-600 text-white font-medium'
                          : 'text-zinc-300 hover:bg-zinc-900'
                      }`}
                    >
                      <span className="font-bold shrink-0 flex items-center gap-1.5">
                        {p.symbol}
                        {p.category === 'Crypto' && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">24/7</span>
                        )}
                      </span>
                      <span className={`text-[10px] truncate ${selectedPair === p.symbol ? 'text-emerald-100' : 'text-zinc-400'}`}>{p.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Timeframe Selector */}
          <div>
            <label className="block text-[11px] font-medium text-zinc-400 mb-1">Tempo Gráfico</label>
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-1 overflow-x-auto">
              {TIMEFRAMES.map(tf => (
                <button
                  key={tf}
                  onClick={() => setSelectedTimeframe(tf)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                    selectedTimeframe === tf
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Analyze Button */}
        <div className="flex items-center gap-3 pt-2 lg:pt-0 justify-between lg:justify-end">
          <label className="flex items-center gap-2 cursor-pointer bg-zinc-950 border border-zinc-800 px-3 py-2 rounded-xl text-xs text-zinc-300 hover:border-zinc-700 transition-colors">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="rounded bg-zinc-900 border-zinc-700 text-emerald-500 focus:ring-0"
            />
            <span>Reanalisar vela</span>
          </label>
          <button
            onClick={() => handleAnalyzeMarket(false)}
            disabled={loading}
            className="flex-1 lg:flex-none bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold px-8 py-3 rounded-xl text-xs shadow-xl shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
          >
            <Search className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'A analisar...' : 'Analisar Mercado'}
          </button>
        </div>
      </div>

      {/* Live Source / Price / Last Update Card (Mandatory for every pair) */}
      {sourceInfo && (
        <div className={`border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs ${
          sourceInfo.isStale
            ? 'bg-amber-950/30 border-amber-500/40'
            : 'bg-zinc-900 border-zinc-800'
        }`}>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">Ativo / Preço Real</span>
            <span className="text-lg font-black text-white font-mono">
              {currentPrice !== null ? formatPriceByPair(currentPrice, selectedPair) : '—'}
            </span>
            <span className="text-[10px] text-zinc-400 ml-1.5">{selectedPair}</span>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">Fonte de Dados</span>
            <span className="font-semibold text-zinc-100 block">{sourceInfo.source}</span>
            {sourceInfo.formula && (
              <span className="text-[10px] text-emerald-400 font-mono block">{sourceInfo.formula}</span>
            )}
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">Última Atualização ({selectedCountry.abbrev})</span>
            <span className="font-mono text-zinc-100 block">{formattedQuoteTime}</span>
            <span className="text-[10px] text-zinc-500 block">Idade: {formatAgeLabel(sourceInfo.dataAgeSeconds)}</span>
          </div>
          <div className="flex flex-col justify-center">
            <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">Validade</span>
            {sourceInfo.isStale ? (
              <span className="text-amber-300 font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Dados desatualizados (&gt;90s)
              </span>
            ) : (
              <span className="text-emerald-400 font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Ao vivo (&le;90s)
              </span>
            )}
            {sourceInfo.marketNote && (
              <span className="text-[10px] text-zinc-400 mt-0.5">{sourceInfo.marketNote}</span>
            )}
          </div>
        </div>
      )}

      {/* Market Closed Banner for Forex & Gold (NO signal generated) */}
      {!marketStatus.isOpen && marketStatus.reopenDateUtc && (
        <div className="bg-red-950/55 border border-red-500/50 text-red-100 p-5 rounded-2xl space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-red-200">
              <Clock className="w-5 h-5 text-red-400 shrink-0" />
              <span>{formatMarketReopenMessage(marketStatus.reopenDateUtc, selectedCountry.timeZoneId)}</span>
            </div>
            <span className="text-xs font-mono font-bold bg-red-900/60 border border-red-500/40 px-3 py-1 rounded-xl text-red-200 w-fit">
              Contagem: {formatCountdownMs(marketStatus.countdownMs)}
            </span>
          </div>
          <p className="text-xs text-red-200/85">
            Nenhum sinal de Forex ou Ouro é gerado enquanto o mercado está fechado (horário oficial: domingo 17:00 – sexta 17:00 em <strong className="font-mono">America/New_York</strong>). O estado é verificado automaticamente a cada minuto e reativa sozinho na abertura. <strong>BTC/USD, ETH/USD e SOL/USD</strong> continuam ativos 24/7.
          </p>
        </div>
      )}

      {/* Source Unavailable Error (NO signal generated) */}
      {error && (
        <div className="bg-red-950/60 border border-red-600/50 text-red-200 p-5 rounded-2xl space-y-1">
          <div className="flex items-center gap-2 font-bold text-sm text-red-300">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>Fonte indisponível — SEM SINAL</span>
          </div>
          <p className="text-xs text-red-200/90">{error}</p>
          <p className="text-[11px] text-red-300/80">
            Nenhum preço, vela ou sinal foi inventado ou preenchido. Tente novamente quando a fonte estiver acessível.
          </p>
        </div>
      )}

      {/* Stale Data Banner (NO signal generated when > 90s and market is open) */}
      {!error && marketStatus.isOpen && sourceInfo?.isStale && (
        <div className="bg-amber-950/50 border border-amber-500/50 text-amber-200 p-5 rounded-2xl space-y-1">
          <div className="flex items-center gap-2 font-bold text-sm text-amber-300">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>Dados desatualizados — SEM SINAL</span>
          </div>
          <p className="text-xs text-amber-100/90">
            A última cotação real de <strong>{selectedPair}</strong> tem <strong>{formatAgeLabel(sourceInfo.dataAgeSeconds)}</strong> (limite máximo permitido: 90 segundos).
            {sourceInfo.marketNote ? ` ${sourceInfo.marketNote}` : ''}
          </p>
          <p className="text-[11px] text-amber-300/80">
            Por segurança, nenhum sinal de COMPRA ou VENDA é gerado com dados desatualizados. O gráfico abaixo mostra apenas as últimas velas reais recebidas.
          </p>
        </div>
      )}

      {loading && !report && !error && !sourceInfo && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-pulse">
          <div className="bg-zinc-900 border border-zinc-800 h-64 rounded-2xl p-6"></div>
          <div className="bg-zinc-900 border border-zinc-800 h-64 rounded-2xl p-6 md:col-span-2"></div>
        </div>
      )}

      {report && marketStatus.isOpen && !sourceInfo?.isStale && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Panel: Final Signal Card */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl flex flex-col justify-between space-y-6">
            <div>
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs text-zinc-400 flex items-center gap-1.5 font-mono">
                  <Clock className="w-3.5 h-3.5" />
                  {formattedNowTime}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopySignal}
                    className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 px-2.5 py-1 rounded-lg font-medium flex items-center gap-1 transition-colors"
                    title="Copiar resumo do sinal"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copiado!' : 'Copiar'}
                  </button>
                  <span className="text-xs bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2.5 py-1 rounded-lg font-bold">
                    {selectedCountry.flag} {selectedCountry.abbrev}
                  </span>
                </div>
              </div>

              {/* Decision Box */}
              <div className="text-center py-6 bg-zinc-950 border border-zinc-800/80 rounded-2xl relative overflow-hidden">
                <span className="text-xs uppercase tracking-wider text-zinc-400 font-medium">Decisão de Mercado</span>

                <div className="my-3 flex items-center justify-center gap-2">
                  {displayDecision === 'COMPRA' && <TrendingUp className="w-8 h-8 text-emerald-400" />}
                  {displayDecision === 'VENDA' && <TrendingDown className="w-8 h-8 text-red-400" />}
                  {displayDecision === 'AGUARDAR' && <AlertTriangle className="w-8 h-8 text-amber-400" />}
                  {displayDecision === 'EXPIRADO' && <Clock className="w-8 h-8 text-rose-400" />}
                  {displayDecision === 'SEM SINAL' && <Minus className="w-8 h-8 text-zinc-400" />}
                  <span className={`text-3xl font-black ${
                    displayDecision === 'COMPRA'
                      ? 'text-emerald-400'
                      : displayDecision === 'VENDA'
                      ? 'text-red-400'
                      : displayDecision === 'AGUARDAR'
                      ? 'text-amber-300'
                      : displayDecision === 'EXPIRADO'
                      ? 'text-rose-300'
                      : 'text-zinc-300'
                  }`}>
                    {displayDecision}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-2 mt-2 px-3">
                  <span className={`px-3 py-1 rounded-full text-xs font-bold border ${
                    isStrongSignal
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : isModerateSignal
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : displayDecision === 'AGUARDAR'
                      ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                      : displayDecision === 'EXPIRADO'
                      ? 'bg-rose-500/15 text-rose-200 border-rose-500/40'
                      : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                  }`}>
                    Pontuação das regras: {ruleScore}/100 pts ({
                      displayDecision === 'AGUARDAR'
                        ? 'Conflito M5/M15'
                        : displayDecision === 'EXPIRADO'
                        ? 'Entrada Expirada'
                        : !isActionableSignal
                        ? 'Sem Sinal'
                        : isStrongSignal
                        ? 'Regras Fortes'
                        : 'Regras Moderadas'
                    })
                  </span>

                  {/* Real Historical Confidence Box (per pair & timeframe backtest) */}
                  {historicalConfidence && (
                    <div className={`w-full rounded-xl border p-2.5 text-center text-[11px] space-y-1 ${
                      historicalConfidence.hasEnoughSample
                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                        : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                    }`}>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">
                        Confiança Histórica Real ({selectedPair} • {selectedTimeframe})
                      </span>
                      {historicalConfidence.hasEnoughSample ? (
                        <>
                          <div className="text-base font-black text-white font-mono">
                            {historicalConfidence.winRatePct}%
                          </div>
                          <div className="text-[10px] text-zinc-300 font-mono">
                            {historicalConfidence.wins} certos / {historicalConfidence.losses} errados em {historicalConfidence.sampleSize} testes reais • PF {historicalConfidence.profitFactor}
                          </div>
                          <div className={`text-[10px] font-mono font-bold ${historicalConfidence.expectancyR >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                            Expectativa: {historicalConfidence.expectancyR >= 0 ? '+' : ''}{historicalConfidence.expectancyR}R / operação
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-sm font-black text-amber-300">
                            confiança desconhecida
                          </div>
                          <div className="text-[10px] text-amber-200/90 font-mono">
                            amostra insuficiente: {historicalConfidence.sampleSize} testes ({historicalConfidence.wins} certos / {historicalConfidence.losses} errados; mínimo {historicalConfidence.minRequiredSample})
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Separate Live Signal Ledger (1m strictly isolated from other timeframes) */}
                  {liveStats && (
                    <div className="w-full rounded-xl border border-zinc-800 bg-zinc-900/80 p-2.5 text-center text-[10px] space-y-1">
                      <span className="uppercase tracking-wider text-zinc-400 block">
                        Registo Ao Vivo Separado ({selectedTimeframe})
                      </span>
                      {liveStats.hasEnoughSample ? (
                        <div className="text-xs font-bold text-emerald-300 font-mono">
                          {liveStats.winRatePct}% ({liveStats.wins} certos / {liveStats.losses} errados • {liveStats.pending} pendentes)
                        </div>
                      ) : (
                        <div className="text-amber-300 font-mono">
                          confiança desconhecida ({liveStats.wins} certos / {liveStats.losses} errados / {liveStats.pending} pendentes; mínimo {liveStats.minRequiredSample})
                        </div>
                      )}
                    </div>
                  )}

                  {/* Audit metadata visible on ALL states */}
                  <div className="w-full rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 text-left text-[10px] text-zinc-400 space-y-1">
                    <div className="flex justify-between gap-2">
                      <span>Fonte:</span>
                      <strong className="text-zinc-200 text-right truncate">{sourceInfo?.source || 'N/D'}</strong>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Preço real:</span>
                      <strong className="text-white font-mono">{currentPrice !== null ? formatPriceByPair(currentPrice, selectedPair) : '—'}</strong>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Hora dos dados:</span>
                      <strong className="text-zinc-200 font-mono">{formattedQuoteTime || 'N/D'}</strong>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Última vela fechada:</span>
                      <strong className="text-emerald-300 font-mono">{formattedLastClosedCandle || report.lastClosedCandleIso}</strong>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Hora exata de entrada:</span>
                      <strong className={isSignalExpired ? 'text-rose-300 font-mono' : 'text-white font-mono'}>
                        {formattedEntryTime} {isSignalExpired ? '(EXPIRADO)' : ''}
                      </strong>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Validade até:</span>
                      <strong className={isSignalExpired ? 'text-rose-300 font-mono' : 'text-zinc-200 font-mono'}>
                        {formattedExpiryTime}
                      </strong>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Velas fechadas usadas:</span>
                      <strong className="text-zinc-200 font-mono">{report.closedCandlesUsed}</strong>
                    </div>
                  </div>

                  {isSignalExpired && (
                    <p className="w-full text-[11px] text-rose-200 bg-rose-950/50 border border-rose-500/40 p-2 rounded-xl text-left">
                      <strong>EXPIRADO:</strong> A hora exata de entrada ({formattedEntryTime} – {formattedExpiryTime}) já passou. Não entre atrasado; aguarde o próximo fecho de vela em {countdownStr}.
                    </p>
                  )}

                  {report?.failureReason && (
                    <p className={`w-full text-[11px] p-2 rounded-xl text-left border ${
                      displayDecision === 'AGUARDAR'
                        ? 'text-amber-200 bg-amber-950/40 border-amber-500/40'
                        : 'text-red-300 bg-red-950/40 border-red-600/30'
                    }`}>
                      <strong>{displayDecision === 'AGUARDAR' ? 'Motivo (AGUARDAR):' : 'Motivo (SEM SINAL):'}</strong> {report.failureReason}
                    </p>
                  )}

                  {isActionableSignal && !isSignalExpired ? (
                    <div className="text-[11px] text-emerald-400 font-mono font-semibold flex flex-col items-center gap-0.5 mt-1">
                      <span className="flex items-center gap-1">
                        <Timer className="w-3.5 h-3.5" />
                        Entrada exata: {formattedEntryTime} (até {formattedExpiryTime})
                      </span>
                      <span className="text-[10px] text-zinc-400">Próxima vela em {countdownStr}</span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-amber-400 font-mono mt-1 text-center">
                      Próxima reanálise automática no fecho da vela em {countdownStr}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Execution Levels */}
            {isActionableSignal && !isSignalExpired ? (
              <div className="space-y-3 bg-zinc-950 border border-zinc-800 rounded-2xl p-4">
                <h4 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Níveis Calculados ({selectedPair} • {selectedTimeframe})
                </h4>
                <div className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
                    <span className="text-zinc-400 block text-[10px]">Zona de Entrada</span>
                    <span className="font-bold text-white text-[11px] font-mono">{report.levels.entryZoneMin} - {report.levels.entryZoneMax}</span>
                  </div>
                  <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
                    <span className="text-zinc-400 block text-[10px]">Stop Loss</span>
                    <span className="font-bold text-red-400 text-xs font-mono">{report.levels.stopLoss}</span>
                  </div>
                  <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
                    <span className="text-zinc-400 block text-[10px]">Take Profit (TP1)</span>
                    <span className="font-bold text-emerald-400 text-xs font-mono">{report.levels.tp1}</span>
                  </div>
                  <div className="bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
                    <span className="text-zinc-400 block text-[10px]">Take Profit (TP2)</span>
                    <span className="font-bold text-emerald-400 text-xs font-mono">{report.levels.tp2}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1">
                  <span>R:R TP1 / TP2: <strong className="text-white">1:{report.levels.rrTp1} / 1:{report.levels.rrTp2}</strong></span>
                  <span>Horizonte: <strong className="text-white">{formattedExpiryTime}</strong></span>
                </div>
              </div>
            ) : (
              <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-center text-xs text-zinc-400">
                <p>Nenhum setup cumpriu todos os filtros de segurança neste momento. Aguarde a próxima vela fechada.</p>
              </div>
            )}
          </div>

          {/* Right Panel: Summary & Detailed Analysis */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl lg:col-span-2 flex flex-col justify-between space-y-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  Análise Técnica Rigorosa ({selectedTimeframe})
                </h3>
                <span className="text-xs text-zinc-400">
                  Última Vela: <strong className="text-white font-mono">{report.lastCandleTime}</strong>
                </span>
              </div>

              {/* Real Higher-Timeframe Confirmation Strip */}
              {report.mtfConfirmations.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-4">
                  {report.mtfConfirmations.map(mtf => (
                    <div
                      key={mtf.timeframe}
                      className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between text-xs ${
                        mtf.bias === 'Alta'
                          ? 'bg-emerald-950/30 border-emerald-500/35'
                          : mtf.bias === 'Baixa'
                          ? 'bg-red-950/30 border-red-500/35'
                          : 'bg-zinc-950 border-zinc-800'
                      }`}
                    >
                      <div>
                        <span className="font-bold text-white">Confirmação Real {mtf.timeframe}</span>
                        <span className="block text-[10px] text-zinc-400 font-mono">
                          ADX {mtf.adx14} | RSI {mtf.rsi14}
                        </span>
                      </div>
                      <span className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                        mtf.bias === 'Alta'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : mtf.bias === 'Baixa'
                          ? 'bg-red-500/20 text-red-300'
                          : 'bg-zinc-800 text-zinc-300'
                      }`}>
                        {mtf.bias}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Buyer vs Seller Pressure Bar + Real Indicators */}
              <div className="bg-zinc-950 border border-zinc-800 p-4 rounded-xl space-y-2 mb-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-emerald-400">Pressão Alta (vela fechada): {report.buyerPressurePct}%</span>
                  <span className="text-zinc-400">Padrão: <strong className="text-white">{report.priceActionPattern}</strong></span>
                  <span className="font-bold text-red-400">Pressão Baixa: {report.sellerPressurePct}%</span>
                </div>
                <div className="w-full bg-zinc-800 h-3 rounded-full overflow-hidden flex">
                  <div className="bg-emerald-500 h-full transition-all" style={{ width: `${report.buyerPressurePct}%` }}></div>
                  <div className="bg-red-500 h-full transition-all" style={{ width: `${report.sellerPressurePct}%` }}></div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 text-[11px] text-zinc-400 border-t border-zinc-800/80">
                  <div>ADX (14): <strong className="text-white font-mono block">{report.adxValue} (+{report.plusDI} / -{report.minusDI})</strong></div>
                  <div>RSI (14): <strong className="text-white font-mono block">{report.rsiValue}</strong></div>
                  <div>Volume: <strong className="text-white block">{report.volumeAnalysis.hasRealVolume ? (report.volumeAnalysis.isHighVolume ? 'Alto (Real)' : 'Normal (Real)') : 'N/D'}</strong></div>
                  <div>Pivot (PP): <strong className="text-white font-mono block">{formatPriceByPair(report.levels.pivots.pivot, selectedPair)}</strong></div>
                  <div>ATR (14): <strong className="text-white font-mono block">{report.levels.atr}</strong></div>
                </div>
              </div>

              {/* Transparent Reasons / Confirmations & Blocking Filters */}
              <div className="bg-zinc-950 border border-zinc-800 p-4 rounded-xl space-y-2 mb-4">
                <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Razões e Regras (Apenas Velas Fechadas)</h4>
                <p className="text-xs font-semibold text-white bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2">
                  {report.signalSummary}
                </p>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Avaliado com <strong className="text-zinc-200">{report.closedCandlesUsed} velas reais fechadas</strong> (última fechada: <strong className="text-zinc-200 font-mono">{formattedLastClosedCandle || report.lastClosedCandleIso}</strong>) • Regime: <strong className="text-zinc-200">{report.volatilityState}</strong> • Setup: <strong className="text-emerald-300">{report.setupType}</strong> • Pontuação: <strong className="text-zinc-200">{report.score}/100</strong>.
                </p>
                {report.setupChecks && report.setupChecks.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 pt-1">
                    {report.setupChecks.map((chk, idx) => (
                      <div
                        key={idx}
                        className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                          chk.passed
                            ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1">
                          {chk.passed ? (
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                          ) : (
                            <Minus className="w-3 h-3 text-zinc-500 shrink-0" />
                          )}
                          <span className="truncate">{chk.label}</span>
                        </div>
                        <span className="block font-mono text-[9px] text-zinc-400 truncate mt-0.5">{chk.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
                {sourceInfo?.dataQuality && (sourceInfo.dataQuality.droppedBadBars > 0 || sourceInfo.dataQuality.isFrozen) && (
                  <p className="text-[11px] text-amber-200 bg-amber-950/40 border border-amber-500/40 rounded-lg px-3 py-1.5">
                    {sourceInfo.dataQuality.isFrozen
                      ? `Aviso de qualidade: ${sourceInfo.dataQuality.frozenCount} velas seguidas sem movimento real.`
                      : `Sanidade dos dados: ${sourceInfo.dataQuality.droppedBadBars} barra(s) com salto impossível foram rejeitadas.`}
                  </p>
                )}
                {report.reasonsFor.length > 0 && (
                  <ul className="space-y-1 pt-1 text-[11px] text-zinc-300">
                    {report.reasonsFor.map((reason, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {report.filtersTriggered.length > 0 && (
                  <ul className="space-y-1 pt-2 border-t border-zinc-800/80 text-[11px] text-amber-200">
                    {report.filtersTriggered.map((filterMsg, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>{filterMsg}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Expandable Full Report Section */}
              <div className="border border-zinc-800 rounded-xl overflow-hidden bg-zinc-950">
                <button
                  onClick={() => setIsReportExpanded(!isReportExpanded)}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-zinc-300 hover:bg-zinc-900 transition-colors"
                >
                  <span>Relatório Técnico Completo (Expandir / Recolher)</span>
                  {isReportExpanded ? <ChevronUp className="w-4 h-4 text-emerald-400" /> : <ChevronDown className="w-4 h-4 text-emerald-400" />}
                </button>

                {isReportExpanded && (
                  <div className="p-4 border-t border-zinc-800 space-y-3 text-xs text-zinc-400 bg-zinc-950/80">
                    <div className="bg-zinc-900/70 border border-zinc-800 rounded-lg p-2.5 text-[11px] text-zinc-400">
                      Pontuação normalizada apenas sobre indicadores com dados reais disponíveis. Fontes sem volume real têm o pilar Volume excluído do denominador.
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 text-center text-[11px]">
                      <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                        <span className="text-zinc-500 block text-[10px]">Resistência R1</span>
                        <span className="font-mono text-red-400 font-bold">{formatPriceByPair(report.levels.pivots.r1, selectedPair)}</span>
                      </div>
                      <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800">
                        <span className="text-zinc-500 block text-[10px]">Suporte S1</span>
                        <span className="font-mono text-emerald-400 font-bold">{formatPriceByPair(report.levels.pivots.s1, selectedPair)}</span>
                      </div>
                      <div className="bg-zinc-900 p-2 rounded-lg border border-zinc-800 col-span-2 sm:col-span-1">
                        <span className="text-zinc-500 block text-[10px]">Distância Suporte / Resistência</span>
                        <span className="font-mono text-white">
                          {report.levels.supportDistancePips} {report.levels.unitLabel} / {report.levels.resistanceDistancePips} {report.levels.unitLabel}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-2 pt-2">
                      {report.breakdown.map((item, idx) => (
                        <div key={idx} className="bg-zinc-900 p-3 rounded-lg border border-zinc-800 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <strong className="text-white text-xs">{item.indicator}</strong>
                            <span className={`text-[10px] font-mono ${item.available ? 'text-emerald-400' : 'text-zinc-500'}`}>
                              {item.available ? `${item.points} / ${item.maxPoints} pts` : 'N/D (excluído)'}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-zinc-300">{item.value}</div>
                          <p className="text-zinc-400">{item.explanation}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="text-[11px] text-zinc-500 bg-zinc-950/60 border border-zinc-800 p-3 rounded-xl flex items-center justify-between">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                Relógio sincronizado com <strong className="text-zinc-300">{selectedCountry.name} ({selectedCountry.abbrev})</strong>.
              </span>
              <span className="font-mono text-emerald-400">{formattedNowTime}</span>
            </div>
          </div>
        </div>
      )}

      {/* Quick Multi-Pair Real Radar Scanner */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Search className="w-4 h-4 text-emerald-400" />
              Radar Rápido — {radarScope === 'all' ? `${PAIRS.length} Ativos` : '6 Ativos Principais'} ({selectedTimeframe})
            </h3>
            <p className="text-[11px] text-zinc-400">
              Consulta real usando o cache inteligente do servidor. Sinais ativos aparecem no topo (clique num ativo para abrir).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-0.5 text-[11px]">
              <button
                onClick={() => setRadarScope('core')}
                className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${radarScope === 'core' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}
              >
                Principais (6)
              </button>
              <button
                onClick={() => setRadarScope('all')}
                className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${radarScope === 'all' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}
              >
                Todos ({PAIRS.length})
              </button>
            </div>
            <button
              onClick={() => scanMainPairs()}
              disabled={radarLoading}
              className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-white text-xs font-bold px-4 py-2 rounded-xl transition-colors disabled:opacity-50"
            >
              {radarLoading ? 'A verificar...' : `Verificar ${radarScope === 'all' ? PAIRS.length : 6} Ativos`}
            </button>
          </div>
        </div>

        {radarRows.length > 0 && (() => {
          const activeSetups = radarRows.filter(r => r.decision === 'COMPRA' || r.decision === 'VENDA');
          const best = activeSetups[0] || null;
          return (
            <div className={`rounded-xl border px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
              best ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200' : 'bg-zinc-950 border-zinc-800 text-zinc-400'
            }`}>
              {best ? (
                <>
                  <span>
                    Melhor oportunidade agora: <strong className="text-white">{best.pair}</strong> — <strong className={best.decision === 'COMPRA' ? 'text-emerald-300' : 'text-red-300'}>{best.decision}</strong> ({best.score}/100 pts{best.setupType && best.setupType !== 'Sem Setup' ? ` • ${best.setupType}` : ''})
                  </span>
                  <button
                    onClick={() => setSelectedPair(best.pair)}
                    className="text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1 rounded-lg transition-colors"
                  >
                    Abrir {best.pair}
                  </button>
                </>
              ) : (
                <span>Nenhum ativo verificado cumpre todas as regras de segurança agora.</span>
              )}
            </div>
          );
        })()}

        {radarRows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400 text-[11px]">
                  <th className="pb-2">Ativo</th>
                  <th className="pb-2">Preço</th>
                  <th className="pb-2">Fonte / Idade</th>
                  <th className="pb-2">Decisão</th>
                  <th className="pb-2">Regras</th>
                  <th className="pb-2">Confiança Histórica</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {radarRows.map(row => (
                  <tr
                    key={row.pair}
                    onClick={() => setSelectedPair(row.pair)}
                    className="hover:bg-zinc-950/70 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 font-bold text-emerald-400">{row.pair}</td>
                    <td className="py-2.5 font-mono text-white">
                      {row.price !== null ? formatPriceByPair(row.price, row.pair) : '—'}
                    </td>
                    <td className="py-2.5 text-[11px] text-zinc-400">
                      <span className="block truncate max-w-[180px] text-zinc-300">{row.source}</span>
                      <span className={row.isStale ? 'text-amber-400' : 'text-emerald-400'}>
                        {row.isClosed ? 'Fechado' : `${formatAgeLabel(row.ageSec)}`}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        row.decision === 'COMPRA'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : row.decision === 'VENDA'
                          ? 'bg-red-500/20 text-red-300'
                          : row.decision === 'AGUARDAR'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-zinc-800 text-zinc-300'
                      }`}>
                        {row.decision}
                      </span>
                    </td>
                    <td className="py-2.5 font-mono text-zinc-300">
                      {row.score !== null ? `${row.score}/100` : '—'}
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-zinc-300">
                      {row.confidenceLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {candles.length > 0 && indicators && (
        <Chart
          candles={candles}
          indicators={indicators}
          pair={selectedPair}
          timeframe={selectedTimeframe}
          signalLines={
            report
              ? {
                  stopLoss: isActionableSignal && !isSignalExpired ? report.levels.stopLoss : 0,
                  tp1: isActionableSignal && !isSignalExpired ? report.levels.tp1 : 0,
                  tp2: isActionableSignal && !isSignalExpired ? report.levels.tp2 : 0,
                  support: report.levels.support,
                  resistance: report.levels.resistance,
                  isBuy: rawDecision === 'COMPRA',
                }
              : null
          }
        />
      )}

      {/* Risk Calculator */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Calculadora de Risco & Tamanho da Posição ({selectedPair})</h3>
          </div>
          {report && isActionableSignal && !isSignalExpired && report.levels.stopLoss > 0 && (
            <button
              onClick={() => {
                const factor = isCrypto ? 1 : isXau ? 0.1 : isJpy ? 0.01 : 0.0001;
                const dist = Math.abs(report.levels.currentPrice - report.levels.stopLoss) / factor;
                if (dist > 0) setStopPips(Math.max(1, Math.round(dist)));
              }}
              className="text-[11px] bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 px-3 py-1 rounded-lg font-medium transition-colors"
            >
              Usar SL do Sinal
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Saldo da Conta (USD)</label>
            <input
              type="number"
              min="0"
              value={accountBalance}
              onChange={(e) => setAccountBalance(Math.max(0, Number(e.target.value) || 0))}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs text-zinc-400">Risco por Operação (%)</label>
              <div className="flex gap-1">
                {[0.5, 1.0, 1.5, 2.0].map(p => (
                  <button
                    key={p}
                    onClick={() => setRiskPct(p)}
                    className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${riskPct === p ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'}`}
                  >
                    {p}%
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={riskPct}
              onChange={(e) => setRiskPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Distância do Stop ({stopUnitLabel})</label>
            <input
              type="number"
              min="0"
              value={stopPips}
              onChange={(e) => setStopPips(Math.max(0, Number(e.target.value) || 0))}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 flex flex-col justify-center">
            <span className="text-[10px] text-zinc-400 uppercase">{positionLabel}</span>
            <span className="text-xl font-bold text-emerald-400 font-mono">{positionSizeStr}</span>
            <span className="text-[10px] text-zinc-500">Risco: ${riskAmountUSD.toFixed(2)} • {pipCostNote}</span>
          </div>
        </div>

        {riskPct > 2.0 && (
          <div className="bg-amber-950/50 border border-amber-600/40 text-amber-200 p-3 rounded-xl text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span><strong>Aviso de Gestão de Risco:</strong> O risco selecionado ({riskPct}%) está acima de 2%. Profissionais recomendam no máximo 1% a 2%.</span>
          </div>
        )}
      </div>
    </div>
  );
}
