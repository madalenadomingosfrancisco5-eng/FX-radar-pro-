import {
  Candle,
  PivotLevels,
  MACDResult,
  ADXResult,
  BollingerBandsResult,
  VolumeAnalysis,
  VolatilityState,
  TimeframeBiasSummary,
  HistoricalConfidence,
  IndicatorResult,
  IndicatorBreakdownItem,
  AnalysisLevels,
  AnalysisReport,
  BacktestTrade,
  EquityCurvePoint,
  BacktestResult,
  SetupCheckItem,
} from './types';

export type {
  Candle,
  PivotLevels,
  MACDResult,
  ADXResult,
  BollingerBandsResult,
  VolumeAnalysis,
  VolatilityState,
  TimeframeBiasSummary,
  HistoricalConfidence,
  IndicatorResult,
  IndicatorBreakdownItem,
  AnalysisLevels,
  AnalysisReport,
  BacktestTrade,
  EquityCurvePoint,
  BacktestResult,
};

export const TIMEFRAME_SECONDS: Record<string, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
  D1: 86400,
};

// Minimum number of closed historical trades required before showing a real confidence %
export const MIN_CONFIDENCE_SAMPLE = 20;

export function getPriceDecimals(pair: string): number {
  const upper = pair.toUpperCase();
  if (
    upper.includes('JPY') ||
    upper.includes('XAU') ||
    upper.includes('BTC') ||
    upper.includes('ETH') ||
    upper.includes('SOL')
  ) {
    return 2;
  }
  return 5;
}

export function getPipConfig(pair: string): { factor: number; unitLabel: string } {
  const upper = pair.toUpperCase();
  if (upper.includes('BTC') || upper.includes('ETH') || upper.includes('SOL')) {
    return { factor: 1, unitLabel: 'USD' };
  }
  if (upper.includes('XAU')) return { factor: 0.1, unitLabel: 'pts' };
  if (upper.includes('JPY')) return { factor: 0.01, unitLabel: 'pips' };
  return { factor: 0.0001, unitLabel: 'pips' };
}

/**
 * Strictly keep ONLY completed/closed candles.
 * Excludes still-forming candles (openTime + duration > nowUnix) and Yahoo trailing partial tick stubs.
 */
export function filterClosedCandles(
  candles: Candle[],
  timeframe: string,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000)
): Candle[] {
  const tf = timeframe.toUpperCase();
  const duration = TIMEFRAME_SECONDS[tf] || 3600;
  let closed = candles
    .filter(c => c && Number.isFinite(c.time) && c.close > 0 && c.time + duration <= nowUnixSeconds)
    .sort((a, b) => a.time - b.time);

  // For M1, exclude trailing Yahoo off-grid live tick stubs (e.g. :07s) when feed is minute-aligned
  if (tf === 'M1' && closed.length >= 10) {
    const alignedCount = closed.filter(c => c.time % 60 === 0).length;
    if (alignedCount / closed.length >= 0.8) {
      closed = closed.filter(c => c.time % 60 === 0);
    }
  }

  // Guard against duplicate off-grid stub bars separated by less than 10% of the timeframe duration
  const minGap = Math.max(60, Math.floor(duration * 0.1));
  const cleaned: Candle[] = [];
  for (const c of closed) {
    if (cleaned.length > 0 && c.time - cleaned[cleaned.length - 1].time < minGap) {
      continue;
    }
    cleaned.push(c);
  }
  return cleaned;
}

export function calculateSMA(candles: Candle[], period: number): number[] {
  const closes = candles.map(c => c.close);
  const smaArray: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < period - 1) {
      smaArray.push(closes[i]);
    } else {
      let sum = 0;
      for (let j = 0; j < period; j++) {
        sum += closes[i - j];
      }
      smaArray.push(sum / period);
    }
  }
  return smaArray;
}

export function calculateEMA(candles: Candle[], period: number): number[] {
  const closes = candles.map(c => c.close);
  const k = 2 / (period + 1);
  const emaArray: number[] = [];
  let prevEMA = closes[0] || 0;

  for (let i = 0; i < closes.length; i++) {
    if (i === 0) {
      prevEMA = closes[0];
    } else {
      prevEMA = closes[i] * k + prevEMA * (1 - k);
    }
    emaArray.push(prevEMA);
  }
  return emaArray;
}

export function calculateRSI(candles: Candle[], period: number = 14): number[] {
  const closes = candles.map(c => c.close);
  const rsi: number[] = new Array(closes.length).fill(50);
  if (closes.length < period + 1) return rsi;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period; i < closes.length; i++) {
    if (i > period) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }

    if (avgLoss === 0) {
      rsi[i] = avgGain === 0 ? 50 : 100;
    } else {
      const rs = avgGain / avgLoss;
      rsi[i] = 100 - 100 / (1 + rs);
    }
  }
  return rsi;
}

export function calculateMACD(candles: Candle[]): MACDResult {
  const ema12 = calculateEMA(candles, 12);
  const ema26 = calculateEMA(candles, 26);
  const macdLine: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    macdLine.push(ema12[i] - ema26[i]);
  }

  const k = 2 / (9 + 1);
  const signalLine: number[] = [];
  let prevSignal = macdLine[0] || 0;
  for (let i = 0; i < macdLine.length; i++) {
    if (i === 0) {
      prevSignal = macdLine[0];
    } else {
      prevSignal = macdLine[i] * k + prevSignal * (1 - k);
    }
    signalLine.push(prevSignal);
  }

  const histogram: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    histogram.push(macdLine[i] - signalLine[i]);
  }

  return { macdLine, signalLine, histogram };
}

export function calculateADX(candles: Candle[], period: number = 14): ADXResult {
  const n = candles.length;
  const adx = new Array<number>(n).fill(0);
  const plusDI = new Array<number>(n).fill(0);
  const minusDI = new Array<number>(n).fill(0);
  if (n < period * 2) return { adx, plusDI, minusDI };

  const tr: number[] = [0];
  const plusDM: number[] = [0];
  const minusDM: number[] = [0];

  for (let i = 1; i < n; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;

    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
    tr.push(
      Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prev.close),
        Math.abs(curr.low - prev.close)
      )
    );
  }

  let smoothTR = 0;
  let smoothPlusDM = 0;
  let smoothMinusDM = 0;

  for (let i = 1; i <= period; i++) {
    smoothTR += tr[i];
    smoothPlusDM += plusDM[i];
    smoothMinusDM += minusDM[i];
  }

  const dxArr = new Array<number>(n).fill(0);

  for (let i = period; i < n; i++) {
    if (i > period) {
      smoothTR = smoothTR - smoothTR / period + tr[i];
      smoothPlusDM = smoothPlusDM - smoothPlusDM / period + plusDM[i];
      smoothMinusDM = smoothMinusDM - smoothMinusDM / period + minusDM[i];
    }

    const pdi = smoothTR > 0 ? (smoothPlusDM / smoothTR) * 100 : 0;
    const mdi = smoothTR > 0 ? (smoothMinusDM / smoothTR) * 100 : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;

    const diSum = pdi + mdi;
    dxArr[i] = diSum > 0 ? (Math.abs(pdi - mdi) / diSum) * 100 : 0;
  }

  let adxVal = 0;
  for (let i = period; i < period * 2; i++) {
    adxVal += dxArr[i];
  }
  adxVal /= period;
  adx[period * 2 - 1] = adxVal;

  for (let i = period * 2; i < n; i++) {
    adxVal = (adxVal * (period - 1) + dxArr[i]) / period;
    adx[i] = adxVal;
  }

  return { adx, plusDI, minusDI };
}

function calculateBollingerBands(
  candles: Candle[],
  period: number = 20,
  stdDevMultiplier: number = 2
): BollingerBandsResult {
  const closes = candles.map(c => c.close);
  const sma = calculateSMA(candles, period);
  const upper: number[] = [];
  const lower: number[] = [];
  const bandwidthPct: number[] = [];

  for (let i = 0; i < closes.length; i++) {
    if (i < period - 1) {
      upper.push(closes[i]);
      lower.push(closes[i]);
      bandwidthPct.push(0);
    } else {
      let sumSqDiff = 0;
      const mean = sma[i];
      for (let j = 0; j < period; j++) {
        const diff = closes[i - j] - mean;
        sumSqDiff += diff * diff;
      }
      const stdev = Math.sqrt(sumSqDiff / period);
      const u = mean + stdDevMultiplier * stdev;
      const l = mean - stdDevMultiplier * stdev;
      upper.push(u);
      lower.push(l);
      bandwidthPct.push(mean > 0 ? ((u - l) / mean) * 100 : 0);
    }
  }
  return { upper, middle: sma, lower, bandwidthPct };
}

function calculateATR(candles: Candle[], period: number = 14): number[] {
  const atr: number[] = [];
  if (candles.length === 0) return atr;

  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i === 0) {
      trs.push(c.high - c.low);
    } else {
      const prevClose = candles[i - 1].close;
      trs.push(
        Math.max(
          c.high - c.low,
          Math.abs(c.high - prevClose),
          Math.abs(c.low - prevClose)
        )
      );
    }
  }

  let currentATR = trs.slice(0, period).reduce((a, b) => a + b, 0) / Math.min(period, trs.length);
  for (let i = 0; i < trs.length; i++) {
    if (i >= period) {
      currentATR = (currentATR * (period - 1) + trs[i]) / period;
    }
    atr.push(currentATR);
  }
  return atr;
}

function calculatePivotPoints(candles: Candle[]): PivotLevels {
  if (candles.length < 2) {
    const p = candles[candles.length - 1]?.close || 1.0;
    return { pivot: p, r1: p * 1.002, r2: p * 1.004, s1: p * 0.998, s2: p * 0.996 };
  }
  const prev = candles[candles.length - 1];
  const pivot = (prev.high + prev.low + prev.close) / 3;
  const r1 = 2 * pivot - prev.low;
  const s1 = 2 * pivot - prev.high;
  const r2 = pivot + (prev.high - prev.low);
  const s2 = pivot - (prev.high - prev.low);

  return { pivot, r1, r2, s1, s2 };
}

function findSupportResistanceAtIndex(candles: Candle[], evalIdx: number) {
  if (candles.length === 0 || evalIdx < 0) return { support: 0, resistance: 0 };
  const count = evalIdx + 1;
  // Exclude the latest evaluated bar when searching prior swing high/low so breakout distance is honest
  const endIdx = count >= 10 ? evalIdx : count;
  const startIdx = Math.max(0, endIdx - 30);
  let support = Infinity;
  let resistance = -Infinity;
  for (let k = startIdx; k < endIdx; k++) {
    if (candles[k].low < support) support = candles[k].low;
    if (candles[k].high > resistance) resistance = candles[k].high;
  }
  return {
    support: Number.isFinite(support) ? support : candles[evalIdx].low,
    resistance: Number.isFinite(resistance) ? resistance : candles[evalIdx].high,
  };
}

function findSupportResistance(candles: Candle[]) {
  return findSupportResistanceAtIndex(candles, candles.length - 1);
}

function calculatePivotPointsAtIndex(candles: Candle[], evalIdx: number): PivotLevels {
  if (evalIdx < 1) {
    const p = candles[Math.max(0, evalIdx)]?.close || 1.0;
    return { pivot: p, r1: p * 1.002, r2: p * 1.004, s1: p * 0.998, s2: p * 0.996 };
  }
  const prev = candles[evalIdx];
  const pivot = (prev.high + prev.low + prev.close) / 3;
  const r1 = 2 * pivot - prev.low;
  const s1 = 2 * pivot - prev.high;
  const r2 = pivot + (prev.high - prev.low);
  const s2 = pivot - (prev.high - prev.low);
  return { pivot, r1, r2, s1, s2 };
}

function detectPriceAction(curr: Candle, prev: Candle | null, atrVal: number): string {
  const body = Math.abs(curr.close - curr.open);
  const range = curr.high - curr.low;
  if (range <= 0) return 'Consolidação / Sem Amplitude';

  const upperShadow = curr.high - Math.max(curr.close, curr.open);
  const lowerShadow = Math.min(curr.close, curr.open) - curr.low;
  const bodyRatio = body / range;

  if (lowerShadow >= range * 0.6 && bodyRatio <= 0.3 && upperShadow <= range * 0.2) {
    return 'Pin Bar de Alta (Rejeição Inferior)';
  }
  if (upperShadow >= range * 0.6 && bodyRatio <= 0.3 && lowerShadow <= range * 0.2) {
    return 'Pin Bar de Baixa (Rejeição Superior)';
  }

  if (prev) {
    const prevBody = Math.abs(prev.close - prev.open);
    const isBullish = curr.close > curr.open;
    const isBearish = curr.close < curr.open;
    const prevBullish = prev.close > prev.open;
    const prevBearish = prev.close < prev.open;

    if (isBullish && prevBearish && curr.open <= prev.close && curr.close >= prev.open && body >= prevBody * 1.1) {
      return 'Engolfo de Alta';
    }
    if (isBearish && prevBullish && curr.open >= prev.close && curr.close <= prev.open && body >= prevBody * 1.1) {
      return 'Engolfo de Baixa';
    }
  }

  if (bodyRatio <= 0.12) {
    return 'Doji (Indecisão)';
  }

  if (bodyRatio >= 0.7 && atrVal > 0 && range >= atrVal * 0.85) {
    return curr.close > curr.open ? 'Impulso de Alta' : 'Impulso de Baixa';
  }

  return 'Consolidação / Neutro';
}

export function computeIndicators(candles: Candle[]): IndicatorResult {
  const sma20 = calculateSMA(candles, 20);
  const sma50 = calculateSMA(candles, 50);
  const sma200 = calculateSMA(candles, 200);
  const ema20 = calculateEMA(candles, 20);
  const ema50 = calculateEMA(candles, 50);
  const ema200 = calculateEMA(candles, 200);
  const rsi14 = calculateRSI(candles, 14);
  const macd = calculateMACD(candles);
  const adx14 = calculateADX(candles, 14);
  const bollinger = calculateBollingerBands(candles);
  const atr14 = calculateATR(candles);
  const pivots = calculatePivotPoints(candles);
  const sr = findSupportResistance(candles);

  const lastIdx = candles.length - 1;
  const evalCandle = candles[lastIdx];
  const prevCandle = lastIdx > 0 ? candles[lastIdx - 1] : null;
  const evalATR = atr14[lastIdx] || 0;

  const priceActionPattern = detectPriceAction(evalCandle, prevCandle, evalATR);
  const evaluatedDate = new Date(
    evalCandle.time > 10000000000 ? evalCandle.time : evalCandle.time * 1000
  );

  const recentVolWindow = candles.slice(Math.max(0, lastIdx - 20), lastIdx + 1);
  const nonZeroVols = recentVolWindow.filter(c => (c.volume || 0) > 0).length;
  const hasRealVolume = nonZeroVols >= Math.ceil(recentVolWindow.length * 0.4);
  const currentVolume = evalCandle.volume || 0;
  const avgVolume =
    recentVolWindow.length > 0
      ? recentVolWindow.reduce((sum, c) => sum + (c.volume || 0), 0) / recentVolWindow.length
      : 0;
  const isHighVolume = hasRealVolume && avgVolume > 0 && currentVolume > avgVolume * 1.25;
  const volumeDescription = !hasRealVolume
    ? 'N/D (fonte sem volume real)'
    : isHighVolume
    ? 'Volume Alto (acima da média 20v)'
    : 'Volume Normal';

  const evalRange = evalCandle.high - evalCandle.low;
  let buyerPressurePct = 50;
  let sellerPressurePct = 50;
  if (evalRange > 0) {
    buyerPressurePct = Math.round(((evalCandle.close - evalCandle.low) / evalRange) * 100);
    sellerPressurePct = 100 - buyerPressurePct;
  }

  const lastADX = adx14.adx[lastIdx] || 0;
  const lastRSI = rsi14[lastIdx] || 50;
  const bwWindow = bollinger.bandwidthPct.slice(Math.max(0, lastIdx - 20), lastIdx);
  const avgBw = bwWindow.length > 0 ? bwWindow.reduce((s, v) => s + v, 0) / bwWindow.length : 0;
  const currBw = bollinger.bandwidthPct[lastIdx] || 0;
  const isSqueeze = avgBw > 0 && currBw < avgBw * 0.72;

  let volatilityState: VolatilityState = 'Lateral / Consolidação';
  if (lastADX >= 28) {
    volatilityState = 'Tendência Forte';
  } else if (lastADX >= 20) {
    volatilityState = 'Tendência Moderada';
  } else if (isSqueeze) {
    volatilityState = 'Compressão (Squeeze)';
  } else if (lastRSI >= 75 || lastRSI <= 25) {
    volatilityState = 'Alta Volatilidade';
  }

  return {
    sma20,
    sma50,
    sma200,
    ema20,
    ema50,
    ema200,
    rsi14,
    macd,
    adx14,
    bollinger,
    atr14,
    pivots,
    priceActionPattern,
    evaluatedCandleIso: evaluatedDate.toISOString(),
    supports: [sr.support],
    resistances: [sr.resistance],
    buyerPressurePct,
    sellerPressurePct,
    volumeAnalysis: {
      hasRealVolume,
      currentVolume: Number(currentVolume.toFixed(2)),
      averageVolume: Number(avgVolume.toFixed(2)),
      isHighVolume,
      volumeDescription,
    },
    volatilityState,
    lastCandleDateStr: evaluatedDate.toUTCString(),
    lastCandleTimestamp: evaluatedDate.getTime(),
  };
}

export function summarizeTimeframeBias(
  candles: Candle[],
  timeframe: string,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000)
): TimeframeBiasSummary | null {
  const closed = filterClosedCandles(candles, timeframe, nowUnixSeconds);
  if (closed.length < 30) return null;

  const ind = computeIndicators(closed);
  const idx = closed.length - 1;
  const price = closed[idx].close;
  const ema20 = ind.ema20[idx];
  const ema50 = ind.ema50[idx];
  const ema200 = ind.ema200[idx];
  const rsi14 = ind.rsi14[idx];
  const adx14 = ind.adx14.adx[idx];
  const plusDI = ind.adx14.plusDI[idx];
  const minusDI = ind.adx14.minusDI[idx];

  let bias: 'Alta' | 'Baixa' | 'Neutro' = 'Neutro';
  if (price > ema20 && ema20 > ema50 && (price > ema200 || plusDI > minusDI)) {
    bias = 'Alta';
  } else if (price < ema20 && ema20 < ema50 && (price < ema200 || minusDI > plusDI)) {
    bias = 'Baixa';
  } else if (price > ema50 && ema50 > ema200 && rsi14 >= 50) {
    bias = 'Alta';
  } else if (price < ema50 && ema50 < ema200 && rsi14 <= 50) {
    bias = 'Baixa';
  }

  return {
    timeframe,
    bias,
    price,
    ema20,
    ema50,
    ema200,
    rsi14: Number(rsi14.toFixed(1)),
    adx14: Number(adx14.toFixed(1)),
    candlesCount: closed.length,
    lastCandleIso: new Date(closed[idx].time * 1000).toISOString(),
  };
}

interface RuleEvaluation {
  score: number;
  bias: 'Alta' | 'Baixa' | 'Neutro';
  recommendation: 'COMPRA' | 'VENDA' | 'AGUARDAR' | 'SEM SINAL';
  signalQuality: 'Forte' | 'Moderado' | 'Sem Sinal';
  failureReason: string | null;
  filtersTriggered: string[];
  reasonsFor: string[];
  breakdown: IndicatorBreakdownItem[];
  levels: AnalysisLevels;
  lastClosedCandleIso: string;
  adxValue: number;
  plusDI: number;
  minusDI: number;
  rsiValue: number;
  buyerPressurePct: number;
  sellerPressurePct: number;
  priceActionPattern: string;
  volumeAnalysis: VolumeAnalysis;
  volatilityState: VolatilityState;
  setupType: 'Tendência + Pullback' | 'Impulso / Rompimento' | 'Sem Setup';
  distanceToEma20Atr: number;
  setupChecks: SetupCheckItem[];
  signalSummary: string;
}

/**
 * Pure deterministic, STRICTLY CAUSAL rule evaluation at index `lastIdx` over precomputed indicator arrays.
 * Zero look-ahead: reads only indices <= lastIdx.
 * Used identically for both live signal generation and O(N) historical backtest validation.
 */
function evaluateRuleAtIndex(
  closedCandles: Candle[],
  ind: IndicatorResult,
  lastIdx: number,
  pair: string,
  timeframe: string,
  mtfConfirmations: TimeframeBiasSummary[] = []
): RuleEvaluation {
  const evalBar = closedCandles[lastIdx];
  const prevBar = lastIdx > 0 ? closedCandles[lastIdx - 1] : null;
  const currentPrice = evalBar.close;
  const decimals = getPriceDecimals(pair);
  const { factor: pipFactor, unitLabel } = getPipConfig(pair);

  const e20 = ind.ema20[lastIdx];
  const e20Prev = ind.ema20[Math.max(0, lastIdx - 3)];
  const e50 = ind.ema50[lastIdx];
  const e200 = ind.ema200[lastIdx];
  const e200Prev = ind.ema200[Math.max(0, lastIdx - 10)];
  const rsi = ind.rsi14[lastIdx];
  const rsiPrev = ind.rsi14[Math.max(0, lastIdx - 1)];
  const hist = ind.macd.histogram[lastIdx];
  const histPrev = ind.macd.histogram[Math.max(0, lastIdx - 1)];
  const adx = ind.adx14.adx[lastIdx];
  const plusDI = ind.adx14.plusDI[lastIdx];
  const minusDI = ind.adx14.minusDI[lastIdx];
  const atr = ind.atr14[lastIdx] || Math.abs(currentPrice * 0.002);

  // Average ATR over prior 20 bars (strictly causal)
  let atrSum = 0;
  let atrCount = 0;
  for (let k = Math.max(0, lastIdx - 20); k < lastIdx; k++) {
    atrSum += ind.atr14[k] || 0;
    atrCount += 1;
  }
  const avgAtr20 = atrCount > 0 ? atrSum / atrCount : atr;

  // Strictly causal volume analysis at lastIdx
  const volStart = Math.max(0, lastIdx - 20);
  const volWindowLen = lastIdx - volStart + 1;
  let nonZeroVols = 0;
  let volSum = 0;
  for (let k = volStart; k <= lastIdx; k++) {
    const v = closedCandles[k].volume || 0;
    if (v > 0) nonZeroVols += 1;
    volSum += v;
  }
  const hasRealVolume = nonZeroVols >= Math.ceil(volWindowLen * 0.4);
  const currentVolume = evalBar.volume || 0;
  const avgVolume = volWindowLen > 0 ? volSum / volWindowLen : 0;
  const isHighVolume = hasRealVolume && avgVolume > 0 && currentVolume > avgVolume * 1.25;
  const volumeAnalysis: VolumeAnalysis = {
    hasRealVolume,
    currentVolume: Number(currentVolume.toFixed(2)),
    averageVolume: Number(avgVolume.toFixed(2)),
    isHighVolume,
    volumeDescription: !hasRealVolume
      ? 'N/D (fonte sem volume real)'
      : isHighVolume
      ? 'Volume Alto (acima da média 20v)'
      : 'Volume Normal',
  };

  // Strictly causal price action, pressure, squeeze, and S/R at lastIdx
  const pa = detectPriceAction(evalBar, prevBar, atr);
  const evalRange = evalBar.high - evalBar.low;
  const evalBody = Math.abs(evalBar.close - evalBar.open);
  const buyerPressurePct = evalRange > 0 ? Math.round(((evalBar.close - evalBar.low) / evalRange) * 100) : 50;
  const sellerPressurePct = 100 - buyerPressurePct;

  const bwStart = Math.max(0, lastIdx - 20);
  let bwSum = 0;
  let bwCount = 0;
  for (let k = bwStart; k < lastIdx; k++) {
    bwSum += ind.bollinger.bandwidthPct[k] || 0;
    bwCount += 1;
  }
  const avgBw = bwCount > 0 ? bwSum / bwCount : 0;
  const currBw = ind.bollinger.bandwidthPct[lastIdx] || 0;
  const isSqueeze = avgBw > 0 && currBw < avgBw * 0.72;

  let volatilityState: VolatilityState = 'Lateral / Consolidação';
  if (adx >= 28) volatilityState = 'Tendência Forte';
  else if (adx >= 20) volatilityState = 'Tendência Moderada';
  else if (isSqueeze) volatilityState = 'Compressão (Squeeze)';
  else if (rsi >= 75 || rsi <= 25 || (avgAtr20 > 0 && atr > avgAtr20 * 2.0)) volatilityState = 'Alta Volatilidade';

  const sr = findSupportResistanceAtIndex(closedCandles, lastIdx);
  const pivots = calculatePivotPointsAtIndex(closedCandles, lastIdx);
  const supportDistance = Math.max(0, currentPrice - sr.support);
  const resistanceDistance = Math.max(0, sr.resistance - currentPrice);
  const supportDistancePips = Math.round(supportDistance / pipFactor);
  const resistanceDistancePips = Math.round(resistanceDistance / pipFactor);
  const distanceToEma20Atr = atr > 0 ? Number((Math.abs(currentPrice - e20) / atr).toFixed(2)) : 0;

  let rawBias: 'Alta' | 'Baixa' | 'Neutro' = 'Neutro';
  if (currentPrice > e20 && e20 > e50) {
    rawBias = 'Alta';
  } else if (currentPrice < e20 && e20 < e50) {
    rawBias = 'Baixa';
  } else if (plusDI > minusDI && currentPrice > e50 && adx >= 18) {
    rawBias = 'Alta';
  } else if (minusDI > plusDI && currentPrice < e50 && adx >= 18) {
    rawBias = 'Baixa';
  }

  const reasonsFor: string[] = [];
  const filtersTriggered: string[] = [];

  // 1. Trend Structure & EMAs (25 pts)
  let maScore = 0;
  const emaSlopeUp = e20 > e20Prev;
  const emaSlopeDown = e20 < e20Prev;
  const ema200Supporting =
    (rawBias === 'Alta' && e200 >= e200Prev * 0.9999) ||
    (rawBias === 'Baixa' && e200 <= e200Prev * 1.0001);
  if (rawBias === 'Alta') {
    if (currentPrice > e20 && e20 > e50) {
      maScore += 12;
      reasonsFor.push(`Fecho acima de EMA20 (${e20.toFixed(decimals)}) e EMA50 (${e50.toFixed(decimals)})`);
    }
    if (currentPrice > e200 && e50 > e200) {
      maScore += 8;
      reasonsFor.push(`Estrutura macro altista acima da EMA200 (${e200.toFixed(decimals)})`);
    } else if (currentPrice > e200) {
      maScore += 4;
    }
    if (emaSlopeUp) {
      maScore += 5;
      reasonsFor.push('EMA20 com inclinação positiva');
    }
  } else if (rawBias === 'Baixa') {
    if (currentPrice < e20 && e20 < e50) {
      maScore += 12;
      reasonsFor.push(`Fecho abaixo de EMA20 (${e20.toFixed(decimals)}) e EMA50 (${e50.toFixed(decimals)})`);
    }
    if (currentPrice < e200 && e50 < e200) {
      maScore += 8;
      reasonsFor.push(`Estrutura macro baixista abaixo da EMA200 (${e200.toFixed(decimals)})`);
    } else if (currentPrice < e200) {
      maScore += 4;
    }
    if (emaSlopeDown) {
      maScore += 5;
      reasonsFor.push('EMA20 com inclinação negativa');
    }
  }

  // 2. ADX Trend Strength & DI direction (20 pts)
  let adxScore = 0;
  const diAligned =
    (rawBias === 'Alta' && plusDI > minusDI) ||
    (rawBias === 'Baixa' && minusDI > plusDI);
  if (adx >= 25) adxScore += 12;
  else if (adx >= 20) adxScore += 8;
  else if (adx >= 18) adxScore += 4;
  if (diAligned) {
    adxScore += 8;
    reasonsFor.push(
      `ADX ${adx.toFixed(1)} com ${rawBias === 'Alta' ? '+DI' : '-DI'} dominante (+DI ${plusDI.toFixed(1)} / -DI ${minusDI.toFixed(1)})`
    );
  }

  // 3. Momentum: RSI + MACD histogram & acceleration (20 pts)
  let momScore = 0;
  const rsiHealthy =
    (rawBias === 'Alta' && rsi >= 48 && rsi <= 68) ||
    (rawBias === 'Baixa' && rsi <= 52 && rsi >= 32);
  const rsiTurningWithBias =
    (rawBias === 'Alta' && rsi >= rsiPrev) ||
    (rawBias === 'Baixa' && rsi <= rsiPrev);
  const macdAligned =
    (rawBias === 'Alta' && hist > 0) || (rawBias === 'Baixa' && hist < 0);
  const macdAccelerating =
    (rawBias === 'Alta' && hist > histPrev) || (rawBias === 'Baixa' && hist < histPrev);

  if (rsiHealthy) {
    momScore += 6;
    if (rsiTurningWithBias) momScore += 4;
    reasonsFor.push(`RSI(14) em zona saudável (${rsi.toFixed(1)})`);
  }
  if (macdAligned) {
    momScore += 6;
    if (macdAccelerating) momScore += 4;
    reasonsFor.push(`MACD histograma a confirmar ${rawBias.toLowerCase()}${macdAccelerating ? ' e a acelerar' : ''}`);
  }

  // 4. Price Action on closed candle (15 pts)
  let paScore = 4;
  const bullishPA =
    pa.includes('Pin Bar de Alta') || pa.includes('Engolfo de Alta') || pa.includes('Impulso de Alta');
  const bearishPA =
    pa.includes('Pin Bar de Baixa') || pa.includes('Engolfo de Baixa') || pa.includes('Impulso de Baixa');
  if ((rawBias === 'Alta' && bullishPA) || (rawBias === 'Baixa' && bearishPA)) {
    paScore = pa.includes('Impulso') ? 12 : 15;
    reasonsFor.push(`Price Action na última vela fechada: ${pa}`);
  } else if (pa.includes('Doji')) {
    paScore = 2;
  } else if ((rawBias === 'Alta' && bearishPA) || (rawBias === 'Baixa' && bullishPA)) {
    paScore = 0;
  } else if (rawBias !== 'Neutro') {
    paScore = 6;
  }

  // 5. Real Higher-Timeframe Confirmation (20 pts — only counted if fetched)
  const hasMtf = mtfConfirmations.length > 0;
  let mtfScore = 0;
  let mtfValue = 'Não consultado';
  let mtfExplanation = 'Sem timeframes superiores disponíveis para este intervalo.';

  if (hasMtf) {
    const alignedCount = mtfConfirmations.filter(m => m.bias === rawBias).length;
    const oppositeCount = mtfConfirmations.filter(
      m => m.bias !== 'Neutro' && rawBias !== 'Neutro' && m.bias !== rawBias
    ).length;

    mtfValue = mtfConfirmations.map(m => `${m.timeframe}: ${m.bias}`).join(' | ');

    if (rawBias !== 'Neutro' && oppositeCount === 0 && alignedCount === mtfConfirmations.length) {
      mtfScore = 20;
      reasonsFor.push(`Confirmação real Multi-TF unânime (${mtfValue})`);
      mtfExplanation = 'Todos os timeframes superiores fechados confirmam a direção.';
    } else if (rawBias !== 'Neutro' && oppositeCount === 0 && alignedCount > 0) {
      mtfScore = 13;
      reasonsFor.push(`Confirmação parcial Multi-TF (${mtfValue})`);
      mtfExplanation = 'Um timeframe superior confirma e o outro está neutro.';
    } else if (oppositeCount > 0) {
      mtfScore = 0;
      mtfExplanation = 'Conflito real detetado com timeframe superior.';
    } else {
      mtfScore = 6;
      mtfExplanation = 'Timeframes superiores sem direção clara (Neutro).';
    }
  }

  // 6. Real Volume Confirmation (10 pts — excluded from denominator if source has 0 volume)
  const hasVol = volumeAnalysis.hasRealVolume;
  let volumeScore = 0;
  if (hasVol) {
    volumeScore = isHighVolume ? 10 : 5;
    if (isHighVolume) {
      reasonsFor.push('Volume real acima da média das últimas 20 velas fechadas');
    }
  }

  const breakdown: IndicatorBreakdownItem[] = [
    {
      indicator: `Estrutura & EMAs (${timeframe} fechadas)`,
      value: `EMA20: ${e20.toFixed(decimals)} | EMA50: ${e50.toFixed(decimals)} | EMA200: ${e200.toFixed(decimals)}`,
      maxPoints: 25,
      points: maScore,
      available: true,
      explanation: 'Alinhamento do fecho da última vela fechada com EMA 20/50/200 e inclinação.',
    },
    {
      indicator: 'Força da Tendência (ADX 14)',
      value: `ADX: ${adx.toFixed(1)} | +DI: ${plusDI.toFixed(1)} | -DI: ${minusDI.toFixed(1)}`,
      maxPoints: 20,
      points: adxScore,
      available: true,
      explanation: 'Filtra mercados laterais sem força direcional (exige ADX ≥ 18).',
    },
    {
      indicator: 'Momento (RSI 14 + MACD)',
      value: `RSI: ${rsi.toFixed(1)} | Hist: ${hist.toFixed(decimals)}`,
      maxPoints: 20,
      points: momScore,
      available: true,
      explanation: 'Confirmação de momento saudável e aceleração MACD em velas fechadas.',
    },
    {
      indicator: 'Price Action (última vela fechada)',
      value: pa,
      maxPoints: 15,
      points: paScore,
      available: true,
      explanation: 'Calculado exclusivamente sobre velas já fechadas (sem repainting).',
    },
    {
      indicator: 'Confirmação Multi-Timeframe Real',
      value: mtfValue,
      maxPoints: 20,
      points: mtfScore,
      available: hasMtf,
      explanation: mtfExplanation,
    },
    {
      indicator: 'Volume Real',
      value: volumeAnalysis.volumeDescription,
      maxPoints: 10,
      points: volumeScore,
      available: hasVol,
      explanation: hasVol
        ? 'Comparação do volume da última vela fechada com a média real de 20 velas.'
        : 'Excluído do cálculo porque esta fonte não fornece volume real (zero).',
    },
  ];

  const earned = breakdown.filter(b => b.available).reduce((s, b) => s + b.points, 0);
  const possible = breakdown.filter(b => b.available).reduce((s, b) => s + b.maxPoints, 0);
  const totalScore = possible > 0 ? Math.min(100, Math.max(0, Math.round((earned / possible) * 100))) : 0;

  const riskDist = atr * 1.5;
  const tp1Dist = atr * 2.25; // 1 : 1.5
  const tp2Dist = atr * 3.3;  // 1 : 2.2
  const isLong = rawBias === 'Alta';

  const entryZoneMin = Number((currentPrice - atr * 0.15).toFixed(decimals));
  const entryZoneMax = Number((currentPrice + atr * 0.15).toFixed(decimals));
  const stopLoss = Number((isLong ? currentPrice - riskDist : currentPrice + riskDist).toFixed(decimals));
  const tp1 = Number((isLong ? currentPrice + tp1Dist : currentPrice - tp1Dist).toFixed(decimals));
  const tp2 = Number((isLong ? currentPrice + tp2Dist : currentPrice - tp2Dist).toFixed(decimals));
  const actualRisk = Math.abs(currentPrice - stopLoss);
  const rrTp1 = actualRisk > 0 ? Number((Math.abs(tp1 - currentPrice) / actualRisk).toFixed(2)) : 0;
  const rrTp2 = actualRisk > 0 ? Number((Math.abs(tp2 - currentPrice) / actualRisk).toFixed(2)) : 0;

  // Strict Honesty & Intelligence Safety Filters (pure math over closed candles)
  let trailingFlatBars = 0;
  for (let k = lastIdx; k > Math.max(0, lastIdx - 10); k--) {
    const bar = closedCandles[k];
    const pBar = closedCandles[k - 1];
    if (bar.high === bar.low && bar.close === pBar.close) {
      trailingFlatBars += 1;
    } else {
      break;
    }
  }
  const upperWickRatio = evalRange > 0 ? (evalBar.high - Math.max(evalBar.open, evalBar.close)) / evalRange : 0;
  const lowerWickRatio = evalRange > 0 ? (Math.min(evalBar.open, evalBar.close) - evalBar.low) / evalRange : 0;
  const upperBB = ind.bollinger.upper[lastIdx] || currentPrice;
  const lowerBB = ind.bollinger.lower[lastIdx] || currentPrice;
  const isExhaustionBody = atr > 0 && evalBody > atr * 2.2;
  const isVolatilityShock = avgAtr20 > 0 && atr > avgAtr20 * 2.5;

  if (trailingFlatBars >= 5) {
    filtersTriggered.push(`Dados congelados / sem movimento real (${trailingFlatBars} velas seguidas paradas)`);
  }

  let macroOk = false;
  let adxOk = false;
  let momOk = false;
  let wickExhaustOk = false;
  let srRoomOk = false;
  let mtfOk = !hasMtf;

  if (rawBias === 'Neutro') {
    filtersTriggered.push('Estrutura de médias móveis sem direção clara (Alta/Baixa indefinida)');
  } else {
    macroOk = (rawBias === 'Alta' && currentPrice >= e200) || (rawBias === 'Baixa' && currentPrice <= e200);
    adxOk = adx >= 18 && diAligned;
    momOk =
      !(rawBias === 'Alta' && rsi >= 72) &&
      !(rawBias === 'Baixa' && rsi <= 28) &&
      !(rawBias === 'Alta' && currentPrice >= upperBB && rsi >= 68) &&
      !(rawBias === 'Baixa' && currentPrice <= lowerBB && rsi <= 32);
    wickExhaustOk =
      !isExhaustionBody &&
      !isVolatilityShock &&
      !(rawBias === 'Alta' && upperWickRatio >= 0.65) &&
      !(rawBias === 'Baixa' && lowerWickRatio >= 0.65) &&
      !((rawBias === 'Alta' && bearishPA) || (rawBias === 'Baixa' && bullishPA));
    srRoomOk =
      rrTp2 >= 2.0 &&
      !(rawBias === 'Alta' && resistanceDistance < atr * 0.6) &&
      !(rawBias === 'Baixa' && supportDistance < atr * 0.6);

    if (adx < 18) {
      filtersTriggered.push(`Mercado lateral / sem força direcional (ADX ${adx.toFixed(1)} < 18)`);
    }
    if (!diAligned) {
      filtersTriggered.push(`Direção do ADX contradiz o sinal (+DI ${plusDI.toFixed(1)} / -DI ${minusDI.toFixed(1)})`);
    }
    if (!macroOk) {
      filtersTriggered.push(`Contra-tendência macro na EMA200 (${e200.toFixed(decimals)})`);
    }
    if (rawBias === 'Alta' && rsi >= 72) {
      filtersTriggered.push(`RSI sobrecomprado (${rsi.toFixed(1)} ≥ 72) — risco elevado de correção`);
    }
    if (rawBias === 'Baixa' && rsi <= 28) {
      filtersTriggered.push(`RSI sobrevendido (${rsi.toFixed(1)} ≤ 28) — risco elevado de repique`);
    }
    if (rawBias === 'Alta' && currentPrice >= upperBB && rsi >= 68) {
      filtersTriggered.push(`Preço esticado acima da Banda Superior de Bollinger (${upperBB.toFixed(decimals)}) com RSI ${rsi.toFixed(1)} — evitar compra atrasada`);
    }
    if (rawBias === 'Baixa' && currentPrice <= lowerBB && rsi <= 32) {
      filtersTriggered.push(`Preço esticado abaixo da Banda Inferior de Bollinger (${lowerBB.toFixed(decimals)}) com RSI ${rsi.toFixed(1)} — evitar venda atrasada`);
    }
    if (isExhaustionBody) {
      filtersTriggered.push(`Vela de exaustão esticada (${(evalBody / atr).toFixed(1)}× ATR > 2.2) — evitar perseguir o preço`);
    }
    if (isVolatilityShock) {
      filtersTriggered.push(`Choque de volatilidade (${(atr / avgAtr20).toFixed(1)}× ATR médio) — aguardar estabilização`);
    }
    if (rawBias === 'Alta' && upperWickRatio >= 0.65) {
      filtersTriggered.push(`Rejeição vendedora forte na vela fechada (pavio superior ${(upperWickRatio * 100).toFixed(0)}%)`);
    }
    if (rawBias === 'Baixa' && lowerWickRatio >= 0.65) {
      filtersTriggered.push(`Rejeição compradora forte na vela fechada (pavio inferior ${(lowerWickRatio * 100).toFixed(0)}%)`);
    }
    if (rawBias === 'Alta' && resistanceDistance < atr * 0.6) {
      filtersTriggered.push(`Preço muito próximo da resistência (${resistanceDistancePips} ${unitLabel}, < 0.6 ATR)`);
    }
    if (rawBias === 'Baixa' && supportDistance < atr * 0.6) {
      filtersTriggered.push(`Preço muito próximo do suporte (${supportDistancePips} ${unitLabel}, < 0.6 ATR)`);
    }
    if ((rawBias === 'Alta' && bearishPA) || (rawBias === 'Baixa' && bullishPA)) {
      filtersTriggered.push(`Última vela fechada mostra padrão oposto (${pa})`);
    }
    if (hasMtf) {
      const conflicts = mtfConfirmations.filter(m => m.bias !== 'Neutro' && m.bias !== rawBias);
      mtfOk = conflicts.length === 0;
      if (conflicts.length > 0) {
        filtersTriggered.push(
          `Conflito com timeframe superior real (${conflicts.map(c => `${c.timeframe}: ${c.bias}`).join(', ')})`
        );
      }
    }
    if (rrTp2 < 2.0) {
      filtersTriggered.push(`Risco/Retorno TP2 abaixo de 1:2 (atual 1:${rrTp2})`);
    }
    if (ema200Supporting && totalScore >= 65) {
      reasonsFor.push('Inclinação da EMA200 acompanha a direção macro');
    }
  }

  let recommendation: 'COMPRA' | 'VENDA' | 'AGUARDAR' | 'SEM SINAL' = 'SEM SINAL';
  let signalQuality: 'Forte' | 'Moderado' | 'Sem Sinal' = 'Sem Sinal';
  let failureReason: string | null = null;

  const isM1 = timeframe.toUpperCase() === 'M1';
  const mtfConflicts =
    hasMtf && rawBias !== 'Neutro'
      ? mtfConfirmations.filter(m => m.bias !== 'Neutro' && m.bias !== rawBias)
      : [];

  if (isM1 && mtfConflicts.length > 0) {
    recommendation = 'AGUARDAR';
    signalQuality = 'Sem Sinal';
    failureReason = `Conflito de tendência com ${mtfConflicts.map(c => `${c.timeframe}: ${c.bias}`).join(', ')} (1m está ${rawBias}). Aguardar alinhamento.`;
  } else if (filtersTriggered.length > 0) {
    recommendation = 'SEM SINAL';
    signalQuality = 'Sem Sinal';
    failureReason = filtersTriggered.join(' | ');
  } else if (totalScore >= 75) {
    recommendation = rawBias === 'Alta' ? 'COMPRA' : 'VENDA';
    signalQuality = 'Forte';
  } else if (totalScore >= 65) {
    recommendation = rawBias === 'Alta' ? 'COMPRA' : 'VENDA';
    signalQuality = 'Moderado';
  } else {
    recommendation = 'SEM SINAL';
    signalQuality = 'Sem Sinal';
    failureReason = `Pontuação técnica das regras insuficiente (${totalScore}/100 pts). Mínimo obrigatório: 65 pts.`;
  }

  const setupType: 'Tendência + Pullback' | 'Impulso / Rompimento' | 'Sem Setup' =
    recommendation === 'COMPRA' || recommendation === 'VENDA'
      ? distanceToEma20Atr <= 1.2
        ? 'Tendência + Pullback'
        : 'Impulso / Rompimento'
      : 'Sem Setup';

  const setupChecks: SetupCheckItem[] = [
    {
      label: 'Tendência EMAs',
      passed: rawBias !== 'Neutro',
      detail: rawBias !== 'Neutro' ? `${rawBias} (${distanceToEma20Atr} ATR da EMA20)` : 'Sem direção clara',
    },
    {
      label: 'Macro EMA200',
      passed: macroOk,
      detail: macroOk ? 'A favor da macro' : 'Contra ou sem direção',
    },
    {
      label: 'Força ADX/DI',
      passed: adxOk,
      detail: `ADX ${adx.toFixed(1)} (+${plusDI.toFixed(0)}/-${minusDI.toFixed(0)})`,
    },
    {
      label: 'Momento RSI/BB',
      passed: momOk,
      detail: `RSI ${rsi.toFixed(1)}`,
    },
    {
      label: 'Sem Exaustão/Pavio',
      passed: rawBias !== 'Neutro' && wickExhaustOk,
      detail: isExhaustionBody
        ? 'Vela >2.2 ATR'
        : isVolatilityShock
        ? 'Choque ATR'
        : wickExhaustOk
        ? 'Vela limpa'
        : 'Rejeição/oposto',
    },
    {
      label: 'Espaço S/R & R:R',
      passed: rawBias !== 'Neutro' && srRoomOk,
      detail: `R:R TP2 1:${rrTp2}`,
    },
    {
      label: 'Multi-TF',
      passed: rawBias !== 'Neutro' && mtfOk,
      detail: hasMtf ? mtfValue : 'N/D',
    },
  ];

  const mtfText = hasMtf
    ? mtfConfirmations.map(m => `${m.timeframe}:${m.bias}`).join(' ')
    : 'sem MTF';
  const signalSummary =
    recommendation === 'COMPRA' || recommendation === 'VENDA'
      ? `${recommendation} (${signalQuality} • ${setupType}): RSI ${rsi.toFixed(1)}, ADX ${adx.toFixed(1)} (+DI ${plusDI.toFixed(1)}/-DI ${minusDI.toFixed(1)}), preço ${currentPrice.toFixed(decimals)} ${rawBias === 'Alta' ? 'acima' : 'abaixo'} de EMA20/50/200, ${mtfText}.`
      : recommendation === 'AGUARDAR'
      ? `AGUARDAR: ${timeframe} indica ${rawBias} (RSI ${rsi.toFixed(1)}, ADX ${adx.toFixed(1)}), mas há conflito em ${mtfText}.`
      : `SEM SINAL: ${failureReason || 'critérios não cumpridos'} (RSI ${rsi.toFixed(1)}, ADX ${adx.toFixed(1)}, ${mtfText}).`;

  const evalIso = new Date(
    evalBar.time > 10000000000 ? evalBar.time : evalBar.time * 1000
  ).toISOString();

  return {
    score: totalScore,
    bias: rawBias,
    recommendation,
    signalQuality,
    failureReason,
    filtersTriggered,
    reasonsFor,
    breakdown,
    levels: {
      support: Number(sr.support.toFixed(decimals)),
      resistance: Number(sr.resistance.toFixed(decimals)),
      currentPrice: Number(currentPrice.toFixed(decimals)),
      atr: Number(atr.toFixed(decimals)),
      pivots,
      entryZoneMin,
      entryZoneMax,
      stopLoss: recommendation === 'SEM SINAL' || recommendation === 'AGUARDAR' ? 0 : stopLoss,
      tp1: recommendation === 'SEM SINAL' || recommendation === 'AGUARDAR' ? 0 : tp1,
      tp2: recommendation === 'SEM SINAL' || recommendation === 'AGUARDAR' ? 0 : tp2,
      rrTp1,
      rrTp2,
      unitLabel,
      supportDistance: Number(supportDistance.toFixed(decimals)),
      resistanceDistance: Number(resistanceDistance.toFixed(decimals)),
      supportDistancePips,
      resistanceDistancePips,
    },
    lastClosedCandleIso: evalIso,
    adxValue: Number(adx.toFixed(1)),
    plusDI: Number(plusDI.toFixed(1)),
    minusDI: Number(minusDI.toFixed(1)),
    rsiValue: Number(rsi.toFixed(1)),
    buyerPressurePct,
    sellerPressurePct,
    priceActionPattern: pa,
    volumeAnalysis,
    volatilityState,
    setupType,
    distanceToEma20Atr,
    setupChecks,
    signalSummary,
  };
}

/**
 * Honest O(N) backtest running the EXACT same fixed closed-candle causal rules across history (zero look-ahead).
 */
export function runBacktest(
  candles: Candle[],
  pair: string,
  timeframe: string = 'H1',
  nowUnixSeconds: number = Math.floor(Date.now() / 1000)
): BacktestResult {
  const { factor: pipFactor, unitLabel } = getPipConfig(pair);
  const closed = filterClosedCandles(candles, timeframe, nowUnixSeconds);

  if (closed.length < 100) {
    return {
      totalTrades: 0,
      winCount: 0,
      lossCount: 0,
      winRate: 0,
      avgWinPips: 0,
      avgLossPips: 0,
      maxDrawdownPct: 0,
      profitFactor: 0,
      expectancyR: 0,
      equityCurve: [{ tradeIndex: 0, equity: 10000 }],
      trades: [],
      unitLabel,
      timeframe,
      evaluatedFromIso: closed.length > 0 ? new Date(closed[0].time * 1000).toISOString() : null,
      evaluatedToIso: closed.length > 0 ? new Date(closed[closed.length - 1].time * 1000).toISOString() : null,
      hasEnoughSample: false,
      minRequiredSample: MIN_CONFIDENCE_SAMPLE,
    };
  }

  // Precompute strictly causal indicator arrays ONCE for O(N) speed
  const ind = computeIndicators(closed);

  const trades: BacktestTrade[] = [];
  let sumR = 0;
  let equity = 10000;
  let peakEquity = 10000;
  let maxDrawdown = 0;
  const equityCurve: EquityCurvePoint[] = [{ tradeIndex: 0, equity: 10000 }];

  const startIndex = 60;
  const maxHoldBars = 18;
  let i = startIndex;

  while (i < closed.length - maxHoldBars) {
    const evalRes = evaluateRuleAtIndex(closed, ind, i, pair, timeframe, []);

    if (evalRes.recommendation === 'COMPRA' || evalRes.recommendation === 'VENDA') {
      const type = evalRes.recommendation;
      const entryPrice = evalRes.levels.currentPrice;
      const stopLoss = evalRes.levels.stopLoss;
      const takeProfit = evalRes.levels.tp1;

      let exitPrice = entryPrice;
      let status: 'GANHO' | 'PERDA' = 'PERDA';
      let exitIndex = i + maxHoldBars;
      let closedTrade = false;

      for (let j = 1; j <= maxHoldBars && i + j < closed.length; j++) {
        const c = closed[i + j];
        if (type === 'COMPRA') {
          if (c.low <= stopLoss) {
            exitPrice = stopLoss;
            status = 'PERDA';
            exitIndex = i + j;
            closedTrade = true;
            break;
          }
          if (c.high >= takeProfit) {
            exitPrice = takeProfit;
            status = 'GANHO';
            exitIndex = i + j;
            closedTrade = true;
            break;
          }
        } else {
          if (c.high >= stopLoss) {
            exitPrice = stopLoss;
            status = 'PERDA';
            exitIndex = i + j;
            closedTrade = true;
            break;
          }
          if (c.low <= takeProfit) {
            exitPrice = takeProfit;
            status = 'GANHO';
            exitIndex = i + j;
            closedTrade = true;
            break;
          }
        }
      }

      if (!closedTrade) {
        exitPrice = closed[Math.min(i + maxHoldBars, closed.length - 1)].close;
      }

      const rawDiff = type === 'COMPRA' ? exitPrice - entryPrice : entryPrice - exitPrice;
      const units = rawDiff / pipFactor;
      if (!closedTrade) {
        status = units >= 0 ? 'GANHO' : 'PERDA';
      }

      const riskDist = Math.abs(entryPrice - stopLoss);
      const rMultiple = riskDist > 0 ? rawDiff / riskDist : 0;
      sumR += rMultiple;
      const pnlUSD = equity * 0.01 * rMultiple;

      trades.push({
        entryIndex: i,
        type,
        entryPrice,
        exitPrice,
        resultPips: Number(units.toFixed(1)),
        status,
      });

      equity += pnlUSD;
      if (equity > peakEquity) peakEquity = equity;
      const dd = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
      if (dd > maxDrawdown) maxDrawdown = dd;

      equityCurve.push({ tradeIndex: trades.length, equity: Number(equity.toFixed(2)) });
      i = exitIndex + 1;
    } else {
      i += 1;
    }
  }

  const winTrades = trades.filter(t => t.status === 'GANHO');
  const lossTrades = trades.filter(t => t.status === 'PERDA');
  const winRate = trades.length > 0 ? Number(((winTrades.length / trades.length) * 100).toFixed(1)) : 0;

  const avgWinPips =
    winTrades.length > 0
      ? Number((winTrades.reduce((a, b) => a + b.resultPips, 0) / winTrades.length).toFixed(1))
      : 0;
  const avgLossPips =
    lossTrades.length > 0
      ? Number((Math.abs(lossTrades.reduce((a, b) => a + b.resultPips, 0)) / lossTrades.length).toFixed(1))
      : 0;

  const totalWinPips = winTrades.reduce((a, b) => a + b.resultPips, 0);
  const totalLossPips = Math.abs(lossTrades.reduce((a, b) => a + b.resultPips, 0));
  const profitFactor =
    totalLossPips > 0 ? Number((totalWinPips / totalLossPips).toFixed(2)) : totalWinPips > 0 ? 9.99 : 0;
  const expectancyR = trades.length > 0 ? Number((sumR / trades.length).toFixed(2)) : 0;

  return {
    totalTrades: trades.length,
    winCount: winTrades.length,
    lossCount: lossTrades.length,
    winRate,
    avgWinPips,
    avgLossPips,
    maxDrawdownPct: Number(maxDrawdown.toFixed(1)),
    profitFactor,
    expectancyR,
    equityCurve,
    trades: trades.slice(-30),
    unitLabel,
    timeframe,
    evaluatedFromIso: new Date(closed[0].time * 1000).toISOString(),
    evaluatedToIso: new Date(closed[closed.length - 1].time * 1000).toISOString(),
    hasEnoughSample: trades.length >= MIN_CONFIDENCE_SAMPLE,
    minRequiredSample: MIN_CONFIDENCE_SAMPLE,
  };
}

/**
 * Analyze market strictly from CLOSED candles and attach REAL historical confidence
 * tested on the same pair & timeframe. Never uses score as a fake confidence %.
 */
export function analyzeMarket(
  candles: Candle[],
  pair: string,
  timeframe: string,
  mtfConfirmations: TimeframeBiasSummary[] = [],
  historicalCandles?: Candle[],
  nowUnixSeconds: number = Math.floor(Date.now() / 1000)
): AnalysisReport {
  const closedCandles = filterClosedCandles(candles, timeframe, nowUnixSeconds);
  if (closedCandles.length < 30) {
    throw new Error('Dados insuficientes: mínimo 30 velas reais fechadas necessárias.');
  }

  const ind = computeIndicators(closedCandles);
  const evalRes = evaluateRuleAtIndex(
    closedCandles,
    ind,
    closedCandles.length - 1,
    pair,
    timeframe,
    mtfConfirmations
  );

  // Real historical confidence computed on the full closed history for THIS pair & timeframe
  const bt = runBacktest(historicalCandles || candles, pair, timeframe, nowUnixSeconds);
  const historicalConfidence: HistoricalConfidence = {
    pair,
    timeframe,
    sampleSize: bt.totalTrades,
    wins: bt.winCount,
    losses: bt.lossCount,
    winRatePct: bt.hasEnoughSample ? bt.winRate : null,
    profitFactor: bt.profitFactor,
    maxDrawdownPct: bt.maxDrawdownPct,
    expectancyR: bt.expectancyR,
    hasEnoughSample: bt.hasEnoughSample,
    minRequiredSample: MIN_CONFIDENCE_SAMPLE,
    label: bt.hasEnoughSample ? `${bt.winRate}%` : 'confiança desconhecida',
    evaluatedFromIso: bt.evaluatedFromIso,
    evaluatedToIso: bt.evaluatedToIso,
  };

  const durationSec = TIMEFRAME_SECONDS[timeframe.toUpperCase()] || 3600;
  const lastClosedUnix = Math.floor(new Date(evalRes.lastClosedCandleIso).getTime() / 1000);
  const entryUnix = lastClosedUnix + durationSec;
  const expiresUnix = entryUnix + durationSec;

  return {
    pair,
    timeframe,
    score: evalRes.score,
    confidence: historicalConfidence.winRatePct,
    historicalConfidence,
    closedCandlesUsed: closedCandles.length,
    lastClosedCandleIso: evalRes.lastClosedCandleIso,
    entryTimestampIso: new Date(entryUnix * 1000).toISOString(),
    expiresAtIso: new Date(expiresUnix * 1000).toISOString(),
    bias: evalRes.bias,
    recommendation: evalRes.recommendation,
    signalQuality: evalRes.signalQuality,
    failureReason: evalRes.failureReason,
    filtersTriggered: evalRes.filtersTriggered,
    reasonsFor: evalRes.reasonsFor,
    breakdown: evalRes.breakdown,
    mtfConfirmations,
    levels: evalRes.levels,
    buyerPressurePct: evalRes.buyerPressurePct,
    sellerPressurePct: evalRes.sellerPressurePct,
    priceActionPattern: evalRes.priceActionPattern,
    evaluatedCandleIso: ind.evaluatedCandleIso,
    adxValue: evalRes.adxValue,
    plusDI: evalRes.plusDI,
    minusDI: evalRes.minusDI,
    rsiValue: evalRes.rsiValue,
    volumeAnalysis: evalRes.volumeAnalysis,
    volatilityState: evalRes.volatilityState,
    setupType: evalRes.setupType,
    distanceToEma20Atr: evalRes.distanceToEma20Atr,
    setupChecks: evalRes.setupChecks,
    signalSummary: evalRes.signalSummary,
    timestamp: new Date().toLocaleString('pt-PT'),
    lastCandleTime: ind.lastCandleDateStr,
  };
}
