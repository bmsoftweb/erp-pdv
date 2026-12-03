import React, { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { BOTAO_SECUNDARIO } from './Janela';

/**
 * Botão de câmera ao lado do campo: lê o QR code ou o código de barras da comanda/mesa pelo leitor do próprio navegador
 * (BarcodeDetector: Chrome do Android). Onde não existe (iPhone, Firefox), o botão não aparece e digita-se o número.
 * A câmera só abre em HTTPS ou localhost.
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

function Leitor({ onLido, onFechar }: { onLido: (codigo: string) => void; onFechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    let fluxo: MediaStream | null = null;
    let timer = 0;
    (async () => {
      try {
        fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!vivo) return fluxo.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = fluxo;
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
  }, []);

  return (
    <div className="fixed inset-0 z-[300] bg-black flex flex-col" onKeyDown={(e) => e.key === 'Escape' && onFechar()}>
      <video ref={video} className="flex-1 min-h-0 w-full object-cover" muted playsInline />
      {/* Mira no meio */}
      <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="w-64 h-64 max-w-[70vw] max-h-[70vw] border-2 border-white/80 rounded-xl" />
      </div>
      <div className="absolute inset-x-0 bottom-0 p-4 flex flex-col items-center gap-3 bg-gradient-to-t from-black/80">
        <p className="text-white text-sm text-center">{erro || 'Aponte para o QR code ou o código de barras'}</p>
        <button type="button" autoFocus className="px-5 py-3 rounded-lg bg-white text-stone-900 font-semibold flex items-center gap-2 cursor-pointer" onClick={onFechar}>
          <X size={18} /> Cancelar
        </button>
      </div>
    </div>
  );
}
