import React, { useEffect, useState } from 'react';

/**
 * UF do PAF-NFC-e da filial logada (sys_empresas.paf_uf, devolvida pelo /api/user). null = a filial não usa PAF;
 * undefined = ainda não se sabe (sem login, offline ou erro), e aí a tela mostra o que o PAF pede: na dúvida, PAF ligado.
 */
type PafUf = string | null | undefined;

/** Cabeçalho do cupom na tela (emitente do erp-nfe, como no DANFE NFC-e) */
export interface CabecalhoCupom { linhas: string[]; homologacao: boolean }

/** Filial da sessão: UF do PAF, se é bar/restaurante (mesas e comandas) e o cabeçalho do cupom */
interface Filial { pafUf: PafUf; restaurante: boolean; cupom: CabecalhoCupom | null }

let cache: Promise<Filial> | null = null;
const ouvintes = new Set<() => void>();

const ler = () =>
  (cache ??= fetch('/api/user')
    .then((r) => (r.ok ? r.json() : null))
    .then((u: any): Filial => ({ pafUf: u && 'pafUf' in u ? u.pafUf : undefined, restaurante: !!u?.restaurante, cupom: u?.cupom ?? null }))
    .catch((): Filial => ({ pafUf: undefined, restaurante: false, cupom: null }))
    .then((f) => {
      if (f.pafUf === undefined) cache = null; // sem resposta: tenta de novo na próxima leitura
      return f;
    }));

/** Chamado no login: outra filial sem recarregar a página (as telas abertas releem) */
export const esquecerPaf = () => {
  cache = null;
  ouvintes.forEach((f) => f());
};

function useFilial(): Filial {
  const [f, setF] = useState<Filial>({ pafUf: undefined, restaurante: false, cupom: null });
  useEffect(() => {
    let vivo = true;
    const atualizar = () => void ler().then((v) => vivo && setF(v));
    atualizar();
    ouvintes.add(atualizar);
    return () => {
      vivo = false;
      ouvintes.delete(atualizar);
    };
  }, []);
  return f;
}

export const usePafUf = (): PafUf => useFilial().pafUf;

/** Filial de bar/restaurante: mesas e comandas no caixa (sem resposta do servidor, desligado) */
export const useRestaurante = (): boolean => useFilial().restaurante;

/** Mostra o conteúdo só quando a filial usa (ou pode usar) o PAF: some só quando se sabe que não usa */
export const SoComPaf: React.FC<{ children: React.ReactNode }> = ({ children }) => (usePafUf() === null ? null : <>{children}</>);

/** Cabeçalho do cupom: o último que o servidor mandou fica no navegador para a tela continuar igual sem conexão */
export function useCabecalhoCupom(): CabecalhoCupom | null {
  const { pafUf, cupom } = useFilial();
  const lido = pafUf !== undefined; // undefined = sem resposta do servidor
  useEffect(() => {
    if (!lido) return;
    try {
      if (cupom) localStorage.setItem('pdv_cabecalho_cupom', JSON.stringify(cupom));
      else localStorage.removeItem('pdv_cabecalho_cupom');
    } catch {}
  }, [lido, cupom]);
  if (lido) return cupom;
  try {
    return JSON.parse(localStorage.getItem('pdv_cabecalho_cupom') || 'null');
  } catch {
    return null;
  }
}
