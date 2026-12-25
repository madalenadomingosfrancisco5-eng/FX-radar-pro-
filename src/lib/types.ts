export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PivotLevels {
  pivot: number;
  r1: number;
  r2: number;
  s1: number;
  s2: number;
}

export interface MACDResult {
  macdLine: number[];
  signalLine: number[];
  histogram: number[];
}

export interface ADXResult {
  adx: number[];
  plusDI: number[];
  minusDI: number[];
}

export interface BollingerBandsResult {
  upper: number[];
  middle: number[];
  lower: number[];
  bandwidthPct: number[];
}

export interface VolumeAnalysis {
  hasRealVolume: boolean;
  currentVolume: number;
  averageVolume: number;
  isHighVolume: boolean;
  volumeDescription: string;
}

export type VolatilityState =
  | 'Tendência Forte'
  | 'Tendência Moderada'
  | 'Compressão (Squeeze)'
  | 'Lateral / Consolidação'
  | 'Alta Volatilidade';

export interface DataQualityInfo {
  droppedBadBars: number;
  isFrozen: boolean;
  frozenCount: number;
  maxJumpPct: number;
}

export interface TimeframeBiasSummary {
  timeframe: string;
  bias: 'Alta' | 'Baixa' | 'Neutro';
  price: number;
  ema20: number;
  ema50: number;
  ema200: number;
  rsi14: number;
  adx14: number;
  candlesCount: number;
  lastCandleIso: string;
}

export interface HistoricalConfidence {
  pair: string;
  timeframe: string;
  sampleSize: number;
  wins: number;
  losses: number;
  winRatePct: number | null;
  profitFactor: number;
  maxDrawdownPct: number;
  expectancyR: number;
  hasEnoughSample: boolean;
  minRequiredSample: number;
  label: string;
  evaluatedFromIso: string | null;
  evaluatedToIso: string | null;
}

export interface SetupCheckItem {
  label: string;
  passed: boolean;
  detail: string;
}

export interface IndicatorResult {
  sma20: number[];
  sma50: number[];
  sma200: number[];
  ema20: number[];
  ema50: number[];
  ema200: number[];
  rsi14: number[];
  macd: MACDResult;
  adx14: ADXResult;
  bollinger: BollingerBandsResult;
  atr14: number[];
  pivots: PivotLevels;
  priceActionPattern: string;
  evaluatedCandleIso: string;
  supports: number[];
  resistances: number[];
  buyerPressurePct: number;
  sellerPressurePct: number;
  volumeAnalysis: VolumeAnalysis;
  volatilityState: VolatilityState;
  lastCandleDateStr: string;
  lastCandleTimestamp: number;
}

export interface IndicatorBreakdownItem {
  indicator: string;
  value: string;
  maxPoints: number;
  points: number;
  available: boolean;
  explanation: string;
}

export interface AnalysisLevels {
  support: number;
  resistance: number;
  currentPrice: number;
  atr: number;
  pivots: PivotLevels;
  entryZoneMin: number;
  entryZoneMax: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  rrTp1: number;
  rrTp2: number;
  unitLabel: string;
  supportDistance: number;
  resistanceDistance: number;
  supportDistancePips: number;
  resistanceDistancePips: number;
}

export interface AnalysisReport {
  pair: string;
  timeframe: string;
  score: number;
  confidence: number | null;
  historicalConfidence: HistoricalConfidence;
  closedCandlesUsed: number;
  lastClosedCandleIso: string;
  entryTimestampIso: string;
  expiresAtIso: string;
  bias: 'Alta' | 'Baixa' | 'Neutro';
  recommendation: 'COMPRA' | 'VENDA' | 'AGUARDAR' | 'SEM SINAL';
  signalQuality: 'Forte' | 'Moderado' | 'Sem Sinal';
  failureReason: string | null;
  filtersTriggered: string[];
  reasonsFor: string[];
  breakdown: IndicatorBreakdownItem[];
  mtfConfirmations: TimeframeBiasSummary[];
  levels: AnalysisLevels;
  buyerPressurePct: number;
  sellerPressurePct: number;
  priceActionPattern: string;
  evaluatedCandleIso: string;
  adxValue: number;
  plusDI: number;
  minusDI: number;
  rsiValue: number;
  volumeAnalysis: VolumeAnalysis;
  volatilityState: string;
  setupType: 'Tendência + Pullback' | 'Impulso / Rompimento' | 'Sem Setup';
  distanceToEma20Atr: number;
  setupChecks: SetupCheckItem[];
  signalSummary: string;
  timestamp: string;
  lastCandleTime: string;
}

export interface BacktestTrade {
  entryIndex: number;
  type: 'COMPRA' | 'VENDA';
  entryPrice: number;
  exitPrice: number;
  resultPips: number;
  status: 'GANHO' | 'PERDA';
}

export interface EquityCurvePoint {
  tradeIndex: number;
  equity: number;
}

export interface BacktestResult {
  totalTrades: number;
  winCount: number;
  lossCount: number;
  winRate: number;
  avgWinPips: number;
  avgLossPips: number;
  maxDrawdownPct: number;
  profitFactor: number;
  expectancyR: number;
  equityCurve: EquityCurvePoint[];
  trades: BacktestTrade[];
  unitLabel: string;
  timeframe: string;
  evaluatedFromIso: string | null;
  evaluatedToIso: string | null;
  hasEnoughSample: boolean;
  minRequiredSample: number;
}

export interface LiveSignalRecord {
  id: string;
  pair: string;
  timeframe: string;
  direction: 'COMPRA' | 'VENDA';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  source: string;
  entryTimestampIso: string;
  expiresAtIso: string;
  lastClosedUnix: number;
  status: 'PENDENTE' | 'GANHO' | 'PERDA';
  exitPrice?: number;
  resolvedAtIso?: string;
  resultUnits?: number;
}

export interface LiveSignalStats {
  pair: string;
  timeframe: string;
  sampleSize: number;
  wins: number;
  losses: number;
  pending: number;
  winRatePct: number | null;
  hasEnoughSample: boolean;
  minRequiredSample: number;
  label: string;
  recentRecords: LiveSignalRecord[];
}
