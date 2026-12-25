import { useState, useEffect } from 'react';
import { Search, Globe, X, Check, RotateCcw } from 'lucide-react';
import {
  CountryTimezone,
  COUNTRIES,
  detectDeviceCountry,
  getDynamicOffsetLabel,
  formatTimeInZone,
} from '../lib/timezone';

interface CountryModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCountry: CountryTimezone;
  onSelectCountry: (country: CountryTimezone) => void;
}

export function CountryModal({ isOpen, onClose, selectedCountry, onSelectCountry }: CountryModalProps) {
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!isOpen) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearInterval(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const deviceCountry = detectDeviceCountry();

  const filtered = COUNTRIES.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.timeZoneId.toLowerCase().includes(search.toLowerCase()) ||
    c.abbrev.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Globe className="w-5 h-5 text-emerald-400" />
            Selecionar País / Fuso Horário
          </h3>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-white p-1 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <button
          onClick={() => {
            onSelectCountry(deviceCountry);
            onClose();
          }}
          className="w-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors"
        >
          <span className="flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5" />
            Usar fuso automático do dispositivo
          </span>
          <span className="font-mono text-[11px]">{deviceCountry.timeZoneId}</span>
        </button>

        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Pesquisar país ou fuso (ex: Angola, Lisboa, Brasília)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-9 pr-3 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
            autoFocus
          />
        </div>

        <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
          {filtered.map(country => {
            const dynamicOffset = getDynamicOffsetLabel(now, country.timeZoneId);
            const liveTime = formatTimeInZone(now, country.timeZoneId, '');
            const isSelected = selectedCountry.timeZoneId === country.timeZoneId;
            return (
              <button
                key={country.countryCode}
                onClick={() => {
                  onSelectCountry(country);
                  onClose();
                }}
                className={`w-full text-left px-4 py-3 rounded-xl text-xs flex items-center justify-between transition-colors ${
                  isSelected
                    ? 'bg-emerald-600 text-white font-bold shadow-sm'
                    : 'bg-zinc-950/60 text-zinc-300 hover:bg-zinc-800/80 border border-zinc-800/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-xl">{country.flag}</span>
                  <div>
                    <div className="font-bold">{country.name}</div>
                    <div className={`text-[10px] font-mono ${isSelected ? 'text-emerald-100' : 'text-zinc-400'}`}>
                      {country.timeZoneId} ({dynamicOffset})
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                    isSelected ? 'bg-emerald-700 text-white' : 'bg-zinc-900 text-zinc-300'
                  }`}>
                    {liveTime}
                  </span>
                  {isSelected && <Check className="w-4 h-4 text-white" />}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
