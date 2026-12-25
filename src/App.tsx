import { useState } from 'react';
import { Navbar } from './components/Navbar';
import { AnalysisView } from './components/AnalysisView';
import { BacktestView } from './components/BacktestView';
import { HowItWorksView } from './components/HowItWorksView';
import { RiskBanner } from './components/RiskBanner';
import { CountryModal } from './components/CountryModal';
import { getSavedCountry, saveCountry, CountryTimezone } from './lib/timezone';

export default function App() {
  const [currentTab, setCurrentTab] = useState<'analysis' | 'backtest' | 'howitworks'>('analysis');
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState<CountryTimezone>(getSavedCountry());
  const [isCountryModalOpen, setIsCountryModalOpen] = useState(false);

  const handleSelectCountry = (country: CountryTimezone) => {
    setSelectedCountry(country);
    saveCountry(country);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-white">
      <Navbar
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        soundEnabled={soundEnabled}
        setSoundEnabled={setSoundEnabled}
        selectedCountry={selectedCountry}
        onOpenCountryModal={() => setIsCountryModalOpen(true)}
      />

      <main className="flex-1">
        {currentTab === 'analysis' && (
          <AnalysisView soundEnabled={soundEnabled} selectedCountry={selectedCountry} />
        )}
        {currentTab === 'backtest' && <BacktestView />}
        {currentTab === 'howitworks' && <HowItWorksView />}
      </main>

      <RiskBanner />

      <CountryModal
        isOpen={isCountryModalOpen}
        onClose={() => setIsCountryModalOpen(false)}
        selectedCountry={selectedCountry}
        onSelectCountry={handleSelectCountry}
      />
    </div>
  );
}
