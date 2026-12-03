import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CornerDownLeft, Delete, Keyboard, ChevronDown, GripHorizontal, X } from 'lucide-react';

/**
 * Teclado virtual para telas touch sem teclado físico. Montado uma vez na raiz (como a Dica).
 *
 * Cada tecla age como a tecla física: primeiro um keydown no campo com foco (os atalhos do PDV, o Enter
 * que passa de campo, o Esc que fecha, os números dos menus e das confirmações funcionam igual); se ninguém
 * tratou (preventDefault), faz o efeito padrão: insere o caractere, apaga, ou envia o formulário no Enter.
 * As teclas não tiram o foco do campo. Campo numérico mostra só o teclado numérico.
 * Flutua por cima de tudo (diálogos inclusive) e é arrastado pela barra de cima; a posição fica no navegador.
 */

/** Escolha à mão (menu "Mais", login): vale até fechar o navegador */
const CHAVE_SESSAO = 'pdv_teclado_virtual';
/** Do cadastro do caixa (pdv_caixas.teclado_virtual), guardada para abrir certo mesmo sem conexão */
const CHAVE_CAIXA = 'pdv_teclado_caixa';
/** Teclado numérico no lugar da vitrine (pdv_caixas.painel_venda), guardado como o teclado do caixa */
const CHAVE_NUMERICO = 'pdv_teclado_numerico';
export const tecladoNumericoNaVenda = () => ler(() => localStorage, CHAVE_NUMERICO) === '1';
/** Disparado quando liga/desliga (menu, X do teclado, cadastro do caixa) */
export const EVENTO_TECLADO = 'pdv:teclado-virtual';
const EVENTO = EVENTO_TECLADO;

const ler = (armazenamento: () => Storage, chave: string) => {
  try {
    return armazenamento().getItem(chave);
  } catch {
    return null;
  }
};

/**
 * Ligado neste computador: a escolha à mão desta sessão; sem ela, o cadastro do caixa (BM-Master); sem caixa
 * (ou antes da coluna existir), liga sozinho em tela só de toque (sem mouse).
 */
export function tecladoLigado(): boolean {
  const v = ler(() => sessionStorage, CHAVE_SESSAO) ?? ler(() => localStorage, CHAVE_CAIXA);
  if (v !== null) return v === '1';
  return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
}

export function ligarTeclado(ligar: boolean) {
  try {
    sessionStorage.setItem(CHAVE_SESSAO, ligar ? '1' : '0');
  } catch {
    /* sem armazenamento: não guarda */
  }
  window.dispatchEvent(new Event(EVENTO));
}

/** Lê a configuração do caixa deste computador (rota sem login): ao carregar a página e a cada login (tela de venda) */
export function lerDoCaixa() {
  fetch('/api/caixa-local')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      const v = d?.caixa?.tecladoVirtual;
      const numerico = d?.caixa?.tecladoNumerico;
      try {
        if (typeof v === 'boolean') localStorage.setItem(CHAVE_CAIXA, v ? '1' : '0');
        if (typeof numerico === 'boolean') localStorage.setItem(CHAVE_NUMERICO, numerico ? '1' : '0');
      } catch {
        /* vale a detecção */
      }
      window.dispatchEvent(new Event(EVENTO));
    })
    .catch(() => {}); // sem conexão: vale a última configuração guardada
}

type Campo = HTMLInputElement | HTMLTextAreaElement;

const NAO_TEXTO = /^(checkbox|radio|button|submit|reset|file|color|range|image|hidden)$/;
function campoDe(el: Element | null): Campo | null {
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NAO_TEXTO.test(el.type))) {
    return el.disabled || el.readOnly ? null : el;
  }
  return null;
}

/** inputmode original (antes de virar "none" para o teclado do sistema não abrir junto) */
const modoOriginal = (c: Campo) => c.dataset.tecladoModo ?? c.getAttribute('inputmode') ?? '';
const numerico = (c: Campo | null) =>
  !!c && (/^(numeric|decimal|tel)$/.test(modoOriginal(c)) || (c instanceof HTMLInputElement && /^(number|tel)$/.test(c.type)));

function esconderTecladoDoSistema(c: Campo) {
  if (c.dataset.tecladoModo !== undefined) return;
  c.dataset.tecladoModo = c.getAttribute('inputmode') ?? '';
  c.setAttribute('inputmode', 'none');
}
function devolverTecladoDoSistema(c: Element | null) {
  const campo = campoDe(c);
  if (!campo || campo.dataset.tecladoModo === undefined) return;
  if (campo.dataset.tecladoModo) campo.setAttribute('inputmode', campo.dataset.tecladoModo);
  else campo.removeAttribute('inputmode');
  delete campo.dataset.tecladoModo;
}

/** Troca o valor como a digitação faria: o React (onChange) percebe pelo evento input */
function definirValor(c: Campo, valor: string, cursor: number) {
  const proto = c instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(c, valor);
  c.dispatchEvent(new Event('input', { bubbles: true }));
  try {
    c.setSelectionRange(cursor, cursor);
  } catch {
    /* tipos sem seleção (number) */
  }
}

function selecao(c: Campo): [number, number] {
  try {
    if (c.selectionStart !== null && c.selectionEnd !== null) return [c.selectionStart, c.selectionEnd];
  } catch {
    /* tipos sem seleção */
  }
  return [c.value.length, c.value.length];
}

/** Uma tecla: keydown no foco; sem tratamento, o efeito padrão */
export function teclar(tecla: string) {
  const alvo = (document.activeElement as HTMLElement | null) ?? document.body;
  const ev = new KeyboardEvent('keydown', { key: tecla, bubbles: true, cancelable: true });
  alvo.dispatchEvent(ev);
  const c = campoDe(alvo);
  if (ev.defaultPrevented || !c) return;
  const [ini, fim] = selecao(c);
  if (tecla === 'Backspace') {
    const de = ini === fim ? Math.max(0, ini - 1) : ini;
    definirValor(c, c.value.slice(0, de) + c.value.slice(fim), de);
  } else if (tecla === 'Enter') {
    if (c instanceof HTMLTextAreaElement) definirValor(c, c.value.slice(0, ini) + '\n' + c.value.slice(fim), ini + 1);
    else c.form?.requestSubmit();
  } else if (tecla.length === 1 || tecla === '00') {
    const novo = c.value.slice(0, ini) + tecla + c.value.slice(fim);
    if (c.maxLength > 0 && novo.length > c.maxLength) return;
    definirValor(c, novo, ini + tecla.length);
  }
}

/** Onde o operador deixou o teclado (canto superior esquerdo, em px); sem ela, embaixo no meio */
const CHAVE_POSICAO = 'pdv_teclado_posicao';
/** Só números (N) ou alfanumérico (A), escolhido na barra do teclado */
const CHAVE_MODO = 'pdv_teclado_modo';
type Posicao = { x: number; y: number };
const lerPosicao = (): Posicao | null => {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE_POSICAO) ?? 'null');
    return Number.isFinite(p?.x) && Number.isFinite(p?.y) ? p : null;
  } catch {
    return null;
  }
};
const gravarPosicao = (p: Posicao) => {
  try {
    localStorage.setItem(CHAVE_POSICAO, JSON.stringify(p));
  } catch {
    /* sem armazenamento: volta para baixo na próxima vez */
  }
};
/** Mantém o teclado inteiro dentro da janela */
const dentro = (x: number, y: number, el: HTMLElement): Posicao => ({
  x: Math.round(Math.max(0, Math.min(x, innerWidth - el.offsetWidth))),
  y: Math.round(Math.max(0, Math.min(y, innerHeight - el.offsetHeight))),
});

const LETRAS = ['qwertyuiop', 'asdfghjklç', 'zxcvbnm,.-'];
const NUMEROS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '00', ','];

const TECLA = 'h-11 rounded-lg bg-white border border-stone-300 shadow-xs text-lg font-semibold text-stone-800 active:bg-blue-100 active:border-blue-400 flex items-center justify-center cursor-pointer select-none touch-manipulation';
const TECLA_FUNCAO = `${TECLA} !bg-stone-100 text-sm`;

/**
 * Teclado numérico fixo na tela do caixa (no lugar da vitrine): as teclas valem no campo com foco, como o teclado
 * virtual; sem campo com foco, vão para o `padrao` (o EAN). Qtd = F3.
 */
export function TecladoNumerico({ padrao, className = '' }: { padrao: () => HTMLElement | null; className?: string }) {
  const K = 'rounded-xl bg-white border border-stone-300 shadow-xs text-3xl font-bold text-stone-800 active:bg-blue-100 active:border-blue-400 flex items-center justify-center gap-2 cursor-pointer select-none touch-manipulation';
  const F = `${K} !bg-stone-100 !text-base`;
  const apertar = (acao: () => void) => {
    if (!campoDe(document.activeElement)) padrao()?.focus();
    acao();
  };
  const limpar = () => {
    const c = campoDe(document.activeElement);
    if (!c) return;
    c.select();
    teclar('Backspace');
  };
  const tecla = (rotulo: React.ReactNode, acao: () => void, classe = K, titulo?: string) => (
    <button type="button" tabIndex={-1} title={titulo} className={classe}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => (e.preventDefault(), apertar(acao))}>
      {rotulo}
    </button>
  );
  const n = (d: string) => tecla(d, () => teclar(d));
  return (
    <div className={`grid grid-cols-4 grid-rows-4 gap-2 ${className}`}>
      {n('7')}{n('8')}{n('9')}{tecla(<Delete size={30} />, () => teclar('Backspace'), F, 'Apagar')}
      {n('4')}{n('5')}{n('6')}{tecla('Qtd', () => teclar('F3'), F, 'Quantidade do próximo item (F3)')}
      {n('1')}{n('2')}{n('3')}
      {tecla(<><CornerDownLeft size={26} /> Enter</>, () => teclar('Enter'), `${K} row-span-2 !bg-blue-600 !text-white !border-blue-600 active:!bg-blue-700 !text-xl`, 'Confirmar')}
      {tecla('Limpar', limpar, F, 'Apaga o campo inteiro')}{n('0')}{n('00')}
    </div>
  );
}

export function TecladoVirtual() {
  const [ligado, setLigado] = useState(tecladoLigado);
  const [recolhido, setRecolhido] = useState(false);
  const [campo, setCampo] = useState<Campo | null>(() => campoDe(document.activeElement));
  const [maiusculas, setMaiusculas] = useState(true);
  const [pos, setPos] = useState(lerPosicao);
  // Escolha do operador (N só números, A alfanumérico); sem ela, segue o campo (numérico mostra só números)
  const [modo, setModo] = useState(() => ler(() => localStorage, CHAVE_MODO));
  const caixa = useRef<HTMLDivElement>(null);
  const aberto = ligado && !recolhido;

  useEffect(() => {
    const mudou = () => setLigado(tecladoLigado());
    lerDoCaixa();
    window.addEventListener(EVENTO, mudou);
    return () => window.removeEventListener(EVENTO, mudou);
  }, []);

  // Acompanha o campo com foco (define o teclado numérico ou completo e esconde o teclado do sistema)
  useEffect(() => {
    const entrou = (e: FocusEvent) => {
      const c = campoDe(e.target as Element);
      if (c && aberto) esconderTecladoDoSistema(c);
      setCampo(c);
    };
    const saiu = (e: FocusEvent) => {
      devolverTecladoDoSistema(e.target as Element);
      setCampo(null);
    };
    document.addEventListener('focusin', entrou);
    document.addEventListener('focusout', saiu);
    const atual = campoDe(document.activeElement);
    if (atual && aberto) esconderTecladoDoSistema(atual);
    if (!aberto) devolverTecladoDoSistema(document.activeElement);
    return () => {
      document.removeEventListener('focusin', entrou);
      document.removeEventListener('focusout', saiu);
    };
  }, [aberto]);

  // Janela menor ou teclado mais largo (campo de texto depois do numérico): puxa de volta para dentro da tela
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!aberto || !el) return;
    const ajustar = () => setPos((p) => {
      if (!p) return p;
      const q = dentro(p.x, p.y, el);
      return q.x === p.x && q.y === p.y ? p : q;
    });
    ajustar();
    const obs = new ResizeObserver(ajustar);
    obs.observe(el);
    addEventListener('resize', ajustar);
    return () => {
      obs.disconnect();
      removeEventListener('resize', ajustar);
    };
  }, [aberto]);

  // Troca de só números para alfanumérico (ou o contrário): a borda direita fica onde o operador deixou e o
  // teclado cresce ou encolhe pela esquerda (as teclas numéricas, à direita, não saem do lugar)
  const soNumeros = modo ? modo === 'N' : numerico(campo);
  const largura = useRef(0);
  /** Borda direita escolhida ao arrastar: o alfanumérico que não cabe encosta na tela, e o numérico volta para ela */
  const borda = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const antes = largura.current;
    largura.current = el.offsetWidth;
    if (!antes || antes === el.offsetWidth) return;
    const r = el.getBoundingClientRect();
    borda.current ??= r.left + antes;
    const nova = dentro(borda.current - el.offsetWidth, r.top, el);
    setPos(nova);
    gravarPosicao(nova);
  }, [soNumeros, aberto]);

  // Arrasta pela barra de cima (mouse ou dedo); grava ao soltar
  const arrastar = (e: React.PointerEvent) => {
    const el = caixa.current;
    if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    let ultima = dentro(r.left, r.top, el);
    const mover = (m: PointerEvent) => setPos((ultima = dentro(m.clientX - dx, m.clientY - dy, el)));
    const soltar = () => {
      removeEventListener('pointermove', mover);
      removeEventListener('pointerup', soltar);
      removeEventListener('pointercancel', soltar);
      borda.current = ultima.x + el.offsetWidth;
      gravarPosicao(ultima);
    };
    addEventListener('pointermove', mover);
    addEventListener('pointerup', soltar);
    addEventListener('pointercancel', soltar);
  };

  if (!ligado) return null;

  // A tecla não pode levar o foco do campo: o mouse (mousedown) é barrado e a ação vai no pointerdown (toque rápido)
  const tecla = (rotulo: React.ReactNode, acao: () => void, classe = TECLA, titulo?: string) => (
    <button
      type="button"
      tabIndex={-1}
      title={titulo}
      className={classe}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        acao();
      }}
    >
      {rotulo}
    </button>
  );

  if (recolhido) {
    return (
      <div className="fixed bottom-2 left-1/2 -translate-x-1/2 z-[350]">
        {tecla(<><Keyboard size={18} /> <span className="text-xs">Teclado</span></>, () => setRecolhido(false), `${TECLA_FUNCAO} !h-9 px-3 gap-1.5 shadow-lg`, 'Mostrar o teclado virtual')}
      </div>
    );
  }

  const trocarModo = () => {
    const novo = soNumeros ? 'A' : 'N';
    setModo(novo);
    try {
      localStorage.setItem(CHAVE_MODO, novo);
    } catch {
      /* sem armazenamento: vale até recarregar */
    }
  };
  return (
    <div
      ref={caixa}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`fixed z-[350] max-w-[calc(100vw-1rem)] rounded-xl bg-stone-200/95 backdrop-blur-xs border border-stone-300 shadow-2xl px-1.5 pb-1.5 select-none ${pos ? '' : 'bottom-2 left-1/2 -translate-x-1/2'}`}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="flex h-12 items-center gap-1.5 py-1.5">
        {tecla(soNumeros ? 'Alfanumérico' : 'Só números', trocarModo, `${TECLA_FUNCAO} !h-9 px-3 shrink-0`, soNumeros ? 'Mostrar letras e números' : 'Mostrar só o teclado numérico')}
        <div
          className="flex h-full flex-1 items-center justify-center text-stone-400 cursor-grab active:cursor-grabbing touch-none"
          title="Arraste para mover o teclado"
          onPointerDown={arrastar}
        >
          <GripHorizontal size={20} />
        </div>
        {tecla(<><ChevronDown size={18} /> Recolher</>, () => setRecolhido(true), `${TECLA_FUNCAO} !h-9 px-3 gap-1 shrink-0`, 'Esconder o teclado virtual')}
        {/* Desliga como o menu "Mais" (vale até fechar o navegador) */}
        {tecla(<X size={20} />, () => ligarTeclado(false), `${TECLA_FUNCAO} !h-9 w-11 shrink-0 text-stone-500 active:!bg-red-100 active:!border-red-400 active:text-red-700`, 'Fechar o teclado virtual')}
      </div>
      <div className="flex gap-3 justify-center">
        {!soNumeros && (
          <div className="flex flex-col gap-1 w-[40rem] min-w-0 shrink">
            {LETRAS.map((linha, i) => (
              <div key={linha} className="flex gap-1">
                {i === 2 && tecla(maiusculas ? 'ABC' : 'abc', () => setMaiusculas(!maiusculas), `${TECLA_FUNCAO} flex-[1.5] ${maiusculas ? '!bg-blue-100 text-blue-700' : ''}`, 'Maiúsculas / minúsculas')}
                {[...linha].map((l) => {
                  const ch = maiusculas ? l.toUpperCase() : l;
                  return <React.Fragment key={l}>{tecla(ch, () => teclar(ch), `${TECLA} flex-1`)}</React.Fragment>;
                })}
              </div>
            ))}
            <div className="flex gap-1">
              {tecla('@', () => teclar('@'), `${TECLA} flex-1`)}
              {tecla('/', () => teclar('/'), `${TECLA} flex-1`)}
              {tecla('espaço', () => teclar(' '), `${TECLA_FUNCAO} flex-[6]`)}
              {tecla('*', () => teclar('*'), `${TECLA} flex-1`)}
              {tecla('+', () => teclar('+'), `${TECLA} flex-1`)}
            </div>
          </div>
        )}
        <div className="grid grid-cols-4 gap-1 w-[18rem] shrink-0">
          {NUMEROS.map((n, i) => (
            <React.Fragment key={n}>
              {tecla(n, () => teclar(n))}
              {i === 2 && tecla(<Delete size={22} />, () => teclar('Backspace'), TECLA_FUNCAO, 'Apagar')}
              {i === 5 && tecla('Esc', () => teclar('Escape'), TECLA_FUNCAO, 'Sair / fechar')}
              {i === 8 && (
                <div className="grid grid-rows-2 gap-1">
                  {tecla(<ArrowUp size={16} />, () => teclar('ArrowUp'), `${TECLA_FUNCAO} !h-5`, 'Para cima')}
                  {tecla(<ArrowDown size={16} />, () => teclar('ArrowDown'), `${TECLA_FUNCAO} !h-5`, 'Para baixo')}
                </div>
              )}
              {i === 11 && tecla(<><CornerDownLeft size={20} /> <span className="text-sm">Enter</span></>, () => teclar('Enter'), `${TECLA} !bg-blue-600 !text-white !border-blue-600 active:!bg-blue-700 gap-1`, 'Confirmar / próximo campo')}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
