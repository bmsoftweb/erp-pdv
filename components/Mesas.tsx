import React, { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Ban, LayoutGrid, LogOut, Minus, Plus, Printer, RefreshCw, Undo2, Utensils } from 'lucide-react';
import { toast } from 'sonner';
import { Janela, BOTAO_PRIMARIO, BOTAO_SECUNDARIO } from './Janela';
import { INPUT_CLASS, LABEL_CLASS } from './campos';
import { AvisoErro } from './AvisoErro';
import { ConfirmDialog } from './ConfirmDialog';
import { NumberField } from './NumberField';
import { erroDe, imprimirTexto } from '@/lib/arquivos';
import { buscarProdutos, db, porKg, type LocalProduct } from '@/lib/localDB';
import { carregarCategorias, Foto, type Categoria } from './PesquisaCategoria';
import { LerCodigo } from './LerCodigo';

/**
 * Mesas e comandas do caixa (PAF-NFC-e SC, Requisito XIII; rotas em server/contas.ts): abre no 1º item, lança,
 * transfere (item, parte dele ou a conta inteira) e marca item contestado. Não há como excluir item: ele sai por
 * transferência ou pela nota. "Fechar" leva a conta para a venda do caixa, que é a tela de emissão; sem onFecharConta
 * (celular do garçom) não há fechamento.
 */

export interface ItemConta {
  id: number;
  produtoId: number;
  nome: string;
  unidade: string;
  /** Arredonda (A) ou trunca (T) o total do item */
  iat: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
  balanca: boolean;
  lancadoEm: string;
  usuario: string;
  /** "Transf. da Mesa xxx" (Requisito XIII, III) */
  transferencia: string;
  contestado: { em: string; motivo: string } | null;
}
/** mesa: na comanda, a mesa onde o cliente está (entrega do pedido; aparece na cozinha) */
export interface Conta { id: number; tipo: 'M' | 'C'; numero: string; mesa?: string; abertaEm: string; itens: ItemConta[]; total: number }
interface Resumo { id: number; tipo: 'M' | 'C'; numero: string; mesa?: string; abertaEm: string; itens: number; total: number }
const GRADE_MAPA = 'grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2';

/** Toda tela com itens de conta aberta, menos a de emissão (Requisito XIII, § 3º) */
export const AVISO_CONTA = 'AGUARDE A EMISSÃO DO DOCUMENTO FISCAL';

export const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = (s: string) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}` : '');
export const qtdTexto = (q: number, un: string) => (q % 1 || un.toUpperCase() === 'KG' ? q.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : String(q));
export const nomeConta = (tipo: string) => (tipo === 'C' ? 'Comanda' : 'Mesa');
/** O mesmo número do servidor (numeroConta): letras e dígitos; só dígitos, sem zeros à esquerda */
export const normal = (v: string) => {
  const s = v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 13);
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
};

export async function api(url: string, corpo?: unknown) {
  const r = await fetch(url, corpo === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(await erroDe(r));
  return r.json();
}

const ICONE = 'p-1.5 rounded-lg cursor-pointer disabled:cursor-not-allowed';

/**
 * Pré-conta (conferência impressa da mesa, Requisito XIII, § 3º): o aviso obrigatório, os itens e o total, sem nenhum
 * dado de documento fiscal. O contestado fica de fora (não é cobrado na conta). 40 colunas, como os comprovantes do TEF.
 */
export function textoPreConta(c: Conta, agora: string) {
  const L = 40;
  const centro = (t: string) => t.padStart(Math.floor((L + t.length) / 2)).padEnd(L);
  const linha = (e: string, d: string) => `${e.slice(0, L - d.length - 1).padEnd(L - d.length)}${d}`;
  const num = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const itens = c.itens.filter((i) => !i.contestado);
  const total = Math.round(itens.reduce((s, i) => s + i.valorTotal, 0) * 100) / 100;
  return [
    centro('CONFERÊNCIA DE CONSUMO'),
    centro('AGUARDE A EMISSÃO DO'),
    centro('DOCUMENTO FISCAL'),
    '-'.repeat(L),
    linha(`${nomeConta(c.tipo)} ${c.numero}`, dataHora(agora)),
    '-'.repeat(L),
    ...itens.flatMap((i) => [
      i.nome.slice(0, L),
      linha(`  ${qtdTexto(i.quantidade, i.unidade)} ${i.unidade.toLowerCase()} x ${num(i.valorUnitario)}`, num(i.valorTotal)),
    ]),
    '-'.repeat(L),
    linha('TOTAL', `R$ ${num(total)}`),
    '-'.repeat(L),
    centro('AGUARDE A EMISSÃO DO'),
    centro('DOCUMENTO FISCAL'),
    '', '', '',
  ].join('\n');
}

/** Pelo agente de impressão; sem ele, pelo navegador */
async function imprimirPreConta(c: Conta) {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  await imprimirTexto(textoPreConta(c, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`));
}

/**
 * garcom: celular do garçom; ler a comanda/mesa pela câmera já vai para o lançamento, a comanda pede a mesa, os botões
 * do rodapé são só ícones e não aparece valor (só quantidades; a pré-conta impressa continua com os valores)
 */
export function Mesas({ onFechar, onFecharConta, garcom }: { onFechar: () => void; onFecharConta?: (c: Conta, contestados: boolean) => void; garcom?: boolean }) {
  const [abertas, setAbertas] = useState<Resumo[]>([]);
  const [numero, setNumero] = useState('');
  // Lembra o último "Abrir como": o bar que controla por comanda não troca a cada leitura
  const [tipo, setTipoState] = useState<'M' | 'C'>(() => {
    try { return localStorage.getItem('pdv_abrir_como') === 'C' ? 'C' : 'M'; } catch { return 'M'; }
  });
  const setTipo = (t: 'M' | 'C') => {
    setTipoState(t);
    try { localStorage.setItem('pdv_abrir_como', t); } catch { /* sem armazenamento: só não lembra */ }
  };
  const [conta, setConta] = useState<Conta | null>(null);
  /** Número sem conta aberta: abre ao lançar o 1º item */
  const [livre, setLivre] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [tela, setTela] = useState<'lista' | 'lancar' | 'transferir' | 'contestar'>('lista');
  /** Item da transferência ou da contestação; null na transferência = a conta inteira */
  const [item, setItem] = useState<ItemConta | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const numeroRef = useRef<HTMLInputElement>(null);
  const detalhe = useRef<HTMLDivElement>(null);
  /** Mesas ativas do cadastro (Mais → Mesas do salão): o mapa com livres e ocupadas; vazio = sem mapa */
  const [salao, setSalao] = useState<{ numero: string; nome: string; area: string }[]>([]);

  const listar = () => api('/api/contas').then((d) => setAbertas(d.contas)).catch((e) => setErro(e.message));
  useEffect(() => {
    void listar();
    api('/api/salao').then((d) => setSalao(d.mesas.filter((m: any) => m.ativo))).catch(() => setSalao([]));
  }, []);
  // Celular: a conta fica embaixo da lista; rola até ela ao abrir
  useEffect(() => {
    if (conta?.id || livre) detalhe.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [conta?.id, livre]);

  const abrir = async (n: string, lancarDepois = false) => {
    const num = normal(n);
    if (!num) return setErro('Informe o número da mesa ou comanda.');
    try {
      const d = await api(`/api/contas/${encodeURIComponent(num)}`);
      // Mesma regra do servidor (conferirMesa), avisada já no Enter em vez de só no primeiro item
      if (!d.conta && tipo === 'M' && salao.length && !salao.some((m) => m.numero === num))
        return setErro(`A mesa ${num} não está no cadastro de mesas ativas (Mais → Mesas do salão). Para comanda, abra como Comanda.`);
      setConta(d.conta);
      setLivre(d.conta ? null : num);
      setNumero('');
      if (lancarDepois) setTela('lancar');
    } catch (e: any) {
      setErro(e.message);
    }
  };

  /** Resposta das ações: a conta atualizada (null = deixou de estar aberta) */
  const atualizar = (c: Conta | null) => {
    setConta(c);
    if (c) setLivre(null);
    setTela('lista');
    void listar();
  };

  const executar = async (fn: () => Promise<void>) => {
    if (ocupado) return;
    setOcupado(true);
    try {
      await fn();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  };

  const aviso = erro && <AvisoErro mensagem={erro} onFechar={() => setErro('')} />;
  const atual = conta?.numero ?? livre;
  const tipoAtual = conta?.tipo ?? tipo;

  if (tela === 'lancar' && atual) return (<>{aviso}<Lancar numero={atual} tipo={tipoAtual} mesaAtual={conta?.mesa ?? ''} garcom={garcom} onVoltar={() => setTela('lista')} onLancado={(c) => { setConta(c); setLivre(null); void listar(); }} onErro={setErro} /></>);
  if (tela === 'transferir' && conta) return (<>{aviso}<Transferir conta={conta} item={item} onVoltar={() => setTela('lista')} onFeito={async (destino) => {
    // A origem pode ter deixado de estar aberta (transferiu tudo): recarrega pelo número
    const d = await api(`/api/contas/${encodeURIComponent(conta.numero)}`);
    atualizar(d.conta);
    toast.success(`Transferido para ${nomeConta(tipoAtual).toLowerCase()} ${destino}.`);
  }} onErro={setErro} /></>);
  if (tela === 'contestar' && conta && item) return (<>{aviso}<Contestar item={item} onVoltar={() => setTela('lista')} onFeito={async () => {
    atualizar((await api(`/api/contas/${encodeURIComponent(conta.numero)}`)).conta);
  }} onErro={setErro} /></>);

  const contestados = conta?.itens.filter((i) => i.contestado).length ?? 0;
  const comandas = abertas.filter((a) => a.tipo === 'C');
  const itensTexto = (n: number) => `${n} ${n === 1 ? 'item' : 'itens'}`;
  /** Quadrinho do mapa: ocupada = âmbar com a luz acesa; a linha de baixo diz o que tem (sem valor no garçom) */
  const cartao = (numero: string, ocupada: boolean, linha: string, dica: string, onClick: () => void) => (
    <button
      key={numero}
      type="button"
      title={dica || undefined}
      onClick={onClick}
      className={`relative rounded-lg border px-2 py-2 text-left cursor-pointer transition-colors ${ocupada ? 'bg-amber-50 border-amber-300 hover:bg-amber-100' : 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-100'}`}
    >
      {/* Ocupada: luzinha vermelha neon acesa no canto */}
      {ocupada && (
        <span aria-hidden className="absolute top-2 right-2 size-2.5">
          <span className="absolute inset-0 rounded-full bg-red-500 opacity-60 animate-ping" />
          <span className="absolute inset-0 rounded-full bg-red-500 shadow-[0_0_4px_1px_#ef4444,0_0_12px_3px_rgba(239,68,68,.55)]" />
        </span>
      )}
      <span className="block text-lg font-black text-stone-900 leading-tight truncate pr-3">{numero}</span>
      <span className="block text-[11px] truncate text-stone-500">{linha}</span>
    </button>
  );
  const BOTAO_RODAPE = garcom ? `${BOTAO_SECUNDARIO} px-3!` : BOTAO_SECUNDARIO;
  const rotulo = (texto: string) => (garcom ? null : <span>{texto}</span>);
  const normais = (conta?.itens.length ?? 0) - contestados;

  return (
    <Janela
      titulo={<><Utensils size={18} className="text-blue-600" /> Mesas e comandas</>}
      onFechar={onFechar}
      largura="max-w-5xl"
      rodape={
        <>
          {/* Bem à esquerda do rodapé, na altura dos botões (data-auxiliar: o Enter da janela não os aperta) */}
          <span className="mr-auto flex gap-2.5">
            {salao.length > 0 && (
              <button type="button" data-auxiliar className={`${BOTAO_SECUNDARIO} px-3!`} title="Mapa do salão" onClick={() => (setConta(null), setLivre(null))}><LayoutGrid size={20} /></button>
            )}
            <button type="button" data-auxiliar className={`${BOTAO_SECUNDARIO} px-3!`} title="Atualizar" onClick={() => void listar()}><RefreshCw size={20} /></button>
          </span>
          {/* Garçom (celular): só os ícones, numa linha; o nome fica na dica */}
          <button type="button" className={BOTAO_RODAPE} title={garcom ? 'Sair' : undefined} onClick={onFechar}>{garcom ? <LogOut size={20} /> : 'Sair (Esc)'}</button>
          {atual && <button type="button" className={BOTAO_RODAPE} title={garcom ? 'Lançar item' : undefined} onClick={() => setTela('lancar')}><Plus size={garcom ? 20 : 16} />{rotulo('Lançar item')}</button>}
          {conta && (
            <button type="button" className={BOTAO_RODAPE} title={garcom ? `Transferir ${nomeConta(conta.tipo).toLowerCase()}` : undefined} onClick={() => { setItem(null); setTela('transferir'); }}>
              <ArrowRightLeft size={garcom ? 20 : 16} />{rotulo(`Transferir ${nomeConta(conta.tipo).toLowerCase()}`)}
            </button>
          )}
          {conta && normais > 0 && (
            <button type="button" className={BOTAO_RODAPE} title="Pré-conta" data-dica-desc="Conferência impressa para o cliente, com o aviso e sem dados de documento fiscal"
              onClick={() => imprimirPreConta(conta).catch((e) => setErro(e?.message || String(e)))}>
              <Printer size={garcom ? 20 : 16} />{rotulo('Pré-conta')}
            </button>
          )}
          {onFecharConta && conta && contestados > 0 && (
            <button type="button" className={BOTAO_SECUNDARIO} title="Fechar os contestados" data-dica-desc="NFC-e só dos itens contestados, cancelada logo depois de autorizada" onClick={() => onFecharConta(conta, true)}>
              <Ban size={16} /> Fechar contestados
            </button>
          )}
          {onFecharConta && conta && (
            <button type="button" className={BOTAO_PRIMARIO} disabled={!normais} onClick={() => onFecharConta(conta, false)}>
              Fechar {nomeConta(conta.tipo).toLowerCase()}
            </button>
          )}
        </>
      }
    >
      {aviso}
      <div className="flex flex-col sm:flex-row gap-5 sm:min-h-[24rem]">
        <div className="sm:w-56 shrink-0 flex flex-col gap-3">
          <div>
            <label className={LABEL_CLASS}>Mesa ou comanda</label>
            <div className="flex gap-2">
              <input
                ref={numeroRef}
                autoFocus
                className={`${INPUT_CLASS} font-mono uppercase`}
                value={numero}
                maxLength={13}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setNumero(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  void abrir(numero);
                }}
                placeholder="Número + Enter"
              />
              <LerCodigo titulo="Ler a mesa ou comanda" onLido={(c) => void abrir(c, garcom)} />
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS}>Abrir como</label>
            <select className={INPUT_CLASS} value={tipo} onChange={(e) => setTipo(e.target.value as 'M' | 'C')}>
              <option value="M">Mesa</option>
              <option value="C">Comanda</option>
            </select>
          </div>
          <span className="mt-1 text-xs font-semibold text-stone-500">Abertas ({abertas.length})</span>
          <div className="flex-1 overflow-y-auto -mr-2 pr-2 space-y-1.5 max-h-[30vh] sm:max-h-[50vh]">
            {abertas.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => void abrir(a.numero)}
                className={`w-full text-left px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${conta?.id === a.id ? 'bg-blue-50 border-blue-300' : 'border-stone-200 hover:bg-stone-50'}`}
              >
                <span className="flex justify-between font-bold text-stone-800 text-sm">
                  <span>{nomeConta(a.tipo)} {a.numero}</span>
                  {!garcom && <span>{moeda(a.total)}</span>}
                </span>
                <span className="text-stone-400">{dataHora(a.abertaEm)} · {a.itens} {a.itens === 1 ? 'item' : 'itens'}</span>
              </button>
            ))}
            {!abertas.length && <p className="text-xs text-stone-400">Nenhuma mesa ou comanda aberta.</p>}
          </div>
        </div>

        <div ref={detalhe} className="flex-1 min-w-0 flex flex-col scroll-mt-2">
          {!atual && !salao.length && !comandas.length && <p className="m-auto text-sm text-stone-400">Digite o número ou escolha uma das abertas.</p>}
          {/* Mapa: mesas do salão (verde livre, âmbar ocupada) e, abaixo de uma linha, as comandas abertas; tocar abre */}
          {!atual && (salao.length > 0 || comandas.length > 0) && (
            <div className="space-y-4">
              {[...new Set(salao.map((m) => m.area))].map((area) => (
                <div key={area}>
                  <p className="text-xs font-semibold text-stone-500 mb-2">{area || 'Mesas'}</p>
                  <div className={GRADE_MAPA}>
                    {salao.filter((m) => m.area === area).map((m) => {
                      // Ocupada: a conta da própria mesa (bar que controla por mesa) ou comanda aberta com essa mesa
                      const aberta = abertas.find((a) => a.tipo === 'M' && a.numero === m.numero);
                      const naMesa = comandas.filter((c) => c.mesa === m.numero);
                      const todas = [...(aberta ? [aberta] : []), ...naMesa];
                      const linha = !todas.length ? m.nome || 'Livre'
                        : garcom ? (naMesa.length ? naMesa.map((c) => c.numero).join(', ') : itensTexto(aberta!.itens))
                        : moeda(todas.reduce((t, c) => t + c.total, 0));
                      const tocar = () => {
                        // Mesa ocupada só por comanda: abre a comanda; mais de uma, o garçom escolhe nas comandas abaixo
                        if (!aberta && naMesa.length === 1) return void abrir(naMesa[0].numero);
                        if (!aberta && naMesa.length > 1) return void toast.info(`Mesa ${m.numero}: comandas ${naMesa.map((c) => c.numero).join(', ')}. Toque na comanda.`);
                        setTipo('M');
                        void abrir(m.numero);
                      };
                      return cartao(m.numero, todas.length > 0, linha, m.nome, tocar);
                    })}
                  </div>
                </div>
              ))}
              {comandas.length > 0 && (
                <div className={salao.length ? 'border-t border-stone-200 pt-4' : ''}>
                  <p className="text-xs font-semibold text-stone-500 mb-2">Comandas</p>
                  <div className={GRADE_MAPA}>
                    {comandas.map((c) => cartao(c.numero, true, garcom ? (c.mesa ? `Mesa ${c.mesa}` : itensTexto(c.itens)) : moeda(c.total), c.mesa ? `Mesa ${c.mesa}` : '', () => void abrir(c.numero)))}
                  </div>
                </div>
              )}
              <p className="text-[11px] text-stone-400">{salao.length ? 'Verde: livre · Âmbar: ocupada. ' : ''}Toque para abrir.</p>
            </div>
          )}
          {livre && !conta && (
            <div className="m-auto text-center space-y-2">
              <p className="text-lg font-bold text-stone-800">{nomeConta(tipo)} {livre}</p>
              <p className="text-sm text-stone-500">Livre: abre ao lançar o primeiro item.</p>
            </div>
          )}
          {conta && (
            <>
              <div className="flex justify-between items-end mb-3">
                <div>
                  <p className="text-lg font-bold text-stone-900">{nomeConta(conta.tipo)} {conta.numero}{conta.mesa && <span className="font-semibold text-stone-500"> · Mesa {conta.mesa}</span>}</p>
                  <p className="text-xs text-stone-500">Aberta em {dataHora(conta.abertaEm)}</p>
                </div>
                {!garcom && <p className="text-2xl font-bold text-stone-900">{moeda(conta.total)}</p>}
              </div>
              {/* Requisito XIII, § 3º; no garçom não aparece (decisão do Luis em 03/12/2026, mesmo com o § 3º citando o celular do garçom) */}
              {!garcom && <p className="mb-3 py-2 rounded-lg bg-amber-100 border border-amber-300 text-center text-sm font-black tracking-wide text-amber-900">{AVISO_CONTA}</p>}
              <div className="overflow-auto border border-stone-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-stone-50 text-stone-500">
                    <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:font-semibold [&>th]:border-b [&>th]:border-stone-200">
                      <th className="text-left">Item</th>
                      <th className="text-right">Qtd</th>
                      {!garcom && <th className="text-right">Unitário</th>}
                      {!garcom && <th className="text-right">Total</th>}
                      <th className="text-center">Lançado</th>
                      <th className="text-center w-24">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {conta.itens.map((i) => (
                      <tr key={i.id} className={`[&>td]:px-2 [&>td]:py-1.5 ${i.contestado ? 'bg-rose-50/60' : ''}`}>
                        <td>
                          <span className="font-semibold text-stone-800">{i.nome}</span>
                          {i.transferencia && <span className="block text-[11px] text-blue-700">{i.transferencia}</span>}
                          {i.balanca && <span className="block text-[11px] text-stone-500">Peso da balança</span>}
                          {i.contestado && <span className="block text-[11px] text-rose-700">Contestado: {i.contestado.motivo}</span>}
                        </td>
                        <td className="text-right font-mono">{qtdTexto(i.quantidade, i.unidade)} {i.unidade.toLowerCase()}</td>
                        {!garcom && <td className="text-right font-mono">{moeda(i.valorUnitario)}</td>}
                        {!garcom && <td className="text-right font-mono font-semibold">{moeda(i.valorTotal)}</td>}
                        <td className="text-center text-stone-500">{dataHora(i.lancadoEm).slice(11)}{i.usuario && <span className="block text-[10px]">{i.usuario}</span>}</td>
                        <td className="text-center whitespace-nowrap">
                          <button type="button" className={`${ICONE} text-blue-600 hover:bg-blue-50`} title="Transferir" data-dica-desc="Leva o item (ou parte dele) para outra mesa ou comanda" onClick={() => { setItem(i); setTela('transferir'); }}>
                            <ArrowRightLeft size={16} />
                          </button>
                          {/* Contestar e desfazer dividem a posição: nunca aparecem juntos */}
                          {i.contestado ? (
                            <button type="button" disabled={ocupado} className={`${ICONE} text-stone-600 hover:bg-stone-100`} title="Desfazer contestação" data-dica-desc="O item volta para a nota da conta"
                              onClick={() => void executar(async () => {
                                await api(`/api/contas/itens/${i.id}/contestar`, { marcar: false });
                                atualizar((await api(`/api/contas/${encodeURIComponent(conta.numero)}`)).conta);
                              })}>
                              <Undo2 size={16} />
                            </button>
                          ) : (
                            <button type="button" className={`${ICONE} text-rose-600 hover:bg-rose-50`} title="Contestar" data-dica-desc="Consumidor não reconhece o item: ele sai numa NFC-e à parte, cancelada logo depois" onClick={() => { setItem(i); setTela('contestar'); }}>
                              <Ban size={16} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {contestados > 0 && <p className="mt-2 text-[11px] text-stone-500">Itens contestados não entram na nota da {nomeConta(conta.tipo).toLowerCase()}: saem em "Fechar contestados".</p>}
            </>
          )}
        </div>
      </div>
    </Janela>
  );
}

/**
 * Lança itens na conta (abre no 1º). Cards com foto das categorias da pesquisa por categoria (código 77); a busca
 * (código, código de barras ou nome) filtra os cards. Tocar no card soma 1 ao pedido (pesado: pede o peso); o − do
 * card ou da lista tira 1, e do 1 para 0 pergunta antes. "Lançar" manda o pedido inteiro. Preço no servidor.
 */
function Lancar({ numero, tipo, mesaAtual, garcom, onVoltar, onLancado, onErro }: {
  numero: string; tipo: 'M' | 'C'; mesaAtual: string; garcom?: boolean; onVoltar: () => void; onLancado: (c: Conta) => void; onErro: (m: string) => void;
}) {
  // Comanda: mesa onde o cliente está, para a entrega; obrigatória no garçom, opcional no caixa
  const [mesa, setMesa] = useState(mesaAtual);
  const pedeMesa = tipo === 'C';
  const mesaRef = useRef<HTMLInputElement>(null);
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState<LocalProduct[]>([]);
  const [todos, setTodos] = useState<LocalProduct[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [categoria, setCategoria] = useState<Categoria | null>(null);
  const [pedido, setPedido] = useState<{ p: LocalProduct; qtd: string }[]>([]);
  const [pergunta, setPergunta] = useState<{ mensagem: string; titulo: string; confirmar: string; acao: () => void } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const buscaRef = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void carregarCategorias().then(setCategorias);
    db.products.orderBy('nome').toArray().then(setTodos).catch(() => setTodos([]));
  }, []);

  useEffect(() => {
    const t = busca.trim();
    if (!t) return setAchados([]);
    let vivo = true;
    void buscarProdutos(t, 60).then((l) => vivo && setAchados(l));
    return () => {
      vivo = false;
    };
  }, [busca]);

  // ponytail: no máximo 120 cards (sem paginação); a busca acha o resto. Sem preço não lança (o servidor recusa)
  const cards = (busca.trim() ? achados : categoria ? todos.filter((p) => categoria.ids.includes(Number(p.categoria_id))) : todos)
    .filter((p) => Number(p.preco_venda) > 0)
    .slice(0, 120);

  const qtdDe = (id: number) => pedido.find((x) => x.p.id === id)?.qtd;
  const focarPeso = (id: number) =>
    setTimeout(() => lista.current?.querySelector<HTMLInputElement>(`[data-qtd="${id}"] input`)?.focus(), 50);

  const somar = (p: LocalProduct) => {
    const ja = qtdDe(p.id);
    if (porKg(p)) {
      if (ja === undefined) setPedido([...pedido, { p, qtd: '' }]);
      return focarPeso(p.id);
    }
    setPedido(ja === undefined ? [...pedido, { p, qtd: '1' }] : pedido.map((x) => (x.p.id === p.id ? { ...x, qtd: String((Number(x.qtd) || 0) + 1) } : x)));
  };

  const tirar = (p: LocalProduct) => {
    const q = Number(qtdDe(p.id)) || 0;
    if (q > 1 && !porKg(p)) return setPedido(pedido.map((x) => (x.p.id === p.id ? { ...x, qtd: String(q - 1) } : x)));
    setPergunta({ mensagem: `Tirar ${p.nome} do pedido?`, titulo: 'Remoção de Item do Pedido', confirmar: 'Tirar', acao: () => setPedido((l) => l.filter((x) => x.p.id !== p.id)) });
  };

  const voltar = () => {
    if (!pedido.length) return onVoltar();
    setPergunta({ mensagem: `Sair sem lançar ${pedido.length === 1 ? 'o item escolhido' : `os ${pedido.length} itens escolhidos`}?`, titulo: 'Pedido não Lançado', confirmar: 'Sair', acao: onVoltar });
  };

  const total = pedido.reduce((t, x) => t + (Number(x.qtd) || 0) * Number(x.p.preco_venda), 0);

  const lancar = async () => {
    if (!pedido.length) return onErro('Escolha os produtos.');
    const semQtd = pedido.find((x) => !(Number(x.qtd) > 0));
    if (semQtd) return (onErro(`Informe ${porKg(semQtd.p) ? 'o peso' : 'a quantidade'} de ${semQtd.p.nome}.`), focarPeso(semQtd.p.id));
    if (pedeMesa && garcom && !normal(mesa)) return (onErro('Informe a mesa onde está o cliente da comanda.'), mesaRef.current?.focus());
    setOcupado(true);
    try {
      const d = await api(`/api/contas/${encodeURIComponent(numero)}/itens`, {
        tipo,
        mesa: pedeMesa ? normal(mesa) || undefined : undefined,
        itens: pedido.map((x) => ({ produtoId: x.p.id, quantidade: Number(x.qtd) })),
      });
      onLancado(d.conta);
      toast.success(`${pedido.length === 1 ? pedido[0].p.nome + ' lançado' : `${pedido.length} itens lançados`} na ${nomeConta(tipo).toLowerCase()} ${numero}.`);
      onVoltar(); // lançou: volta para a conta
    } catch (e: any) {
      onErro(e.message);
    } finally {
      setOcupado(false);
    }
  };

  const chip = (ativo: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer whitespace-nowrap ${ativo ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-stone-200 text-stone-600 hover:border-blue-300'}`;
  const BOLA = 'w-[30px] h-[30px] !min-h-0 shrink-0 rounded-full flex items-center justify-center cursor-pointer';

  return (
    <>
      <Janela
        titulo={<><Plus size={18} className="text-blue-600" /> Lançar na {nomeConta(tipo).toLowerCase()} {numero}</>}
        largura="max-w-6xl h-[90vh]"
        onFechar={voltar}
        rodape={
          <>
            <button type="button" className={BOTAO_SECUNDARIO} onClick={voltar}>Voltar (Esc)</button>
            <button type="button" className={BOTAO_PRIMARIO} disabled={ocupado || !pedido.length} onClick={() => void lancar()}>
              Lançar{pedido.length ? ` (${pedido.length})` : ''}
            </button>
          </>
        }
      >
        <div className="h-full flex flex-col gap-3 min-h-0">
        {pedeMesa && (
          <div className="shrink-0 w-full sm:w-64">
            <label className={LABEL_CLASS}>Mesa do cliente (entrega)</label>
            <div className="flex gap-2">
              <input
                ref={mesaRef}
                autoFocus={garcom && !mesaAtual}
                required={garcom}
                className={`${INPUT_CLASS} font-mono uppercase`}
                value={mesa}
                maxLength={13}
                inputMode="numeric"
                onFocus={(e) => e.target.select()}
                onChange={(e) => setMesa(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  e.stopPropagation();
                  buscaRef.current?.focus();
                }}
                placeholder="Número da mesa"
              />
              <LerCodigo titulo="Ler a mesa" onLido={(c) => (setMesa(normal(c)), buscaRef.current?.focus())} />
            </div>
          </div>
        )}
        <div className="flex-1 flex flex-col md:flex-row gap-4 min-h-0">
          {/* Cards: busca e categorias no alto, os cards rolam */}
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <div>
              <label className={LABEL_CLASS}>Produto (código, código de barras ou nome)</label>
              <input
                ref={buscaRef}
                autoFocus={!(pedeMesa && garcom && !mesaAtual)}
                className={INPUT_CLASS}
                value={busca}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (!achados[0]) return;
                  somar(achados[0]);
                  if (!porKg(achados[0])) setBusca('');
                }}
              />
            </div>
            {categorias.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1 shrink-0">
                <button type="button" className={chip(!categoria && !busca.trim())} onClick={() => (setCategoria(null), setBusca(''))}>Todos</button>
                {categorias.map((c) => (
                  <button key={c.id} type="button" className={chip(categoria?.id === c.id && !busca.trim())} onClick={() => (setCategoria(c), setBusca(''))}>{c.nome}</button>
                ))}
              </div>
            )}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {cards.length ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 p-0.5">
                  {cards.map((p) => {
                    const q = qtdDe(p.id);
                    return (
                      <div key={p.id} className="relative">
                        <button
                          type="button"
                          onClick={() => somar(p)}
                          className={`w-full h-full text-left bg-white rounded-lg border p-2 flex flex-col gap-1.5 cursor-pointer ${q !== undefined ? 'border-blue-500 ring-2 ring-blue-500' : 'border-stone-200 hover:border-blue-300'}`}
                        >
                          <Foto src={p.foto} />
                          <span className="text-xs font-bold text-stone-900 uppercase leading-tight line-clamp-2 min-h-[2.5em]">{p.nome}</span>
                          {!garcom && <span className="text-sm font-black text-blue-700">{moeda(Number(p.preco_venda))}{porKg(p) ? '/kg' : ''}</span>}
                        </button>
                        {q !== undefined && (
                          <>
                            <button type="button" title="Tirar 1" onClick={() => tirar(p)} className={`${BOLA} absolute top-3 left-3 bg-white border border-stone-300 text-stone-700 shadow hover:bg-red-50 hover:text-red-600`}>
                              <Minus size={16} />
                            </button>
                            <span className="absolute top-3 right-3 min-w-7 h-7 px-1.5 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center shadow pointer-events-none">
                              {porKg(p) ? (q ? qtdTexto(Number(q), 'KG') : 'kg') : q}
                            </span>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-12 text-center text-sm text-stone-400">{busca.trim() ? 'Nenhum produto encontrado.' : 'Nenhum produto nesta categoria.'}</p>
              )}
            </div>
          </div>

          {/* Pedido: o que vai ser lançado. No celular fica em cima dos cards */}
          <div className="order-first md:order-none md:w-80 shrink-0 flex flex-col border border-stone-200 rounded-lg bg-stone-50 max-h-44 md:max-h-none min-h-0">
            <p className="px-3 py-2 text-xs font-bold text-stone-500 uppercase border-b border-stone-200">Pedido</p>
            <div ref={lista} className="flex-1 min-h-0 overflow-y-auto divide-y divide-stone-200">
              {pedido.map(({ p, qtd }) => (
                <div key={p.id} className="px-3 py-2 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-stone-800 truncate">{p.nome}</p>
                    {!garcom && <p className="text-[11px] text-stone-500">{moeda(Number(p.preco_venda))}{porKg(p) ? '/kg' : ''} · {moeda((Number(qtd) || 0) * Number(p.preco_venda))}</p>}
                  </div>
                  <button type="button" title="Tirar 1" onClick={() => tirar(p)} className={`${BOLA} border border-stone-300 bg-white text-stone-700 hover:bg-red-50 hover:text-red-600`}>
                    <Minus size={14} />
                  </button>
                  <div data-qtd={p.id} className="w-[74px]">
                    <NumberField
                      value={qtd}
                      scale={porKg(p) ? 3 : 0}
                      onChange={(v) => setPedido((l) => l.map((x) => (x.p.id === p.id ? { ...x, qtd: v } : x)))}
                      className={`${INPUT_CLASS} !py-1 text-center`}
                    />
                  </div>
                  {porKg(p) ? (
                    <span className="w-7 text-[11px] text-stone-500 text-center">kg</span>
                  ) : (
                    <button type="button" title="Somar 1" onClick={() => somar(p)} className={`${BOLA} bg-blue-600 text-white hover:bg-blue-700`}>
                      <Plus size={14} />
                    </button>
                  )}
                </div>
              ))}
              {!pedido.length && <p className="px-3 py-6 text-center text-xs text-stone-400">Toque nos produtos para montar o pedido.</p>}
            </div>
            {pedido.length > 0 && !garcom && (
              <p className="px-3 py-2 border-t border-stone-200 flex justify-between text-sm font-bold text-stone-800">
                <span>Total</span>
                <span>{moeda(total)}</span>
              </p>
            )}
          </div>
        </div>
        </div>
      </Janela>
      {pergunta && (
        <ConfirmDialog
          titulo="Confirmar"
          cabecalho={pergunta.titulo}
          mensagem={pergunta.mensagem}
          confirmar={pergunta.confirmar}
          onConfirmar={() => (pergunta.acao(), setPergunta(null))}
          onCancelar={() => setPergunta(null)}
        />
      )}
    </>
  );
}

/** Transfere um item (ou parte dele) ou a conta inteira (item null) para outra mesa ou comanda (Requisito XIII, III) */
function Transferir({ conta, item, onVoltar, onFeito, onErro }: { conta: Conta; item: ItemConta | null; onVoltar: () => void; onFeito: (destino: string) => Promise<void>; onErro: (m: string) => void }) {
  const [destino, setDestino] = useState('');
  const [tipo, setTipo] = useState<'M' | 'C'>(conta.tipo);
  const [qtd, setQtd] = useState(item ? String(item.quantidade) : '');
  const [ocupado, setOcupado] = useState(false);
  const kg = !!item && (item.quantidade % 1 !== 0 || item.unidade.toUpperCase() === 'KG');

  const transferir = async () => {
    const d = normal(destino);
    if (!d) return onErro('Informe a mesa ou comanda de destino.');
    if (item && !(Number(qtd) > 0)) return onErro('Informe a quantidade.');
    setOcupado(true);
    try {
      await api(`/api/contas/${encodeURIComponent(conta.numero)}/transferir`, {
        destino: d,
        tipo,
        ...(item && { itens: [{ id: item.id, quantidade: Number(qtd) }] }),
      });
      await onFeito(d);
    } catch (e: any) {
      onErro(e.message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Janela
      titulo={<><ArrowRightLeft size={18} className="text-blue-600" /> Transferir {item ? item.nome : `a ${nomeConta(conta.tipo).toLowerCase()} ${conta.numero} inteira`}</>}
      onFechar={onVoltar}
      rodape={
        <>
          <button type="button" className={BOTAO_SECUNDARIO} onClick={onVoltar}>Voltar (Esc)</button>
          <button type="button" className={BOTAO_PRIMARIO} disabled={ocupado} onClick={() => void transferir()}>Transferir</button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-stone-500">De: {nomeConta(conta.tipo)} {conta.numero}{item ? ` · ${qtdTexto(item.quantidade, item.unidade)} ${item.unidade.toLowerCase()}` : ` · ${conta.itens.length} itens`}</p>
        <div className="flex gap-3">
          <div className="flex-1">
            <label className={LABEL_CLASS}>Para (mesa ou comanda)</label>
            <input autoFocus required className={`${INPUT_CLASS} font-mono uppercase`} value={destino} maxLength={13} onFocus={(e) => e.target.select()} onChange={(e) => setDestino(e.target.value)} />
          </div>
          <div className="w-36">
            <label className={LABEL_CLASS}>Se abrir, como</label>
            <select className={INPUT_CLASS} value={tipo} onChange={(e) => setTipo(e.target.value as 'M' | 'C')}>
              <option value="M">Mesa</option>
              <option value="C">Comanda</option>
            </select>
          </div>
        </div>
        {item && (
          <div className="w-40">
            <label className={LABEL_CLASS}>Quantidade</label>
            <NumberField value={qtd} onChange={setQtd} scale={kg ? 3 : 0} required className={INPUT_CLASS} />
          </div>
        )}
      </div>
    </Janela>
  );
}

/** Marca o item contestado pelo consumidor (Requisito XIII, IV e V): continua na conta, com o motivo */
function Contestar({ item, onVoltar, onFeito, onErro }: { item: ItemConta; onVoltar: () => void; onFeito: () => Promise<void>; onErro: (m: string) => void }) {
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const marcar = async () => {
    if (!motivo.trim()) return onErro('Informe o motivo.');
    setOcupado(true);
    try {
      await api(`/api/contas/itens/${item.id}/contestar`, { marcar: true, motivo });
      await onFeito();
    } catch (e: any) {
      onErro(e.message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Janela
      titulo={<><Ban size={18} className="text-rose-600" /> Contestar {item.nome}</>}
      onFechar={onVoltar}
      rodape={
        <>
          <button type="button" className={BOTAO_SECUNDARIO} onClick={onVoltar}>Voltar (Esc)</button>
          <button type="button" className={BOTAO_PRIMARIO} disabled={ocupado} onClick={() => void marcar()}>Marcar como contestado</button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-stone-500">
          O item não sai da conta (a lei não deixa excluir). Ele vai numa NFC-e à parte, que o caixa cancela logo depois de autorizada.
        </p>
        <div>
          <label className={LABEL_CLASS}>Motivo</label>
          <input autoFocus required className={INPUT_CLASS} value={motivo} maxLength={100} onFocus={(e) => e.target.select()} onChange={(e) => setMotivo(e.target.value)} />
        </div>
      </div>
    </Janela>
  );
}
