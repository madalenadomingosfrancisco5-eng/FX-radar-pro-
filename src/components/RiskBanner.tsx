import { AlertTriangle } from 'lucide-react';

export function RiskBanner({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="bg-amber-950/40 border border-amber-600/40 text-amber-200 px-4 py-2.5 rounded-xl text-xs flex items-start gap-2.5 shadow-sm">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p>
          <strong className="text-amber-300 font-semibold">Aviso de Risco:</strong> Ferramenta de apoio à análise. Não garante resultados. Testar sempre em conta demo e usar gestão de risco.
        </p>
      </div>
    );
  }

  return (
    <footer className="bg-zinc-900 border-t border-zinc-800 py-4 px-4 text-center text-xs text-zinc-400">
      <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <p>
          <strong className="text-zinc-200">Aviso de Risco:</strong> Ferramenta de apoio à análise. Não garante resultados. Testar sempre em conta demo e usar gestão de risco.
        </p>
      </div>
    </footer>
  );
}
