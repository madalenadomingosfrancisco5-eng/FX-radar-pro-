import { useEffect, useState } from 'react';
import { Activity, BarChart2, BookOpen, Volume2, VolumeX, ShieldCheck, Clock } from 'lucide-react';
import { CountryTimezone, formatTimeInZone, getDynamicOffsetLabel } from '../lib/timezone';

interface NavbarProps {
  currentTab: 'analysis' | 'backtest' | 'howitworks';
  setCurrentTab: (tab: 'analysis' | 'backtest' | 'howitworks') => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  selectedCountry: CountryTimezone;
  onOpenCountryModal: () => void;
}

export function Navbar({
  currentTab,
  setCurrentTab,
  soundEnabled,
  setSoundEnabled,
  selectedCountry,
  onOpenCountryModal,
}: NavbarProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const dynamicOffset = getDynamicOffsetLabel(now, selectedCountry.timeZoneId);
  const liveClock = formatTimeInZone(now, selectedCountry.timeZoneId, '');

  return (
    <header className="sticky top-0 z-50 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800">
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-600 flex items-center justify-center shadow-lg shadow-emerald-500/10 shrink-0">
            <Activity className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-lg text-white tracking-tight flex items-center gap-2">
              FX Radar
              <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-medium border border-emerald-500/30">
                PRO Real
              </span>
            </h1>
            <p className="text-xs text-zinc-400 hidden sm:block truncate">Análise Técnica & Gestão de Risco Forex</p>
          </div>
        </div>

        {/* Navigation tabs */}
        <nav className="hidden md:flex items-center gap-1 bg-zinc-900/80 p-1 rounded-xl border border-zinc-800">
          <button
            onClick={() => setCurrentTab('analysis')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
              currentTab === 'analysis'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            Análise
          </button>
          <button
            onClick={() => setCurrentTab('backtest')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
              currentTab === 'backtest'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Backtest
          </button>
          <button
            onClick={() => setCurrentTab('howitworks')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
              currentTab === 'howitworks'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Como Funciona
          </button>
        </nav>

        {/* Live Clock + Country button & Sound toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onOpenCountryModal}
            className="bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 px-3 py-1.5 rounded-xl text-xs font-medium text-white flex items-center gap-2 transition-colors shadow-sm"
            title={`Alterar país e fuso horário (${selectedCountry.timeZoneId})`}
          >
            <span className="text-base">{selectedCountry.flag}</span>
            <span className="hidden lg:flex flex-col items-start leading-tight">
              <span className="font-bold text-[11px]">{selectedCountry.name}</span>
              <span className="text-[10px] text-zinc-400 font-mono">{selectedCountry.timeZoneId} ({dynamicOffset})</span>
            </span>
            <span className="text-[11px] bg-zinc-950 px-2 py-0.5 rounded text-emerald-400 font-mono flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {liveClock}
            </span>
          </button>

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            title={soundEnabled ? 'Som ativado' : 'Som desativado'}
            className={`p-2.5 rounded-xl border text-xs font-medium transition-all flex items-center gap-1.5 ${
              soundEnabled
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile bottom navigation bar */}
      <div className="md:hidden flex items-center justify-around border-t border-zinc-800 bg-zinc-950 px-2 py-2">
        <button
          onClick={() => setCurrentTab('analysis')}
          className={`flex flex-col items-center gap-1 py-1 px-4 rounded-lg text-[11px] font-medium ${
            currentTab === 'analysis' ? 'text-emerald-400 bg-emerald-500/10' : 'text-zinc-400'
          }`}
        >
          <BarChart2 className="w-4 h-4" />
          Análise
        </button>
        <button
          onClick={() => setCurrentTab('backtest')}
          className={`flex flex-col items-center gap-1 py-1 px-4 rounded-lg text-[11px] font-medium ${
            currentTab === 'backtest' ? 'text-emerald-400 bg-emerald-500/10' : 'text-zinc-400'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          Backtest
        </button>
        <button
          onClick={() => setCurrentTab('howitworks')}
          className={`flex flex-col items-center gap-1 py-1 px-4 rounded-lg text-[11px] font-medium ${
            currentTab === 'howitworks' ? 'text-emerald-400 bg-emerald-500/10' : 'text-zinc-400'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          Guia
        </button>
      </div>
    </header>
  );
}
