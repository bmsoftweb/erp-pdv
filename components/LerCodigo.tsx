import React, { useEffect, useRef, useState } from 'react';
import { Camera, SwitchCamera, X } from 'lucide-react';
import { BOTAO_SECUNDARIO } from './Janela';

/**
 * Botão de câmera ao lado do campo: lê o QR code ou o código de barras da comanda/mesa pelo leitor do próprio navegador
 * (BarcodeDetector: Chrome do Android). Onde não existe (iPhone, Firefox), o botão não aparece e digita-se o número.
 * A câmera só abre em HTTPS ou localhost. Celular com mais de uma câmera traseira: "Trocar câmera" passa por elas
 * (a padrão pode ficar fora de foco de perto) e a escolhida fica lembrada no aparelho.
 * ponytail: só o leitor nativo; biblioteca de leitura (ex.: zxing) se precisar de câmera no iPhone
 */
const temLeitor = typeof window !== 'undefined' && 'BarcodeDetector' in window;

export function LerCodigo({ onLido, titulo = 'Ler com a câmera' }: { onLido: (codigo: string) => void; titulo?: string }) {
  const [aberto, setAberto] = useState(false);
  if (!temLeitor) return null;
  return (
    <>
      <button type="button" data-auxiliar className={`${BOTAO_SECUNDARIO} px-3! shrink-0`} title={titulo} onClick={() => setAberto(true)}>
        <Camera size={20} />
      </button>
      {aberto && <Leitor onLido={(c) => (setAberto(false), onLido(c))} onFechar={() => setAberto(false)} />}
    </>
  );
}

const CAMERA = 'pdv_camera_leitor';
const lerCamera = () => {
  try { return localStorage.getItem(CAMERA) ?? ''; } catch { return ''; }
};

function Leitor({ onLido, onFechar }: { onLido: (codigo: string) => void; onFechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState('');
  // Câmera escolhida (deviceId), lembrada no aparelho; sem escolha, a traseira padrão
  const [camera, setCamera] = useState<string>(() => lerCamera());
  const [cameras, setCameras] = useState<string[]>([]);
  const [atual, setAtual] = useState('');

  const trocar = () => {
    const proxima = cameras[(cameras.indexOf(atual) + 1) % cameras.length];
    if (!proxima || proxima === atual) return;
    try { localStorage.setItem(CAMERA, proxima); } catch { /* sem armazenamento: só não lembra */ }
    setCamera(proxima);
  };

  useEffect(() => {
    let vivo = true;
    let fluxo: MediaStream | null = null;
    let timer = 0;
    (async () => {
      try {
        const traseira = { video: { facingMode: 'environment' } };
        // A câmera lembrada pode ter sumido (outro aparelho, permissão): volta para a traseira padrão
        const f = await navigator.mediaDevices
          .getUserMedia(camera ? { video: { deviceId: { exact: camera } } } : traseira)
          .catch((e) => (camera && e?.name !== 'NotAllowedError' ? navigator.mediaDevices.getUserMedia(traseira) : Promise.reject(e)));
        fluxo = f;
        if (!vivo) return f.getTracks().forEach((t) => t.stop());
        const trilha = f.getVideoTracks()[0];
        // Foco contínuo, onde a câmera aceita (ajuda a ler de perto)
        await trilha.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] }).catch(() => {});
        setAtual(trilha.getSettings().deviceId ?? '');
        // Os nomes e ids das câmeras só vêm depois da permissão
        const lista = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').map((d) => d.deviceId);
        if (vivo) setCameras(lista);
        video.current!.srcObject = f;
        await video.current!.play();
        const leitor = new (window as any).BarcodeDetector();
        const procurar = async () => {
          if (!vivo) return;
          const [achado] = await leitor.detect(video.current).catch(() => []);
          if (achado?.rawValue && vivo) return onLido(String(achado.rawValue));
          timer = window.setTimeout(procurar, 150);
        };
        void procurar();
      } catch (e: any) {
        setErro(e?.name === 'NotAllowedError' ? 'Sem permissão para usar a câmera.' : 'Não foi possível abrir a câmera.');
      }
    })();
    return () => {
      vivo = false;
      clearTimeout(timer);
      fluxo?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  return (
    <div className="fixed inset-0 z-[300] bg-black flex flex-col" onKeyDown={(e) => e.key === 'Escape' && onFechar()}>
      <video ref={video} className="flex-1 min-h-0 w-full object-cover" muted playsInline />
      {/* Mira no meio */}
      <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="w-64 h-64 max-w-[70vw] max-h-[70vw] border-2 border-white/80 rounded-xl" />
      </div>
      <div className="absolute inset-x-0 bottom-0 p-4 flex flex-col items-center gap-3 bg-gradient-to-t from-black/80">
        <p className="text-white text-sm text-center">{erro || 'Aponte para o QR code ou o código de barras'}</p>
        <div className="flex gap-3">
          {cameras.length > 1 && (
            <button type="button" className="px-5 py-3 rounded-lg bg-white/15 text-white font-semibold flex items-center gap-2 cursor-pointer border border-white/40" onClick={trocar}>
              <SwitchCamera size={18} /> Trocar câmera ({cameras.indexOf(atual) + 1}/{cameras.length})
            </button>
          )}
          <button type="button" autoFocus className="px-5 py-3 rounded-lg bg-white text-stone-900 font-semibold flex items-center gap-2 cursor-pointer" onClick={onFechar}>
            <X size={18} /> Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
