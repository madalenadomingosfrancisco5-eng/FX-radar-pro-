# FX Radar — Ferramenta Profissional de Análise Técnica de Forex

O **FX Radar** é uma aplicação web moderna, mobile-first, desenvolvida em Next.js / Vite + React + TypeScript + Tailwind CSS, dedicada à análise técnica de pares de moedas forex e ouro (XAU/USD) com dados de mercado reais.

---

## Funcionalidades Principais

1. **Seletor de Par com Pesquisa Rápida:** Suporta EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, USD/CAD, NZD/USD, EUR/GBP, EUR/JPY, GBP/JPY e XAU/USD.
2. **Timeframes Múltiplos:** M5, M15, M30, H1, H4 e D1.
3. **Indicadores Técnicos Reais:** EMA 20, 50, 200, RSI 14, MACD 12/26/9, Bandas de Bollinger 20/2, ATR 14 e Suportes/Resistências.
4. **Pontuação e Viés Transparentes:** Fórmula ponderada de -100 a +100 com explicitação do peso e valor de cada indicador.
5. **Gráfico de Velas Interativo:** Powered by Lightweight Charts (TradingView) com sobreposição de EMAs e Bandas de Bollinger.
6. **Alertas Sonoros:** Gerados via Web Audio API (sem ficheiros externos).
7. **Atualização Automática Opcional:** Reanálise automática a cada vela fechada (com pausa automática se o separador estiver em segundo plano).
8. **Calculadora de Risco:** Cálculo de tamanho da posição em lotes com alerta para risco superior a 2%.
9. **Backtest Honesto:** Simulação da estratégia nas últimas 1000 velas com relatório de ganhos, perdas, drawdown e curva de capital.
10. **Histórico Local e Guia Educativo:** Armazenamento em `localStorage` das últimas 20 análises e secção educativa completa.

---

## Como Obter a Chave de API (Opcional)

Por padrão, a aplicação utiliza a API pública do Yahoo Finance para dados de forex e ouro em tempo real sem exigir chave de API. Caso pretenda utilizar uma chave personalizada da Twelve Data ou Alpha Vantage:
1. Registe-se em [Twelve Data](https://twelvedata.com/) para obter uma chave gratuita.
2. Configure a variável de ambiente `MARKET_API_KEY`.

---

## Como Correr Localmente

1. Instalar as dependências:
   ```bash
   npm install
   ```
2. Iniciar o servidor de desenvolvimento:
   ```bash
   npm run dev
   ```
3. Aceder a `http://localhost:3000` no navegador.

---

## Como Publicar na Vercel Passo a Passo

1. Crie um repositório no GitHub com o código do projeto.
2. Aceda a [Vercel](https://vercel.com) e clique em **Add New Project**.
3. Importe o seu repositório do GitHub.
4. (Opcional) Nas definições do projeto na Vercel, adicione a variável de ambiente `MARKET_API_KEY` se utilizar um fornecedor externo.
5. Clique em **Deploy**. A Vercel detetará automaticamente o Vite/React e publicará a aplicação.

---

## Aviso de Risco
> Isto é uma ferramenta educativa de análise técnica, não é aconselhamento financeiro. A maioria dos traders de retalho perde dinheiro em forex. Nunca arrisque dinheiro que não pode perder.
