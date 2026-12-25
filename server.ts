import express from 'express';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '15mb' }));

// Gemini client (server-side only)
const geminiApiKey = process.env.GEMINI_API_KEY;
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// Timeframe-aware in-memory cache + in-flight deduplication to avoid repeated requests
// Note: dataAgeSeconds is ALWAYS recomputed against Date.now() on every response.
const cache = new Map<string, { cachedAt: number; bucket: number; payload: any }>();
const inFlight = new Map<string, Promise<any>>();

const TF_DURATION_MS: Record<string, number> = {
  M1: 60 * 1000,
  M5: 5 * 60 * 1000,
  M15: 15 * 60 * 1000,
  M30: 30 * 60 * 1000,
  H1: 60 * 60 * 1000,
  H4: 4 * 60 * 60 * 1000,
  D1: 24 * 60 * 60 * 1000,
};

const TF_CACHE_TTL_MS: Record<string, number> = {
  M1: 55 * 1000,
  M5: 120 * 1000,
  M15: 300 * 1000,
  M30: 300 * 1000,
  H1: 60 * 1000,
  H4: 120 * 1000,
  D1: 300 * 1000,
};

const STALE_THRESHOLD_SECONDS = 90;

const pairToYahoo: Record<string, string> = {
  'EUR/USD': 'EURUSD=X',
  'GBP/USD': 'GBPUSD=X',
  'USD/JPY': 'USDJPY=X',
  'USD/CHF': 'USDCHF=X',
  'AUD/USD': 'AUDUSD=X',
  'USD/CAD': 'USDCAD=X',
  'NZD/USD': 'NZDUSD=X',
  'EUR/GBP': 'EURGBP=X',
  'EUR/JPY': 'EURJPY=X',
  'GBP/JPY': 'GBPJPY=X',
  'XAU/USD': 'GC=F',
};

const pairToBinance: Record<string, { symbol: string; name: string }> = {
  'BTC/USD': { symbol: 'BTCUSDT', name: 'Bitcoin' },
  'ETH/USD': { symbol: 'ETHUSDT', name: 'Ethereum' },
  'SOL/USD': { symbol: 'SOLUSDT', name: 'Solana' },
};

const SUPPORTED_PAIRS = new Set<string>([
  ...Object.keys(pairToYahoo),
  ...Object.keys(pairToBinance),
  'XAU/EUR',
]);

const yahooTimeframeMapping: Record<string, { interval: string; range: string }> = {
  'M1': { interval: '1m', range: '5d' },
  'M5': { interval: '5m', range: '5d' },
  'M15': { interval: '15m', range: '14d' },
  'M30': { interval: '30m', range: '30d' },
  'H1': { interval: '60m', range: '60d' },
  'H4': { interval: '1h', range: '60d' },
  'D1': { interval: '1d', range: '1y' },
};

const binanceTimeframeMapping: Record<string, string> = {
  'M1': '1m',
  'M5': '5m',
  'M15': '15m',
  'M30': '30m',
  'H1': '1h',
  'H4': '4h',
  'D1': '1d',
};

interface ValidCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function getPriceDecimals(pair: string): number {
  if (pair.includes('JPY') || pair.includes('XAU') || pair.includes('BTC') || pair.includes('ETH') || pair.includes('SOL')) {
    return 2;
  }
  return 5;
}

function isPositiveFinite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function normalizeCandles(raw: ValidCandle[]): ValidCandle[] {
  const byTime = new Map<number, ValidCandle>();
  for (const c of raw) {
    if (
      !Number.isFinite(c.time) ||
      c.time <= 0 ||
      !isPositiveFinite(c.open) ||
      !isPositiveFinite(c.high) ||
      !isPositiveFinite(c.low) ||
      !isPositiveFinite(c.close) ||
      c.high < c.low
    ) {
      continue;
    }
    byTime.set(c.time, c);
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

interface DataQualitySummary {
  droppedBadBars: number;
  isFrozen: boolean;
  frozenCount: number;
  maxJumpPct: number;
}

function sanitizeAndAuditCandles(raw: ValidCandle[], pair: string): { candles: ValidCandle[]; quality: DataQualitySummary } {
  const sorted = normalizeCandles(raw);
  const maxAllowedJumpPct = pairToBinance[pair] ? 40 : 20;
  const cleaned: ValidCandle[] = [];
  let droppedBadBars = 0;
  let maxJumpPct = 0;

  for (const c of sorted) {
    if (cleaned.length > 0) {
      const prev = cleaned[cleaned.length - 1];
      const jumpPct = Math.abs(c.close - prev.close) / prev.close * 100;
      if (jumpPct > maxAllowedJumpPct) {
        droppedBadBars += 1;
        continue;
      }
      if (jumpPct > maxJumpPct) {
        maxJumpPct = jumpPct;
      }
    }
    cleaned.push(c);
  }

  // Detect frozen feed: consecutive trailing bars with identical close price AND zero intra-bar range
  let frozenCount = 0;
  for (let i = cleaned.length - 1; i > 0; i--) {
    const c = cleaned[i];
    const prev = cleaned[i - 1];
    if (c.high === c.low && c.close === prev.close) {
      frozenCount += 1;
    } else {
      break;
    }
  }
  const isFrozen = frozenCount >= 6;

  return {
    candles: cleaned,
    quality: {
      droppedBadBars,
      isFrozen,
      frozenCount,
      maxJumpPct: Number(maxJumpPct.toFixed(2)),
    },
  };
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; FXRadar/1.0)',
      ...headers,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} de ${new URL(url).hostname}`);
  }
  return res.json();
}

function extractYahooCandles(result: any, decimals: number): ValidCandle[] {
  const timestamps: number[] = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!Array.isArray(timestamps) || !quote) {
    throw new Error('Payload inválido da API Yahoo Finance');
  }

  const out: ValidCandle[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const time = timestamps[i];
    const close = quote.close?.[i];
    const open = quote.open?.[i] ?? close;
    const high = quote.high?.[i] ?? (isPositiveFinite(open) && isPositiveFinite(close) ? Math.max(open, close) : null);
    const low = quote.low?.[i] ?? (isPositiveFinite(open) && isPositiveFinite(close) ? Math.min(open, close) : null);
    const volume = Number.isFinite(quote.volume?.[i]) && quote.volume[i] >= 0 ? quote.volume[i] : 0;

    if (isPositiveFinite(open) && isPositiveFinite(high) && isPositiveFinite(low) && isPositiveFinite(close)) {
      out.push({
        time,
        open: Number(open.toFixed(decimals)),
        high: Number(high.toFixed(decimals)),
        low: Number(low.toFixed(decimals)),
        close: Number(close.toFixed(decimals)),
        volume: Number(volume),
      });
    }
  }
  return normalizeCandles(out);
}

function findNearestPriceByTime(
  series: Array<{ time: number; close: number }>,
  targetTime: number,
  maxDiffSeconds: number
): number | null {
  if (series.length === 0) return null;
  let lo = 0;
  let hi = series.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].time === targetTime) return series[mid].close;
    if (series[mid].time < targetTime) lo = mid + 1;
    else hi = mid - 1;
  }
  const candidates: Array<{ time: number; close: number }> = [];
  if (hi >= 0) candidates.push(series[hi]);
  if (lo < series.length) candidates.push(series[lo]);

  let best: { time: number; close: number } | null = null;
  let bestDiff = Infinity;
  for (const c of candidates) {
    const diff = Math.abs(c.time - targetTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = c;
    }
  }
  if (best && bestDiff <= maxDiffSeconds && isPositiveFinite(best.close)) {
    return best.close;
  }
  return null;
}

function aggregateCandlesTo4H(candles: ValidCandle[], decimals: number): ValidCandle[] {
  const bucketSeconds = 4 * 3600;
  const buckets = new Map<number, ValidCandle>();

  for (const c of candles) {
    const bucketTime = Math.floor(c.time / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Number(Math.max(existing.high, c.high).toFixed(decimals));
      existing.low = Number(Math.min(existing.low, c.low).toFixed(decimals));
      existing.close = c.close;
      existing.volume = Number((existing.volume + c.volume).toFixed(2));
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

const HIGHER_TIMEFRAMES: Record<string, string[]> = {
  M1: ['M5', 'M15'],
  M5: ['M15', 'H1'],
  M15: ['H1', 'H4'],
  M30: ['H1', 'H4'],
  H1: ['H4', 'D1'],
  H4: ['D1'],
  D1: [],
};

async function fetchMarketData(pair: string, timeframe: string, skipCache = false) {
  const tfConfig = yahooTimeframeMapping[timeframe];
  if (!tfConfig) {
    throw new Error(`Timeframe inválido: ${timeframe}`);
  }

  const cacheKey = `${pair}_${timeframe}`;
  const nowMs = Date.now();
  const bucketMs = TF_DURATION_MS[timeframe] || 60 * 1000;
  const currentBucket = Math.floor(nowMs / bucketMs);
  const ttlMs = TF_CACHE_TTL_MS[timeframe] || 60 * 1000;
  const cached = cache.get(cacheKey);
  if (
    cached &&
    !skipCache &&
    nowMs - cached.cachedAt < ttlMs &&
    (timeframe !== 'M1' || cached.bucket === currentBucket)
  ) {
    return cached.payload;
  }

  if (!skipCache && inFlight.has(cacheKey)) {
    return inFlight.get(cacheKey)!;
  }

  const work = (async () => {
  let candles: ValidCandle[] = [];
  let sourceName = '';
  let formula: string | null = null;
  let marketNote: string | null = null;
  let currentPrice = 0;
  let quoteTimestamp = 0;
  const decimals = getPriceDecimals(pair);

  if (pairToBinance[pair]) {
    const binanceInfo = pairToBinance[pair];
    const binanceInterval = binanceTimeframeMapping[timeframe] || '1h';
    const limit = timeframe === 'M1' ? 1000 : 500;
    const hosts = [
      { base: 'https://api.binance.com', label: `Binance API (${binanceInfo.symbol})` },
      { base: 'https://data-api.binance.vision', label: `Binance Backup API (${binanceInfo.symbol})` },
    ];

    let klinesRaw: any = null;
    let tickerRaw: any = null;
    let usedLabel = hosts[0].label;
    let lastErr: any = null;

    for (const host of hosts) {
      try {
        const klinesUrl = `${host.base}/api/v3/klines?symbol=${encodeURIComponent(binanceInfo.symbol)}&interval=${encodeURIComponent(binanceInterval)}&limit=${limit}`;
        const tickerUrl = `${host.base}/api/v3/ticker/24hr?symbol=${encodeURIComponent(binanceInfo.symbol)}`;
        [klinesRaw, tickerRaw] = await Promise.all([
          fetchJsonWithTimeout(klinesUrl),
          fetchJsonWithTimeout(tickerUrl),
        ]);
        usedLabel = host.label;
        lastErr = null;
        break;
      } catch (err: any) {
        lastErr = err;
      }
    }

    if (lastErr || !Array.isArray(klinesRaw) || klinesRaw.length === 0) {
      throw new Error(lastErr?.message || `Resposta inválida da Binance klines para ${binanceInfo.symbol} (principal e reserva falharam)`);
    }

    const rawCandles: ValidCandle[] = klinesRaw.map((k: any[]) => ({
      time: Math.floor(Number(k[0]) / 1000),
      open: Number(Number(k[1]).toFixed(decimals)),
      high: Number(Number(k[2]).toFixed(decimals)),
      low: Number(Number(k[3]).toFixed(decimals)),
      close: Number(Number(k[4]).toFixed(decimals)),
      volume: Number(k[5]) || 0,
    }));

    candles = normalizeCandles(rawCandles);
    const tickerPrice = Number(tickerRaw?.lastPrice);
    const tickerCloseTimeMs = Number(tickerRaw?.closeTime);

    if (!isPositiveFinite(tickerPrice)) {
      throw new Error(`Preço inválido devolvido pela Binance (${binanceInfo.symbol})`);
    }

    currentPrice = Number(tickerPrice.toFixed(decimals));
    quoteTimestamp =
      Number.isFinite(tickerCloseTimeMs) && tickerCloseTimeMs > 0
        ? Math.floor(tickerCloseTimeMs / 1000)
        : candles[candles.length - 1].time;

    sourceName = usedLabel;
    marketNote = `${binanceInfo.name} 24/7 — cotação real em USDT (≈ USD)`;
  } else if (pair === 'XAU/EUR') {
    const xauUrl = `https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=${tfConfig.interval}&range=${tfConfig.range}`;
    const eurUrl = `https://query1.finance.yahoo.com/v8/finance/chart/EURUSD%3DX?interval=${tfConfig.interval}&range=${tfConfig.range}`;

    const [xauData, eurData] = await Promise.all([
      fetchJsonWithTimeout(xauUrl),
      fetchJsonWithTimeout(eurUrl),
    ]);

    const xauResult = xauData?.chart?.result?.[0];
    const eurResult = eurData?.chart?.result?.[0];

    if (!xauResult || !eurResult) {
      throw new Error('Payload inválido para cálculo de XAU/EUR');
    }

    const xauCandles = extractYahooCandles(xauResult, 4);
    const eurCandles = extractYahooCandles(eurResult, 5);
    const eurSeries = eurCandles.map(c => ({ time: c.time, close: c.close }));

    const tfSeconds: Record<string, number> = {
      M1: 120,
      M5: 600,
      M15: 1800,
      M30: 3600,
      H1: 7200,
      H4: 14400,
      D1: 86400,
    };
    const maxDiff = tfSeconds[timeframe] || 3600;

    const combined: ValidCandle[] = [];
    for (const xc of xauCandles) {
      const eurClose = findNearestPriceByTime(eurSeries, xc.time, maxDiff);
      if (eurClose !== null && isPositiveFinite(eurClose)) {
        combined.push({
          time: xc.time,
          open: Number((xc.open / eurClose).toFixed(decimals)),
          high: Number((xc.high / eurClose).toFixed(decimals)),
          low: Number((xc.low / eurClose).toFixed(decimals)),
          close: Number((xc.close / eurClose).toFixed(decimals)),
          volume: xc.volume,
        });
      }
    }

    candles = normalizeCandles(combined);
    if (timeframe === 'H4') {
      candles = aggregateCandlesTo4H(candles, decimals);
    }

    const xauMetaPrice = Number(xauResult.meta?.regularMarketPrice);
    const eurMetaPrice = Number(eurResult.meta?.regularMarketPrice);
    const xauMetaTime = Number(xauResult.meta?.regularMarketTime);
    const eurMetaTime = Number(eurResult.meta?.regularMarketTime);

    if (!isPositiveFinite(xauMetaPrice) || !isPositiveFinite(eurMetaPrice)) {
      const last = candles[candles.length - 1];
      currentPrice = last ? last.close : 0;
    } else {
      currentPrice = Number((xauMetaPrice / eurMetaPrice).toFixed(decimals));
    }

    const times = [xauMetaTime, eurMetaTime].filter(t => Number.isFinite(t) && t > 0);
    quoteTimestamp = times.length > 0 ? Math.min(...times) : candles[candles.length - 1].time;
    sourceName = 'Yahoo Finance — Ouro (futuros GC=F) ÷ EUR/USD';
    formula = 'XAU/EUR = XAU/USD (GC=F) ÷ EUR/USD';
    marketNote = 'Ouro usa contratos futuros COMEX (GC=F); mercado fechado ao fim de semana.';
  } else {
    const symbol = pairToYahoo[pair];
    const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${tfConfig.interval}&range=${tfConfig.range}`;
    const data = await fetchJsonWithTimeout(yahooUrl);
    const result = data?.chart?.result?.[0];

    if (!result) {
      throw new Error('Payload inválido da API Yahoo Finance');
    }

    candles = extractYahooCandles(result, decimals);
    if (timeframe === 'H4') {
      candles = aggregateCandlesTo4H(candles, decimals);
    }

    const metaPrice = Number(result.meta?.regularMarketPrice);
    const metaTime = Number(result.meta?.regularMarketTime);

    currentPrice = isPositiveFinite(metaPrice)
      ? Number(metaPrice.toFixed(decimals))
      : candles[candles.length - 1].close;

    quoteTimestamp =
      Number.isFinite(metaTime) && metaTime > 0
        ? Math.floor(metaTime)
        : candles[candles.length - 1].time;

    if (pair === 'XAU/USD') {
      sourceName = 'Yahoo Finance — Ouro (futuros GC=F)';
      marketNote = 'Ouro usa contratos futuros COMEX (GC=F); mercado fechado ao fim de semana.';
    } else {
      sourceName = `Yahoo Finance (${symbol})`;
      marketNote = 'Mercado Forex fechado ao fim de semana.';
    }
  }

  const audited = sanitizeAndAuditCandles(candles, pair);
  candles = audited.candles;

  if (candles.length < 20) {
    throw new Error(`Velas reais insuficientes (${candles.length} recebidas, mínimo 20)`);
  }
  if (!isPositiveFinite(currentPrice)) {
    throw new Error('Preço atual inválido ou zero');
  }

  const basePayload = {
    pair,
    timeframe,
    currency: pair.split('/')[1] || 'USD',
    source: sourceName,
    formula,
    marketNote,
    currentPrice,
    quoteTimestamp,
    quoteTimestampIso: new Date(quoteTimestamp * 1000).toISOString(),
    lastUpdated: new Date().toISOString(),
    dataQuality: audited.quality,
    candles: candles.slice(timeframe === 'M1' ? -260 : -220),
    allCandlesForBacktest: candles.slice(timeframe === 'M1' ? -1000 : -500),
  };

  cache.set(cacheKey, { cachedAt: Date.now(), bucket: currentBucket, payload: basePayload });
  return basePayload;
  })();

  if (!skipCache) {
    inFlight.set(cacheKey, work);
  }
  try {
    return await work;
  } finally {
    inFlight.delete(cacheKey);
  }
}

app.get('/api/fx', async (req, res) => {
  const pair = String(req.query.pair || 'EUR/USD').trim().toUpperCase();
  const timeframe = String(req.query.timeframe || 'H1').trim().toUpperCase();
  const withMtf = req.query.withMtf === '1' || req.query.withMtf === 'true';
  const skipCache = Boolean(req.query.nocache);
  const startTime = Date.now();

  if (!SUPPORTED_PAIRS.has(pair)) {
    return res.status(503).json({
      error: 'Fonte indisponível',
      detail: `Par não suportado: ${pair}`,
      sourceUnavailable: true,
      candles: [],
    });
  }

  if (!yahooTimeframeMapping[timeframe]) {
    return res.status(400).json({
      error: 'Fonte indisponível',
      detail: `Timeframe inválido: ${timeframe}`,
      sourceUnavailable: true,
      candles: [],
    });
  }

  try {
    const basePayload = await fetchMarketData(pair, timeframe, skipCache);
    let higherTimeframes: Array<{ timeframe: string; candles: ValidCandle[] }> = [];

    if (withMtf) {
      const htfList = HIGHER_TIMEFRAMES[timeframe] || [];
      const results = await Promise.allSettled(
        htfList.map(htf => fetchMarketData(pair, htf, false))
      );
      higherTimeframes = results
        .map((r, idx) =>
          r.status === 'fulfilled' && Array.isArray(r.value.candles) && r.value.candles.length >= 30
            ? { timeframe: htfList[idx], candles: r.value.candles }
            : null
        )
        .filter((x): x is { timeframe: string; candles: ValidCandle[] } => x !== null);
    }

    const latencyMs = Date.now() - startTime;
    const serverUnixTime = Math.floor(Date.now() / 1000);
    const dataAgeSeconds = Math.max(0, serverUnixTime - basePayload.quoteTimestamp);
    const isStale = dataAgeSeconds > STALE_THRESHOLD_SECONDS;

    return res.json({
      ...basePayload,
      higherTimeframes,
      serverUnixTime,
      latencyMs,
      dataAgeSeconds,
      isStale,
      isDelayed: isStale,
      statusMessage: isStale ? 'Dados desatualizados' : 'Ao vivo',
    });
  } catch (err: any) {
    return res.status(503).json({
      error: 'Fonte indisponível',
      detail: err?.message || 'Falha na ligação com a fonte real de mercado',
      sourceUnavailable: true,
      isStale: true,
      isDelayed: true,
      latencyMs: Date.now() - startTime,
      candles: [],
    });
  }
});

// Real Gemini Vision classification + chart analysis endpoint
app.post('/api/ai-analyze', async (req, res) => {
  try {
    const { imageBase64, mimeType, pair, timeframe } = req.body || {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Nenhuma imagem fornecida.',
      });
    }

    let extractedMime = typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/png';
    let cleanBase64 = imageBase64.trim();

    const dataUrlMatch = cleanBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (dataUrlMatch) {
      extractedMime = dataUrlMatch[1];
      cleanBase64 = dataUrlMatch[2];
    }

    const allowedMimes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
    if (!allowedMimes.has(extractedMime)) {
      return res.status(400).json({
        success: false,
        error: `Formato de imagem não suportado: ${extractedMime}`,
      });
    }
    if (extractedMime === 'image/jpg') {
      extractedMime = 'image/jpeg';
    }

    if (cleanBase64.length < 100) {
      return res.status(200).json({
        success: true,
        isTradingChart: false,
        message: 'Isto não parece ser um gráfico de trading',
        imageType: 'Imagem inválida ou demasiado pequena',
        analysis: null,
      });
    }

    if (!ai) {
      return res.status(503).json({
        success: false,
        error: 'GEMINI_API_KEY não está configurada no servidor.',
      });
    }

    const targetPair = typeof pair === 'string' ? pair : '';
    const targetTf = typeof timeframe === 'string' ? timeframe : '';

    const systemInstruction = [
      'És um classificador visual e analista técnico rigoroso para uma plataforma de trading que envolve dinheiro real.',
      'REGRA 1 (OBRIGATÓRIA): Primeiro classifica se a imagem é GENUINAMENTE um gráfico de trading financeiro (velas japonesas, barras OHLC ou gráfico de preços com eixo de preço/tempo ou interface de plataforma de trading).',
      'Se NÃO for um gráfico de trading (ex.: cor sólida, selfie, pessoa, animal, paisagem, objeto, meme, texto, chat, fatura, ecrã em branco, imagem borrada ou irreconhecível), define OBRIGATORIAMENTE isTradingChart = false, message = "Isto não parece ser um gráfico de trading", explanation = "Isto não parece ser um gráfico de trading. Aponte a câmara ou envie uma captura de ecrã de um gráfico de velas/preços.", recommendation = "SEM SINAL", confidenceScore = 0, keySupport = 0, keyResistance = 0, trend = "", candlestickPattern = "", detectedPair = "", detectedTimeframe = "".',
      'REGRA 2: Apenas se isTradingChart = true, descreve SOMENTE o que é realmente visível na imagem. Nunca inventes preços, pares ou padrões que não consigas ler com clareza. Se não houver sinal claro ou o par não for legível, usa string vazia "" ou recommendation = "SEM SINAL".',
      'Responde sempre em Português.',
    ].join('\n');

    const promptText = `Classifica primeiro: isto é um gráfico de trading? Contexto atual selecionado na app (usa apenas como referência, NÃO assumes que a imagem é desse par se não estiver escrito na imagem): par=${targetPair || 'desconhecido'}, timeframe=${targetTf || 'desconhecido'}.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: extractedMime as any,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            isTradingChart: {
              type: 'boolean',
              description: 'true somente se a imagem mostrar claramente um gráfico de trading/preços financeiro.',
            },
            imageType: {
              type: 'string',
              description: 'Descrição curta do que a imagem realmente mostra.',
            },
            message: {
              type: 'string',
              description: 'Se isTradingChart for false, exatamente: Isto não parece ser um gráfico de trading',
            },
            detectedPair: {
              type: 'string',
              description: 'Par legível na imagem (ex.: EUR/USD, XAU/USD, BTC/USD) ou vazio.',
            },
            detectedTimeframe: {
              type: 'string',
              description: 'Timeframe legível na imagem (M1, M5, M15, M30, H1, H4, D1) ou vazio.',
            },
            trend: {
              type: 'string',
              description: 'ALTA, BAIXA, LATERAL ou vazio se não for gráfico.',
            },
            candlestickPattern: {
              type: 'string',
              description: 'Padrão de velas realmente visível, ou vazio.',
            },
            keySupport: {
              type: 'number',
              description: 'Suporte legível no eixo de preços, ou 0 se não legível.',
            },
            keyResistance: {
              type: 'number',
              description: 'Resistência legível no eixo de preços, ou 0 se não legível.',
            },
            confidenceScore: {
              type: 'number',
              description: 'Confiança visual de 0 a 100 (0 se não for gráfico).',
            },
            recommendation: {
              type: 'string',
              enum: ['COMPRA', 'VENDA', 'SEM SINAL'],
              description: 'Recomendação visual conservadora.',
            },
            explanation: {
              type: 'string',
              description: 'Explicação honesta e objetiva em português.',
            },
          },
          required: [
            'isTradingChart',
            'imageType',
            'message',
            'detectedPair',
            'detectedTimeframe',
            'trend',
            'candlestickPattern',
            'keySupport',
            'keyResistance',
            'confidenceScore',
            'recommendation',
            'explanation',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Resposta vazia do serviço de visão Gemini.');
    }

    const parsed = JSON.parse(rawText);

    if (!parsed.isTradingChart) {
      return res.json({
        success: true,
        isTradingChart: false,
        message: 'Isto não parece ser um gráfico de trading',
        imageType: parsed.imageType || 'Imagem que não é gráfico',
        analysis: null,
      });
    }

    return res.json({
      success: true,
      isTradingChart: true,
      message: parsed.message || 'Gráfico de trading identificado.',
      imageType: parsed.imageType || 'Gráfico de trading',
      source: 'Gemini Vision (gemini-helium)',
      analysis: {
        detectedPair: parsed.detectedPair || null,
        detectedTimeframe: parsed.detectedTimeframe || null,
        trend: parsed.trend || 'INDETERMINADA',
        candlestickPattern: parsed.candlestickPattern || 'Nenhum padrão claro',
        keySupport: parsed.keySupport > 0 ? parsed.keySupport : null,
        keyResistance: parsed.keyResistance > 0 ? parsed.keyResistance : null,
        confidenceScore: Math.max(0, Math.min(100, Number(parsed.confidenceScore) || 0)),
        recommendation: parsed.recommendation || 'SEM SINAL',
        explanation: parsed.explanation || 'Sem explicação adicional.',
      },
    });
  } catch (error: any) {
    console.error('Vision Error:', error);
    const status = Number(error?.status) || Number(error?.code) || 500;
    const httpStatus = status >= 400 && status < 600 ? status : 500;
    return res.status(httpStatus).json({
      success: false,
      error: error?.message || 'Erro ao processar imagem na API Gemini.',
    });
  }
});

async function startServer() {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });

  app.use(vite.middlewares);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FX Radar server running on http://localhost:${PORT}`);
  });
}

startServer();
