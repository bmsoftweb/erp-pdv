import React, { useCallback, useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

/**
 * Palco: a área do meio da tela de venda (último item e vitrine/teclado). Os diálogos (Janela, confirmação, finalizar,
 * pesquisa...) abrem nele, com o cupom à vista; enquanto houver um aberto, a tela de venda tranca o resto (`inert`).
 * No palco o diálogo vira uma aba da área do meio (palco-aba no globals.css): fundo branco, sem moldura nem cantos.
 * Sem palco montado (outras telas: notas, cozinha, garçom), o diálogo cobre a tela toda, como antes.
 */
let palco: HTMLElement | null = null;
let abertas = 0;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};

export function Palco({ className = '', children }: { className?: string; children: React.ReactNode }) {
  const ref = useCallback((el: HTMLDivElement | null) => {
    palco = el;
    avisar();
  }, []);
  return (
    <div ref={ref} className={`relative ${className}`}>
      {children}
    </div>
  );
}

/** Fundo escuro do diálogo: no palco (absolute) ou na tela toda (fixed) */
export function Sobreposicao({ className = '', ...resto }: React.HTMLAttributes<HTMLDivElement>) {
  const alvo = useSyncExternalStore(assinar, () => palco);
  useEffect(() => {
    abertas++;
    avisar();
    return () => {
      abertas--;
      avisar();
    };
  }, []);
  return alvo
    ? createPortal(<div {...resto} className={`absolute inset-0 palco-aba ${className}`} />, alvo)
    : <div {...resto} className={`fixed inset-0 ${className}`} />;
}

/** Há diálogo aberto no palco: a tela de venda tranca o EAN, o cupom, as funções e o topo */
export const palcoOcupado = () => abertas > 0 && palco !== null;
export const usePalcoOcupado = () => useSyncExternalStore(assinar, palcoOcupado);
