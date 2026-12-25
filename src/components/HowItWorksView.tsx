import { BookOpen, ShieldCheck, Activity, HelpCircle, CheckCircle2 } from 'lucide-react';
import { RiskBanner } from './RiskBanner';

export function HowItWorksView() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-8">
      <RiskBanner compact />

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 md:p-8 shadow-xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <BookOpen className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">Guia Educativo & Como Funciona o FX Radar</h2>
            <p className="text-xs text-zinc-400">Compreenda os indicadores técnicos e os conceitos fundamentais do Forex</p>
          </div>
        </div>

        <div className="space-y-6 text-sm text-zinc-300 leading-relaxed">
          {/* Section 1 */}
          <div className="space-y-3 bg-zinc-950 border border-zinc-800 p-5 rounded-xl">
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              1. Indicadores Técnicos Utilizados
            </h3>
            <div className="space-y-3 text-xs text-zinc-400">
              <div>
                <strong className="text-zinc-200">Média Móvel Exponencial (EMA 20, 50, 200):</strong> As EMAs dão mais peso aos preços recentes. Quando o preço está acima da EMA 20 e esta está acima da EMA 50, indica viés de alta.
              </div>
              <div>
                <strong className="text-zinc-200">RSI 14 (Índice de Força Relativa):</strong> Mede a velocidade e a variação dos movimentos de preço. Valores acima de 70 indicam sobrecompra (potencial exaustão compradora), enquanto valores abaixo de 30 indicam sobrevenda.
              </div>
              <div>
                <strong className="text-zinc-200">MACD (Moving Average Convergence Divergence):</strong> Indicador de momentum que mostra a relação entre duas EMAs. O histograma reflete a força da tendência atual.
              </div>
              <div>
                <strong className="text-zinc-200">Bandas de Bollinger (20, 2):</strong> Medem a volatilidade criando um canal em redor da média móvel. Toques nas bandas indicam testagem de suporte ou resistência dinâmica.
              </div>
              <div>
                <strong className="text-zinc-200">ATR 14 (Average True Range):</strong> Mede a volatilidade absoluta do mercado em pips, essencial para posicionar o stop loss corretamente.
              </div>
            </div>
          </div>

          {/* Section 2 */}
          <div className="space-y-3 bg-zinc-950 border border-zinc-800 p-5 rounded-xl">
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-emerald-400" />
              2. Forex vs Opções Binárias
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              O <strong className="text-zinc-200">Forex (Foreign Exchange)</strong> é o mercado global interbancário onde moedas são negociadas. Nele, você controla o tamanho da posição (lotes), utiliza stop loss para limitar perdas e pode manter uma operação aberta durante segundos ou semanas. <strong className="text-red-400">Opções Binárias</strong> são apostas de "tudo ou nada" de curto prazo em plataformas não reguladas, frequentemente associadas a esquemas de risco elevado e promessas de dinheiro fácil. O FX Radar é estritamente dedicado ao mercado Forex profissional e análise técnica real.
            </p>
          </div>

          {/* Section 3 */}
          <div className="space-y-3 bg-zinc-950 border border-zinc-800 p-5 rounded-xl">
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              3. Alavancagem e Stop Loss
            </h3>
            <div className="space-y-2 text-xs text-zinc-400">
              <div>
                <strong className="text-zinc-200">Alavancagem:</strong> Permite negociar posições maiores do que o capital depositado na corretora. Embora possa potenciar lucros, multiplica exponencialmente o risco de perda total da conta.
              </div>
              <div>
                <strong className="text-zinc-200">Stop Loss:</strong> Ordem automática de fecho de posição que protege o capital contra movimentos adversos do mercado. Nunca opere sem stop loss.
              </div>
            </div>
          </div>

          {/* Section 4 */}
          <div className="space-y-3 bg-zinc-950 border border-zinc-800 p-5 rounded-xl">
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              4. Como o Robô Decide (Regras Honestas)
            </h3>
            <div className="space-y-2 text-xs text-zinc-400">
              <div>
                <strong className="text-zinc-200">Fontes Reais:</strong> Bitcoin (BTC/USD) usa Binance pública (com espelho oficial data-api.binance.vision como reserva). Forex e futuros de ouro (GC=F) usam Yahoo Finance. Sem dados reais ou se estiverem atrasados (&gt;90s) ou congelados, o robô devolve <strong className="text-zinc-200">SEM SINAL</strong>.
              </div>
              <div>
                <strong className="text-zinc-200">Apenas Velas Fechadas + Filtros Anti-Armadilha:</strong> Todos os cálculos ignoram velas em formação e bloqueiam entradas contra a EMA200, mercado lateral (ADX &lt; 18), esticamento extremo em Bollinger + RSI, rejeição forte por pavio (&ge;65%) e proximidade excessiva de suporte/resistência.
              </div>
              <div>
                <strong className="text-zinc-200">Regras Especiais do 1m:</strong> Atualiza uma vez por novo minuto fechado, confirma com M5 e M15 (mostra <strong className="text-amber-300">AGUARDAR</strong> quando há conflito), marca <strong className="text-rose-300">EXPIRADO</strong> quando a hora exata de entrada já passou e guarda os acertos/erros do 1m separados dos outros tempos. Sem 20 testes reais, mostra <strong className="text-amber-300">confiança desconhecida</strong>.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
