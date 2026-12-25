import { useEffect, useRef } from 'react';
import { createChart, ColorType, IChartApi, CandlestickSeries, LineSeries, LineStyle } from 'lightweight-charts';
import { Candle, IndicatorResult, getPriceDecimals } from '../lib/indicators';

interface ChartSignalLines {
  stopLoss: number;
  tp1: number;
  tp2: number;
  support?: number;
  resistance?: number;
  isBuy: boolean;
}

interface ChartProps {
  candles: Candle[];
  indicators: IndicatorResult;
  pair: string;
  timeframe: string;
  signalLines?: ChartSignalLines | null;
}

export function Chart({ candles, indicators, pair, timeframe, signalLines }: ChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!chartContainerRef.current) return;

    const container = chartContainerRef.current;
    const decimals = getPriceDecimals(pair);
    const minMove = Number((1 / Math.pow(10, decimals)).toFixed(decimals));

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: '#09090b' },
        textColor: '#a1a1aa',
      },
      grid: {
        vertLines: { color: '#27272a' },
        horzLines: { color: '#27272a' },
      },
      width: container.clientWidth,
      height: 430,
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: '#3f3f46',
      },
      rightPriceScale: {
        borderColor: '#3f3f46',
      },
    });

    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
      priceFormat: {
        type: 'price',
        precision: decimals,
        minMove,
      },
    });

    candleSeries.setData(
      candles.map(c => ({
        time: c.time as any,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    // Real signal SL / TP / S/R price lines
    if (signalLines) {
      if (signalLines.stopLoss > 0) {
        candleSeries.createPriceLine({
          price: signalLines.stopLoss,
          color: '#ef4444',
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'SL',
        });
      }
      if (signalLines.tp1 > 0) {
        candleSeries.createPriceLine({
          price: signalLines.tp1,
          color: '#10b981',
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'TP1',
        });
      }
      if (signalLines.tp2 > 0) {
        candleSeries.createPriceLine({
          price: signalLines.tp2,
          color: '#06b6d4',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'TP2',
        });
      }
      if (signalLines.support && signalLines.support > 0) {
        candleSeries.createPriceLine({
          price: signalLines.support,
          color: 'rgba(16, 185, 129, 0.5)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'Suporte',
        });
      }
      if (signalLines.resistance && signalLines.resistance > 0) {
        candleSeries.createPriceLine({
          price: signalLines.resistance,
          color: 'rgba(239, 68, 68, 0.5)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'Resist.',
        });
      }
    }

    // EMA 20
    const ema20Series = chart.addSeries(LineSeries, {
      color: '#3b82f6',
      lineWidth: 2,
      title: 'EMA 20',
      priceLineVisible: false,
    });
    ema20Series.setData(
      candles.map((c, i) => ({
        time: c.time as any,
        value: indicators.ema20[i] || c.close,
      }))
    );

    // EMA 50
    const ema50Series = chart.addSeries(LineSeries, {
      color: '#eab308',
      lineWidth: 2,
      title: 'EMA 50',
      priceLineVisible: false,
    });
    ema50Series.setData(
      candles.map((c, i) => ({
        time: c.time as any,
        value: indicators.ema50[i] || c.close,
      }))
    );

    // EMA 200 (Macro trend filter used by the robot)
    const ema200Series = chart.addSeries(LineSeries, {
      color: '#f97316',
      lineWidth: 2,
      title: 'EMA 200',
      priceLineVisible: false,
    });
    ema200Series.setData(
      candles.map((c, i) => ({
        time: c.time as any,
        value: indicators.ema200[i] || c.close,
      }))
    );

    // Bollinger Bands Upper & Lower
    const upperBBSeries = chart.addSeries(LineSeries, {
      color: 'rgba(168, 85, 247, 0.55)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      title: 'BB Sup.',
      priceLineVisible: false,
    });
    upperBBSeries.setData(
      candles.map((c, i) => ({
        time: c.time as any,
        value: indicators.bollinger.upper[i] || c.close,
      }))
    );

    const lowerBBSeries = chart.addSeries(LineSeries, {
      color: 'rgba(168, 85, 247, 0.55)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      title: 'BB Inf.',
      priceLineVisible: false,
    });
    lowerBBSeries.setData(
      candles.map((c, i) => ({
        time: c.time as any,
        value: indicators.bollinger.lower[i] || c.close,
      }))
    );

    chart.timeScale().fitContent();

    const resizeObserver = new ResizeObserver(() => {
      if (container && chartRef.current) {
        chartRef.current.applyOptions({ width: container.clientWidth });
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, indicators, pair, signalLines]);

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
          <h3 className="text-sm font-semibold text-white">Gráfico Técnico ({pair} • {timeframe})</h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-500"></span>EMA 20</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-500"></span>EMA 50</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-500"></span>EMA 200</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-purple-500"></span>Bollinger</span>
        </div>
      </div>
      <div ref={chartContainerRef} className="w-full h-[430px] rounded-xl overflow-hidden" />
    </div>
  );
}
