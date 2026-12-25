import { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, X, RefreshCw, Play, Pause, AlertTriangle, CheckCircle2, Monitor } from 'lucide-react';
import { CountryTimezone, formatTimeInZone } from '../lib/timezone';
import { playSound } from '../lib/sound';

interface LiveCameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCountry: CountryTimezone;
  selectedPair: string;
  selectedTimeframe: string;
  soundEnabled: boolean;
  onAnalysisResult: (result: any) => void;
}

export function LiveCameraModal({
  isOpen,
  onClose,
  selectedCountry,
  selectedPair,
  selectedTimeframe,
  soundEnabled,
  onAnalysisResult,
}: LiveCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef(false);
  const captureRef = useRef<() => Promise<void>>(async () => {});

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isLoopActive, setIsLoopActive] = useState(false);
  const [mode, setMode] = useState<'camera' | 'screen'>('camera');
  const [statusMessage, setStatusMessage] = useState<string>('Aponte a câmara ao gráfico do computador ou ecrã.');
  const [qualityWarning, setQualityWarning] = useState<string | null>(null);
  const [lastSignalTime, setLastSignalTime] = useState<number>(0);

  const stopActiveStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopLoop = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsLoopActive(false);
  }, []);

  const startStream = useCallback(async (useScreen = false, overrideFacingMode?: 'environment' | 'user') => {
    const activeFacing = overrideFacingMode || facingMode;
    try {
      stopActiveStream();

      if (!navigator.mediaDevices) {
        setStatusMessage('Dispositivo sem acesso a câmara/partilha de ecrã neste navegador.');
        setQualityWarning('MediaDevices indisponível (use HTTPS ou upload de screenshot).');
        return;
      }

      let mediaStream: MediaStream;
      if (useScreen) {
        if (!navigator.mediaDevices.getDisplayMedia) {
          setStatusMessage('Partilha de ecrã não suportada neste dispositivo/navegador.');
          setQualityWarning('Partilha de ecrã indisponível neste navegador.');
          return;
        }
        mediaStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
        setMode('screen');
      } else {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: activeFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        setMode('camera');
      }

      const videoTrack = mediaStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          stopLoop();
          stopActiveStream();
          setStatusMessage('Partilha/câmara terminada pelo utilizador.');
        };
      }

      streamRef.current = mediaStream;
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        await videoRef.current.play().catch(() => {});
      }
      setStatusMessage(
        useScreen
          ? 'Partilha de ecrã ativa. Clique em iniciar análise.'
          : `Câmara (${activeFacing === 'environment' ? 'traseira' : 'frontal'}) ativa. Posicione o gráfico dentro da moldura.`
      );
      setQualityWarning(null);
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || err?.message?.includes('Permission denied')) {
        setStatusMessage('Permissão negada. Permita o acesso nas definições do navegador ou use o upload.');
        setQualityWarning('Permissão de câmara/ecrã negada.');
      } else {
        setStatusMessage(`Erro ao iniciar ${useScreen ? 'partilha de ecrã' : 'câmara'}: ${err?.message || 'indisponível'}.`);
        setQualityWarning('Câmara ou partilha indisponível.');
      }
    }
  }, [facingMode, stopActiveStream]);

  useEffect(() => {
    if (!isOpen) {
      stopLoop();
      stopActiveStream();
      return;
    }
    startStream(false, facingMode);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      stopLoop();
      stopActiveStream();
    };
  }, [isOpen]);

  const captureAndAnalyze = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current || inFlightRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      setStatusMessage('A aguardar imagem da câmara...');
      return;
    }

    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

    inFlightRef.current = true;
    setStatusMessage('A verificar se a imagem é um gráfico de trading...');

    try {
      const res = await fetch('/api/ai-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          pair: selectedPair,
          timeframe: selectedTimeframe,
        }),
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!res.ok || !data) {
        setQualityWarning(data?.error || `Erro ao analisar imagem na IA (HTTP ${res.status}).`);
        setStatusMessage(`Falha na análise: ${data?.error || `HTTP ${res.status}`}`);
        return;
      }

      if (data.isTradingChart === false) {
        const msg = data.message || 'Isto não parece ser um gráfico de trading';
        setQualityWarning(msg);
        setStatusMessage(msg);
        return;
      }

      if (data.success && data.analysis) {
        setQualityWarning(null);
        onAnalysisResult(data.analysis);
        setStatusMessage(
          `Gráfico analisado às ${formatTimeInZone(new Date(), selectedCountry.timeZoneId, selectedCountry.abbrev)}`
        );

        const now = Date.now();
        if (soundEnabled && data.analysis.confidenceScore >= 75 && now - lastSignalTime > 30000) {
          if (data.analysis.recommendation === 'COMPRA' || data.analysis.recommendation === 'VENDA') {
            playSound('success', true);
            setLastSignalTime(now);
          }
        }
      }
    } catch (err: any) {
      setQualityWarning(err?.message || 'Erro de ligação ao servidor.');
      setStatusMessage('Falha ao processar frame.');
    } finally {
      inFlightRef.current = false;
    }
  }, [selectedPair, selectedTimeframe, selectedCountry, soundEnabled, lastSignalTime, onAnalysisResult]);

  useEffect(() => {
    captureRef.current = captureAndAnalyze;
  }, [captureAndAnalyze]);

  const toggleAnalysisLoop = () => {
    if (intervalRef.current) {
      stopLoop();
      setStatusMessage('Análise pausada.');
    } else {
      setIsLoopActive(true);
      setStatusMessage('Análise ao vivo a decorrer (1 frame a cada 4s)...');
      intervalRef.current = setInterval(() => {
        captureRef.current();
      }, 4000);
      captureRef.current();
    }
  };

  const switchCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    startStream(false, next);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-zinc-900 border border-zinc-800 rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[95vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-950">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">FX Radar • Câmara Ao Vivo & IA</h3>
              <p className="text-[11px] text-zinc-400">
                Ativo: <strong className="text-emerald-400">{selectedPair} ({selectedTimeframe})</strong>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-300 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Video Viewfinder Container */}
        <div className="relative bg-black flex-1 flex items-center justify-center overflow-hidden min-h-[300px] sm:min-h-[400px]">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-contain"
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Guide Frame Overlay */}
          <div className="absolute inset-8 sm:inset-12 border-2 border-dashed border-emerald-500/50 rounded-2xl pointer-events-none flex flex-col justify-between p-3">
            <div className="flex justify-between text-[10px] font-mono text-emerald-400 bg-black/60 px-2 py-1 rounded w-fit">
              <span>ENQUADRAMENTO DO GRÁFICO</span>
            </div>
            <div className="text-center text-[11px] text-zinc-300 bg-black/60 px-3 py-1 rounded w-fit mx-auto">
              Mantenha o ecrã estável e bem iluminado
            </div>
          </div>

          {qualityWarning && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-amber-950/90 border border-amber-500/60 text-amber-200 px-4 py-2 rounded-xl text-xs flex items-center gap-2 shadow-lg z-20 max-w-[90%]">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{qualityWarning}</span>
            </div>
          )}
        </div>

        {/* Status bar */}
        <div className="bg-zinc-950 px-5 py-2 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-400 font-mono">
          <span className="truncate flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            {statusMessage}
          </span>
          <span className="text-emerald-400 font-bold shrink-0">{selectedCountry.abbrev}</span>
        </div>

        {/* Control Actions */}
        <div className="p-4 bg-zinc-900 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {mode === 'camera' && (
              <button
                onClick={switchCamera}
                className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                title="Trocar Câmara"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Trocar
              </button>
            )}
            <button
              onClick={() => startStream(mode === 'camera')}
              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
              title="Alternar entre Câmara e Partilha de Ecrã"
            >
              <Monitor className="w-3.5 h-3.5" />
              {mode === 'camera' ? 'Partilhar Ecrã (PC)' : 'Usar Câmara'}
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={toggleAnalysisLoop}
              className={`px-6 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg transition-all ${
                isLoopActive
                  ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/20'
                  : 'bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white shadow-emerald-500/20'
              }`}
            >
              {isLoopActive ? (
                <>
                  <Pause className="w-4 h-4" /> Pausar Análise
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" /> Iniciar Análise Automática (4s)
                </>
              )}
            </button>

            <button
              onClick={onClose}
              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
