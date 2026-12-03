import React, { useEffect, useState } from 'react';
import { ChefHat, FileText, RefreshCw, Trash2 } from 'lucide-react';
import { Janela, BOTAO_PRIMARIO, BOTAO_SECUNDARIO } from './Janela';
import { INPUT_CLASS, LABEL_CLASS } from './campos';
import { DateField } from './DateField';
import { NumberField } from './NumberField';
import { AvisoErro } from './AvisoErro';
import { api, moeda, qtdTexto } from './Mesas';
import { dataSql } from '@/lib/dataHora';
import { db, type LocalProduct } from '@/lib/localDB';

interface Linha { codigo: string; nome: string; unidade: string; quantidade: number; valorUnitario: number; valorTotal: number; documentos: number }
/** Insumo na tela: quantidade e custo no formato canônico do NumberField ("0.5000", "4.50") */
interface Insumo { produtoId: number; codigo: string; nome: string; unidade: string; quantidade: string; valorUnitario: string }

const TH = 'px-2 py-1.5 font-semibold text-stone-500 text-xs';
const TD = 'px-2 py-1.5 border-t border-stone-100';
const rotulo = (p: LocalProduct) => `${p.codigo_barras || p.id} · ${p.nome}`;
const totalInsumo = (i: Insumo) => Math.round(Number(i.quantidade || 0) * Number(i.valorUnitario || 0) * 100) / 100;

/**
 * Produção do dia (PAF-NFC-e, Requisito XIV, VI e VII; Teste 18): produtos de preparação própria vendidos na data, com o
 * valor unitário dos DF-e, e os insumos usados (sugeridos pela ficha técnica, corrigíveis). "Gerar notas" cria no
 * erp-vendas as duas vendas para a própria empresa: insumos (CFOP 5.926) e produtos resultantes (CFOP 1.926), emitidas lá
 */
export function ProducaoDia({ onFechar, confirmar }: { onFechar: () => void; confirmar: (mensagem: string, titulo?: string) => Promise<boolean> }) {
  const [data, setData] = useState(dataSql);
  const [itens, setItens] = useState<Linha[] | null>(null);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [produtos, setProdutos] = useState<LocalProduct[]>([]);
  const [busca, setBusca] = useState('');
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => {
    db.products.toArray().then(setProdutos).catch(() => setProdutos([]));
  }, []);

  useEffect(() => {
    if (!data) return;
    setItens(null);
    api(`/api/producao-do-dia?data=${data}`)
      .then((d) => {
        setItens(d.itens);
        setInsumos(d.insumos.map((i: any) => ({ ...i, quantidade: i.quantidade.toFixed(4), valorUnitario: i.valorUnitario.toFixed(2) })));
      })
      .catch((e) => setErro(e.message));
  }, [data]);

  const mudar = (k: number, campo: 'quantidade' | 'valorUnitario', v: string) => setInsumos((l) => l.map((i, n) => (n === k ? { ...i, [campo]: v } : i)));

  const incluir = (texto: string) => {
    setBusca(texto);
    const p = produtos.find((x) => rotulo(x) === texto);
    if (!p) return;
    setBusca('');
    if (insumos.some((i) => i.produtoId === p.id)) return setErro(`${p.nome} já está na lista de insumos.`);
    setInsumos((l) => [...l, { produtoId: p.id, codigo: p.codigo_barras || String(p.id), nome: p.nome, unidade: p.unidade || 'UN', quantidade: '', valorUnitario: '' }]);
  };

  const remover = async (k: number) => {
    if (await confirmar(`Remover ${insumos[k].nome} dos insumos?`, 'Remoção de Insumo')) setInsumos((l) => l.filter((_, n) => n !== k));
  };

  const gerar = async () => {
    setGerando(true);
    try {
      const r = await api('/api/producao-do-dia/notas', {
        data,
        insumos: insumos.map((i) => ({ produtoId: i.produtoId, quantidade: Number(i.quantidade || 0), valorUnitario: Number(i.valorUnitario || 0) })),
      });
      setOk(`Criadas no erp-vendas: venda ${r.insumos.numero} (insumos, CFOP 5.926, ${moeda(r.insumos.total)}) e venda ${r.produtos.numero} (produtos, CFOP 1.926, ${moeda(r.produtos.total)}). Emita as duas no Faturar de lá.`);
    } catch (e: any) {
      setErro(e?.message || String(e));
    } finally {
      setGerando(false);
    }
  };

  const total = itens?.reduce((s, i) => s + i.valorTotal, 0) ?? 0;
  const totalInsumos = insumos.reduce((s, i) => s + totalInsumo(i), 0);
  return (
    <Janela
      titulo={<><ChefHat size={18} className="text-blue-600" /> Produção do dia</>}
      largura="max-w-4xl"
      onFechar={onFechar}
      rodape={<>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={onFechar}>Fechar</button>
        <button type="button" className={BOTAO_PRIMARIO} disabled={gerando || !itens?.length || !insumos.length} onClick={gerar}>
          <FileText size={16} /> {gerando ? 'Gerando…' : 'Gerar notas no erp-vendas'}
        </button>
      </>}
    >
      <div className="space-y-4">
        <div className="w-48">
          <label className={LABEL_CLASS}>Data</label>
          <DateField value={data} onChange={setData} />
        </div>
        {!itens ? (
          <p className="text-sm text-stone-500 flex items-center gap-2"><RefreshCw size={14} className="animate-spin" /> Carregando…</p>
        ) : !itens.length ? (
          <p className="text-sm text-stone-500">Nenhum produto de produção própria (IPPT "P" no cadastro) vendido nesta data.</p>
        ) : (
          <>
            <h3 className="text-xs font-bold text-stone-700">Produtos resultantes (NF-e de entrada, CFOP 1.926)</h3>
            <table className="w-full text-sm">
              <thead><tr>
                <th className={`${TH} text-left`}>Código</th><th className={`${TH} text-left`}>Produto</th>
                <th className={`${TH} text-right`}>Quantidade</th><th className={`${TH} text-right`}>Unitário no DF-e</th>
                <th className={`${TH} text-right`}>Total</th><th className={`${TH} text-right`}>DF-e</th>
              </tr></thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={`${i.codigo}-${i.valorUnitario}`}>
                    <td className={`${TD} tabular-nums`}>{i.codigo}</td>
                    <td className={TD}>{i.nome}</td>
                    <td className={`${TD} text-right tabular-nums`}>{qtdTexto(i.quantidade, i.unidade)} {i.unidade.toLowerCase()}</td>
                    <td className={`${TD} text-right tabular-nums`}>{moeda(i.valorUnitario)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{moeda(i.valorTotal)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{i.documentos}</td>
                  </tr>
                ))}
                <tr>
                  <td className={`${TD} font-semibold`} colSpan={4}>Total</td>
                  <td className={`${TD} text-right font-semibold tabular-nums`}>{moeda(total)}</td>
                  <td className={TD} />
                </tr>
              </tbody>
            </table>

            <h3 className="text-xs font-bold text-stone-700">Insumos usados (NF-e de saída, CFOP 5.926, pelo custo)</h3>
            {!insumos.length && <p className="text-sm text-stone-500">Sem ficha técnica nos preparados: inclua os insumos abaixo.</p>}
            {!!insumos.length && (
              <table className="w-full text-sm">
                <thead><tr>
                  <th className={`${TH} text-left`}>Código</th><th className={`${TH} text-left`}>Insumo</th>
                  <th className={`${TH} text-right w-36`}>Quantidade</th><th className={`${TH} text-right w-32`}>Custo unitário</th>
                  <th className={`${TH} text-right`}>Total</th><th className={`${TH} w-10`} />
                </tr></thead>
                <tbody>
                  {insumos.map((i, k) => (
                    <tr key={i.produtoId}>
                      <td className={`${TD} tabular-nums`}>{i.codigo}</td>
                      <td className={TD}>{i.nome} <span className="text-stone-400 text-xs">{i.unidade.toLowerCase()}</span></td>
                      <td className={TD}><NumberField value={i.quantidade} scale={4} required onChange={(v) => mudar(k, 'quantidade', v)} /></td>
                      <td className={TD}><NumberField value={i.valorUnitario} scale={2} required onChange={(v) => mudar(k, 'valorUnitario', v)} /></td>
                      <td className={`${TD} text-right tabular-nums`}>{moeda(totalInsumo(i))}</td>
                      <td className={`${TD} text-center`}>
                        <button type="button" title="Remover insumo" className="text-stone-400 hover:text-red-600 cursor-pointer" onClick={() => remover(k)}><Trash2 size={15} /></button>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className={`${TD} font-semibold`} colSpan={4}>Total</td>
                    <td className={`${TD} text-right font-semibold tabular-nums`}>{moeda(totalInsumos)}</td>
                    <td className={TD} />
                  </tr>
                </tbody>
              </table>
            )}
            <div>
              <label className={LABEL_CLASS}>Incluir insumo</label>
              <input className={INPUT_CLASS} list="producao-insumos" placeholder="Código ou nome do produto" value={busca}
                onFocus={(e) => e.target.select()} onChange={(e) => incluir(e.target.value)} />
              <datalist id="producao-insumos">{produtos.map((p) => <option key={p.id} value={rotulo(p)} />)}</datalist>
            </div>
          </>
        )}
        <p className="text-[11px] text-stone-400">
          Só NFC-e autorizadas (ou em contingência) e não canceladas. As notas vão para a própria empresa, como vendas abertas no
          erp-vendas; a tributação vem do grupo tributário de cada produto. Confira com o contador antes de emitir.
        </p>
      </div>
      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro('')} />}
      {ok && <AvisoErro tom="sucesso" mensagem={ok} onFechar={() => setOk('')} />}
    </Janela>
  );
}
