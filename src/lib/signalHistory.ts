import { Candle, LiveSignalRecord, LiveSignalStats } from './types';
import { getPipConfig, MIN_CONFIDENCE_SAMPLE } from './indicators';

const STORAGE_KEY = 'fx_radar_signal_history_v1';
const MAX_RECORDS_PER_BUCKET = 200;
const MAX_HOLD_BARS = 18;

function loadAllRecords(): LiveSignalRecord[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAllRecords(records: LiveSignalRecord[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    // Keep at most MAX_RECORDS_PER_BUCKET per (pair, timeframe)
    const grouped = new Map<string, LiveSignalRecord[]>();
    for (const r of records) {
      const key = `${r.pair}|${r.timeframe}`;
      const list = grouped.get(key) || [];
      list.push(r);
      grouped.set(key, list);
    }
    const trimmed: LiveSignalRecord[] = [];
    for (const list of grouped.values()) {
      list.sort((a, b) => a.lastClosedUnix - b.lastClosedUnix);
      trimmed.push(...list.slice(-MAX_RECORDS_PER_BUCKET));
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors safely
  }
}

export function recordSignalIfNew(params: {
  pair: string;
  timeframe: string;
  direction: 'COMPRA' | 'VENDA';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  source: string;
  entryTimestampIso: string;
  expiresAtIso: string;
  lastClosedCandleIso: string;
}): boolean {
  if (params.entryPrice <= 0 || params.stopLoss <= 0 || params.tp1 <= 0) {
    return false;
  }
  const id = `${params.pair}|${params.timeframe}|${params.entryTimestampIso}`;
  const all = loadAllRecords();
  if (all.some(r => r.id === id)) {
    return false;
  }

  const lastClosedUnix = Math.floor(new Date(params.lastClosedCandleIso).getTime() / 1000);
  const newRec: LiveSignalRecord = {
    id,
    pair: params.pair,
    timeframe: params.timeframe,
    direction: params.direction,
    entryPrice: params.entryPrice,
    stopLoss: params.stopLoss,
    tp1: params.tp1,
    source: params.source,
    entryTimestampIso: params.entryTimestampIso,
    expiresAtIso: params.expiresAtIso,
    lastClosedUnix,
    status: 'PENDENTE',
  };

  all.push(newRec);
  saveAllRecords(all);
  return true;
}

/**
 * Settle pending live signals STRICTLY using subsequent real closed candles.
 */
export function settlePendingSignals(
  pair: string,
  timeframe: string,
  closedCandles: Candle[]
): number {
  if (!Array.isArray(closedCandles) || closedCandles.length === 0) return 0;
  const all = loadAllRecords();
  const { factor: pipFactor } = getPipConfig(pair);
  let settledCount = 0;

  for (const rec of all) {
    if (rec.pair !== pair || rec.timeframe !== timeframe || rec.status !== 'PENDENTE') {
      continue;
    }

    const futureCandles = closedCandles.filter(c => c.time > rec.lastClosedUnix);
    if (futureCandles.length === 0) continue;

    let resolved = false;
    let exitPrice = rec.entryPrice;
    let status: 'GANHO' | 'PERDA' = 'PERDA';
    let resolvedUnix = futureCandles[futureCandles.length - 1].time;

    const barsToCheck = futureCandles.slice(0, MAX_HOLD_BARS);
    for (const c of barsToCheck) {
      if (rec.direction === 'COMPRA') {
        if (c.low <= rec.stopLoss) {
          exitPrice = rec.stopLoss;
          status = 'PERDA';
          resolvedUnix = c.time;
          resolved = true;
          break;
        }
        if (c.high >= rec.tp1) {
          exitPrice = rec.tp1;
          status = 'GANHO';
          resolvedUnix = c.time;
          resolved = true;
          break;
        }
      } else {
        if (c.high >= rec.stopLoss) {
          exitPrice = rec.stopLoss;
          status = 'PERDA';
          resolvedUnix = c.time;
          resolved = true;
          break;
        }
        if (c.low <= rec.tp1) {
          exitPrice = rec.tp1;
          status = 'GANHO';
          resolvedUnix = c.time;
          resolved = true;
          break;
        }
      }
    }

    if (!resolved && futureCandles.length >= MAX_HOLD_BARS) {
      const last = barsToCheck[barsToCheck.length - 1];
      exitPrice = last.close;
      const diff = rec.direction === 'COMPRA' ? exitPrice - rec.entryPrice : rec.entryPrice - exitPrice;
      status = diff >= 0 ? 'GANHO' : 'PERDA';
      resolvedUnix = last.time;
      resolved = true;
    }

    if (resolved) {
      const diff = rec.direction === 'COMPRA' ? exitPrice - rec.entryPrice : rec.entryPrice - exitPrice;
      rec.status = status;
      rec.exitPrice = exitPrice;
      rec.resultUnits = Number((diff / pipFactor).toFixed(1));
      rec.resolvedAtIso = new Date(resolvedUnix * 1000).toISOString();
      settledCount += 1;
    }
  }

  if (settledCount > 0) {
    saveAllRecords(all);
  }
  return settledCount;
}

/**
 * Return win/loss stats strictly isolated for ONE pair & timeframe (1m never mixes with other timeframes).
 */
export function getSignalStats(pair: string, timeframe: string): LiveSignalStats {
  const all = loadAllRecords().filter(r => r.pair === pair && r.timeframe === timeframe);
  const resolved = all.filter(r => r.status === 'GANHO' || r.status === 'PERDA');
  const wins = resolved.filter(r => r.status === 'GANHO').length;
  const losses = resolved.filter(r => r.status === 'PERDA').length;
  const pending = all.filter(r => r.status === 'PENDENTE').length;
  const sampleSize = resolved.length;
  const hasEnoughSample = sampleSize >= MIN_CONFIDENCE_SAMPLE;
  const winRatePct = hasEnoughSample ? Number(((wins / sampleSize) * 100).toFixed(1)) : null;

  return {
    pair,
    timeframe,
    sampleSize,
    wins,
    losses,
    pending,
    winRatePct,
    hasEnoughSample,
    minRequiredSample: MIN_CONFIDENCE_SAMPLE,
    label: hasEnoughSample ? `${winRatePct}%` : 'confiança desconhecida',
    recentRecords: [...all].sort((a, b) => b.lastClosedUnix - a.lastClosedUnix).slice(0, 8),
  };
}

export function clearSignalHistory(pair?: string, timeframe?: string): void {
  if (!pair && !timeframe) {
    saveAllRecords([]);
    return;
  }
  const kept = loadAllRecords().filter(r => {
    const matchPair = pair ? r.pair === pair : true;
    const matchTf = timeframe ? r.timeframe === timeframe : true;
    return !(matchPair && matchTf);
  });
  saveAllRecords(kept);
}
