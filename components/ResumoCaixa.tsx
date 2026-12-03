import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Lock, Printer, RefreshCw, Unlock, Wallet, type LucideIcon } from 'lucide-react';
import { Janela, BOTAO_PRIMARIO, BOTAO_SECUNDARIO } from './Janela';
import { INPUT_CLASS, LABEL_CLASS } from './campos';
import { NumberField } from './NumberField';
import { AvisoErro } from './AvisoErro';
import { api, moeda } from './Mesas';
import { nomeMeioPagamento } from '@/lib/fiscal';
import { imprimirTexto } from '@/lib/arquivos';

interface Soma { vendas: number; valor: number }
interface Movimento { tipo: 'U' | 'S'; valor: number; motivo: string; criado_em: string }
interface Turno {
  abertura: { troco: number; em: string } | null;
  formas: (Soma & { tPag: string })[];
  total: Soma;
  movimentos: Movimento[];
  suprimentos: number;
  sangrias: number;
  esperado: number;
}
type Modo = 'ver' | 'U' | 'S' | 'F';
/** Resposta do POST /api/caixa/fechar */
export interface Fechamento extends Turno {
  abertura: { troco: number; em: string };
  contado: number;
  diferenca: number;
  observacao: string;
  fechadoEm: string;
  caixa: number;
  operador: string;
}

const vendasTexto = (n: number) => `${n} ${n === 1 ? 'venda' : 'vendas'}`;
const dataHora = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;

/** Relatório do fechamento em 40 colunas (bobina), como a pré-conta e os comprovantes do TEF */
export function textoFechamento(f: Fechamento) {
  const L = 40;
  const centro = (t: string) => t.padStart(Math.floor((L + t.length) / 2)).padEnd(L);
  const linha = (e: string, d: string) => `${e.slice(0, L - d.length - 1).padEnd(L - d.length)}${d}`;
  const num = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const traco = '-'.repeat(L);
  const dinheiro = f.formas.find((x) => x.tPag === '01')?.valor ?? 0;
  const obs = f.observacao ? `Obs.: ${f.observacao}` : '';
  return [
    centro('FECHAMENTO DE CAIXA'),
    traco,
    `Caixa ${f.caixa}`,
    `Operador: ${f.operador}`.slice(0, L),
    linha('Abertura', dataHora(f.abertura.em)),
    linha('Fechamento', dataHora(f.fechadoEm)),
    traco,
    'VENDAS POR FORMA DE PAGAMENTO',
    ...(f.formas.length ? f.formas.map((x) => linha(`${nomeMeioPagamento(x.tPag)} (${x.vendas})`, num(x.valor))) : ['Nenhuma venda']),
    linha(`TOTAL (${vendasTexto(f.total.vendas)})`, `R$ ${num(f.total.valor)}`),
    traco,
    'DINHEIRO NA GAVETA',
    linha('Troco inicial', num(f.abertura.troco)),
    linha('Vendas em dinheiro (sem troco)', num(dinheiro)),
    linha('Suprimentos', `+ ${num(f.suprimentos)}`),
    linha('Sangrias', `- ${num(f.sangrias)}`),
    linha('Esperado', `R$ ${num(f.esperado)}`),
    linha('Contado', `R$ ${num(f.contado)}`),
    linha('Diferença', f.diferenca === 0 ? 'CONFERE' : `${f.diferenca > 0 ? 'SOBRA' : 'FALTA'} R$ ${num(Math.abs(f.diferenca))}`),
    ...(f.movimentos.length ? [traco, 'SUPRIMENTOS E SANGRIAS', ...f.movimentos.map((m) =>
      linha(`${m.criado_em.slice(11, 16)} ${m.tipo === 'S' ? 'Sangria' : 'Suprim.'} ${m.motivo}`, num(m.valor)))] : []),
    // Observação quebrada entre palavras (palavra maior que a linha é cortada)
    ...(obs ? [traco, ...(obs.match(/\S.{0,39}(?=\s|$)|\S{40}/g) ?? [])] : []),
    traco,
    '', '', '',
    centro('_'.repeat(30)),
    centro('Assinatura do operador'),
    '', '', '',
  ].join('\n');
}
/** Botões do rodapé no tamanho do dedo (monitor touch) */
const GRANDE = 'h-12 px-5 text-sm!';
const NOME: Record<Exclude<Modo, 'ver'>, string> = { U: 'Suprimento', S: 'Sangria', F: 'Fechar caixa' };

/**
 * Caixa do operador: abertura com o troco inicial, o que entrou no turno em cada forma de pagamento, suprimento,
 * sangria e fechamento com o dinheiro contado contra o esperado na gaveta
 */
export function ResumoCaixa({ onFechar, icones, confirmar }: {
  /** fechou = o caixa terminou fechado (o PDV volta para a abertura) */
  onFechar: (fechou: boolean) => void;
  icones: Record<string, LucideIcon>;
  confirmar: (mensagem: string, titulo?: string) => Promise<boolean>;
}) {
  const [turno, setTurno] = useState<Turno | null>(null);
  const [modo, setModo] = useState<Modo>('ver');
  const [valor, setValor] = useState('');
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [fechamento, setFechamento] = useState<Fechamento | null>(null);
  const [erro, setErro] = useState('');
  const campo = useRef<HTMLInputElement | null>(null);

  const carregar = () => api('/api/caixa/turno').then(setTurno).catch((e) => setErro(e.message));
  useEffect(() => void carregar(), []);
  // Caixa fechado: foco no troco inicial (chega depois da montagem da janela)
  useEffect(() => void (turno && !turno.abertura && campo.current?.focus()), [turno]);
  useEffect(() => {
    setValor('');
    setMotivo('');
    if (modo !== 'ver') setTimeout(() => campo.current?.focus(), 50);
  }, [modo]);

  const aberto = !!turno?.abertura;
  const sair = () => onFechar(!!turno && !aberto);
  const enviar = async (fn: () => Promise<void>) => {
    setSalvando(true);
    try {
      await fn();
    } catch (e: any) {
      setErro(e?.message || String(e));
    } finally {
      setSalvando(false);
    }
  };

  const abrir = () => enviar(async () => {
    await api('/api/caixa/abrir', { troco: Number(valor || 0) });
    onFechar(false);
  });
  const lancar = () => enviar(async () => {
    if (!(Number(valor) > 0)) throw new Error('Informe o valor.');
    await api('/api/caixa/movimento', { tipo: modo, valor: Number(valor), motivo });
    await carregar();
    setModo('ver');
  });
  const fechar = () => enviar(async () => {
    if (!(await confirmar(`Fechar o caixa com ${moeda(Number(valor || 0))} contados na gaveta? Depois só abrindo de novo.`, 'Fechamento do Caixa'))) return;
    const r: Fechamento = await api('/api/caixa/fechar', { contado: Number(valor || 0), motivo });
    setFechamento(r);
    setTurno({ ...turno!, abertura: null });
    setModo('ver');
    imprimir(r);
  });
  const imprimir = (f: Fechamento) => imprimirTexto(textoFechamento(f)).catch((e) => setErro(`Não foi possível imprimir o fechamento: ${e?.message || e}`));

  const diferenca = turno ? Math.round((Number(valor || 0) - turno.esperado) * 100) / 100 : 0;
  const Diferenca = ({ v }: { v: number }) => (
    <span className={`font-mono font-black tabular-nums ${v === 0 ? 'text-emerald-700' : v > 0 ? 'text-blue-700' : 'text-rose-600'}`}>
      {v === 0 ? 'Confere' : `${v > 0 ? 'Sobra' : 'Falta'} ${moeda(Math.abs(v))}`}
    </span>
  );

  const rodape = !turno ? (
    <button type="button" autoFocus className={`${BOTAO_SECUNDARIO} ${GRANDE}`} onClick={sair}>Voltar</button>
  ) : !aberto ? (
    <>
      <button type="button" className={`${BOTAO_SECUNDARIO} ${GRANDE}`} onClick={sair}>Voltar</button>
      {fechamento
        ? <button type="button" className={`${BOTAO_PRIMARIO} ${GRANDE}`} onClick={() => imprimir(fechamento)}><Printer size={18} /> Imprimir de novo</button>
        : <button type="button" className={`${BOTAO_PRIMARIO} ${GRANDE}`} disabled={salvando} onClick={abrir}><Unlock size={18} /> Abrir caixa</button>}
    </>
  ) : modo === 'ver' ? (
    <>
      {/* Foco no Voltar: o Enter não dispara fechamento nem sangria sem querer */}
      <button type="button" autoFocus className={`${BOTAO_SECUNDARIO} ${GRANDE} mr-auto`} onClick={sair}>Voltar</button>
      <button type="button" className={`${BOTAO_SECUNDARIO} ${GRANDE}`} onClick={() => setModo('U')}><ArrowDownToLine size={18} /> Suprimento</button>
      <button type="button" className={`${BOTAO_SECUNDARIO} ${GRANDE}`} onClick={() => setModo('S')}><ArrowUpFromLine size={18} /> Sangria</button>
      <button type="button" className={`${BOTAO_PRIMARIO} ${GRANDE}`} onClick={() => setModo('F')}><Lock size={18} /> Fechar caixa</button>
    </>
  ) : (
    <>
      <button type="button" className={`${BOTAO_SECUNDARIO} ${GRANDE}`} onClick={() => setModo('ver')}>Cancelar</button>
      <button type="button" className={`${BOTAO_PRIMARIO} ${GRANDE}`} disabled={salvando} onClick={modo === 'F' ? fechar : lancar}>
        {modo === 'F' ? <Lock size={18} /> : modo === 'U' ? <ArrowDownToLine size={18} /> : <ArrowUpFromLine size={18} />} {NOME[modo]}
      </button>
    </>
  );

  return (
    <Janela titulo={<><Wallet size={18} className="text-blue-600" /> Caixa</>} largura="max-w-2xl" onFechar={sair} rodape={rodape}>
      {!turno ? (
        <p className="text-sm text-stone-500 flex items-center gap-2"><RefreshCw size={14} className="animate-spin" /> Carregando…</p>
      ) : fechamento ? (
        <div className="space-y-2 text-base">
          <p className="font-bold text-emerald-700">Caixa fechado.</p>
          <p className="flex justify-between"><span>Dinheiro esperado na gaveta</span><span className="font-mono font-bold">{moeda(fechamento.esperado)}</span></p>
          <p className="flex justify-between"><span>Dinheiro contado</span><span className="font-mono font-bold">{moeda(fechamento.contado)}</span></p>
          <p className="flex justify-between"><span>Diferença</span><Diferenca v={fechamento.diferenca} /></p>
        </div>
      ) : !aberto ? (
        <div className="space-y-3">
          <p className="text-base font-bold text-stone-700">Caixa fechado.</p>
          <div className="w-64">
            <label className={LABEL_CLASS}>Troco inicial (fundo de caixa)</label>
            <NumberField value={valor} scale={2} onChange={setValor} inputRef={campo} className="h-14 w-full text-2xl! font-bold" />
          </div>
        </div>
      ) : modo !== 'ver' ? (
        <div className="space-y-4">
          <p className="text-base font-bold text-stone-700">
            {modo === 'U' ? 'Suprimento: dinheiro que entra na gaveta (ex.: reforço de troco).'
              : modo === 'S' ? 'Sangria: dinheiro que sai da gaveta (ex.: recolhido para o cofre).'
              : 'Conte o dinheiro da gaveta e informe o total.'}
          </p>
          <div className="flex gap-4 items-end">
            <div className="w-64">
              <label className={LABEL_CLASS}>{modo === 'F' ? 'Dinheiro contado' : 'Valor'}</label>
              <NumberField value={valor} scale={2} required onChange={setValor} inputRef={campo} className="h-14 w-full text-2xl! font-bold" />
            </div>
            {modo === 'F' && (
              <div className="pb-2 text-base">
                <p>Esperado: <span className="font-mono font-bold">{moeda(turno.esperado)}</span></p>
                <p>Diferença: <Diferenca v={diferenca} /></p>
              </div>
            )}
          </div>
          <div>
            <label className={LABEL_CLASS}>{modo === 'F' ? 'Observação (opcional)' : 'Motivo (opcional)'}</label>
            <input className={`${INPUT_CLASS} h-12`} maxLength={100} value={motivo} onFocus={(e) => e.target.select()} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-stone-500">Aberto em {dataHora(turno.abertura!.em)}, com {moeda(turno.abertura!.troco)} de troco inicial.</p>
          {!turno.formas.length ? (
            <p className="text-sm text-stone-500">Nenhuma venda neste turno.</p>
          ) : (
            // Mesmo formato do quadro do dinheiro logo abaixo: uma linha por forma e o total no pé
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 space-y-1 text-sm">
              {turno.formas.map((f) => {
                const Icone = icones[f.tPag] ?? Wallet;
                return (
                  <p key={f.tPag} className="flex items-center gap-2">
                    <Icone size={16} className="shrink-0 text-blue-600" />
                    <span className="flex-1 truncate">{nomeMeioPagamento(f.tPag)} <span className="text-stone-400">· {vendasTexto(f.vendas)}</span></span>
                    <span className="font-mono">{moeda(f.valor)}</span>
                  </p>
                );
              })}
              <p className="flex justify-between pt-1 border-t border-blue-200 text-base font-black text-blue-800">
                <span>Total de vendas <span className="text-sm font-semibold text-blue-700">· {vendasTexto(turno.total.vendas)}</span></span>
                <span className="font-mono">{moeda(turno.total.valor)}</span>
              </p>
            </div>
          )}

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 space-y-1 text-sm">
            <p className="flex justify-between"><span>Troco inicial</span><span className="font-mono">{moeda(turno.abertura!.troco)}</span></p>
            <p className="flex justify-between"><span>Vendas em dinheiro (sem o troco)</span><span className="font-mono">{moeda(turno.formas.find((f) => f.tPag === '01')?.valor ?? 0)}</span></p>
            <p className="flex justify-between"><span>Suprimentos</span><span className="font-mono">+ {moeda(turno.suprimentos)}</span></p>
            <p className="flex justify-between"><span>Sangrias</span><span className="font-mono">− {moeda(turno.sangrias)}</span></p>
            <p className="flex justify-between pt-1 border-t border-emerald-200 text-base font-black text-emerald-800">
              <span>Dinheiro na gaveta</span><span className="font-mono">{moeda(turno.esperado)}</span>
            </p>
          </div>

          {!!turno.movimentos.length && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-stone-500">Suprimentos e sangrias</p>
              {turno.movimentos.map((m, k) => (
                <p key={k} className="flex gap-3 text-sm border-t border-stone-100 pt-1">
                  <span className="text-stone-500 tabular-nums">{dataHora(m.criado_em).slice(11)}</span>
                  <span className={`font-semibold ${m.tipo === 'S' ? 'text-rose-600' : 'text-blue-700'}`}>{m.tipo === 'S' ? 'Sangria' : 'Suprimento'}</span>
                  <span className="flex-1 truncate text-stone-600">{m.motivo}</span>
                  <span className="font-mono tabular-nums">{moeda(m.valor)}</span>
                </p>
              ))}
            </div>
          )}
          <p className="text-[11px] text-stone-400">Só as vendas deste caixa desde a abertura, sem as canceladas.</p>
        </div>
      )}
      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro('')} />}
    </Janela>
  );
}
