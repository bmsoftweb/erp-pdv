import React, { useEffect, useRef, useState } from 'react';
import { LogOut, Scale } from 'lucide-react';
import { BOTAO_SECUNDARIO } from './Janela';
import { INPUT_CLASS, LABEL_CLASS } from './campos';
import { AvisoErro } from './AvisoErro';
import { MenuFiscal } from './MenuFiscal';
import { AVISO_CONTA, api, moeda, nomeConta, normal, qtdTexto } from './Mesas';
import { atualizarBalanca, balancaDoCaixa, escolherPorta, lerPeso } from '@/lib/balanca';
import { usePafUf, useRestaurante } from '@/lib/paf';
import type { UsuarioPdv } from '@/app/page';

const PRODUTO = 'pdv_pesagem_produto';
const lerProduto = () => {
  try {
    return Number(localStorage.getItem(PRODUTO)) || 0;
  } catch {
    return 0;
  }
};

/**
 * Posto de pesagem do self-service a quilo (PAF-NFC-e, Requisito XIV, I), em /pesagem: passa a comanda, o peso é lido
 * da balança e entra na hora na conta de cliente, que abre se preciso. Não existe campo de peso: ele nunca é digitado
 * (Teste 17, captura automática). A tara é feita na própria balança (peso líquido do instrumento).
 */
export function Pesagem({ usuario, onSair }: { usuario: UsuarioPdv; onSair: () => void }) {
  const restaurante = useRestaurante();
  const pafUf = usePafUf();
  const [produtos, setProdutos] = useState<{ id: number; nome: string; preco_venda: number | string }[]>([]);
  const [produto, setProduto] = useState(lerProduto);
  const [comanda, setComanda] = useState('');
  const [pesando, setPesando] = useState(false);
  const [erro, setErro] = useState('');
  const [menuFiscal, setMenuFiscal] = useState(false);
  const [ultima, setUltima] = useState<{ numero: string; tipo: string; peso: number; preco: number; valor: number; total: number } | null>(null);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    atualizarBalanca();
    api('/api/produtos/sync')
      .then((l: any[]) => setProdutos(l.filter((p) => String(p.unidade).toUpperCase() === 'KG')))
      .catch((e) => setErro(e.message));
  }, []);

  const escolher = (id: number) => {
    setProduto(id);
    try {
      localStorage.setItem(PRODUTO, String(id));
    } catch {
      /* sem armazenamento: vale até recarregar */
    }
    campo.current?.focus();
  };

  const pesar = async () => {
    const numero = normal(comanda);
    if (!numero) return setErro('Passe a comanda ou digite o número.');
    if (!produtos.some((p) => p.id === produto)) return setErro('Escolha o produto da pesagem.');
    const cfg = balancaDoCaixa();
    if (!cfg) return setErro('Este computador não tem balança no cadastro do caixa (BM-Master → Caixas).');
    setPesando(true);
    try {
      const peso = await lerPeso(cfg);
      if (!(peso > 0)) throw new Error('Sem peso na balança: coloque o prato e passe a comanda de novo.');
      const { conta } = await api(`/api/contas/${encodeURIComponent(numero)}/pesagem`, { produtoId: produto, peso });
      const item = conta.itens.filter((i: any) => i.balanca).at(-1);
      setUltima({ numero: conta.numero, tipo: conta.tipo, peso: item.quantidade, preco: item.valorUnitario, valor: item.valorTotal, total: conta.total });
      setComanda('');
    } catch (e: any) {
      setErro(e?.message || String(e));
    } finally {
      setPesando(false);
      campo.current?.focus();
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col">
      <header className="flex items-center justify-between gap-3 px-6 py-3 bg-white border-b border-stone-200">
        <div className="flex items-center gap-2">
          <Scale size={20} className="text-blue-600" />
          <span className="font-bold text-stone-900">Posto de pesagem</span>
          <span className="text-xs text-stone-500">{usuario.empresaNome} · {usuario.userName}</span>
        </div>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={onSair}><LogOut size={16} /> Sair</button>
      </header>

      {!restaurante ? (
        <p className="m-auto text-stone-500">Esta filial não usa comandas (self-service).</p>
      ) : (
        <main className="w-full max-w-xl mx-auto p-6 space-y-5">
          <div>
            <label className={LABEL_CLASS}>Produto pesado</label>
            <select className={INPUT_CLASS} value={produto || ''} onChange={(e) => escolher(Number(e.target.value))} required>
              <option value="" disabled>Escolha…</option>
              {produtos.map((p) => <option key={p.id} value={p.id}>{p.nome} · {moeda(Number(p.preco_venda))}/kg</option>)}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Comanda</label>
            <input
              ref={campo}
              autoFocus
              className={`${INPUT_CLASS} text-2xl font-bold py-4`}
              placeholder="Passe a comanda ou digite o número e Enter"
              value={comanda}
              readOnly={pesando}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setComanda(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), pesar())}
            />
            <p className="text-[11px] text-stone-400 mt-1">O peso é lido da balança na hora; faça a tara do prato na própria balança.</p>
          </div>
          {pesando && <p className="text-sm text-stone-500">Lendo a balança…</p>}
          {ultima && !pesando && (
            <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-2">
              <p className="text-center text-sm font-black tracking-wide text-amber-800 bg-amber-50 border border-amber-200 rounded-lg py-2">{AVISO_CONTA}</p>
              <p className="text-lg font-bold text-stone-900">{nomeConta(ultima.tipo)} {ultima.numero}</p>
              <p className="text-2xl font-bold tabular-nums text-stone-900">
                {qtdTexto(ultima.peso, 'KG')} kg × {moeda(ultima.preco)} = {moeda(ultima.valor)}
              </p>
              <p className="text-sm text-stone-500">Total da {nomeConta(ultima.tipo).toLowerCase()} até agora: {moeda(ultima.total)}</p>
            </div>
          )}
          <button
            type="button"
            className={BOTAO_SECUNDARIO}
            onClick={() => escolherPorta().catch((e) => e?.name !== 'NotFoundError' && setErro(e instanceof Error ? e.message : String(e)))}
          >
            <Scale size={16} /> Escolher a porta da balança
          </button>
        </main>
      )}

      <footer className="mt-auto flex justify-end px-6 py-3">
        {pafUf !== null && <MenuFiscal aberto={menuFiscal} setAberto={setMenuFiscal} />}
      </footer>
      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro('')} />}
    </div>
  );
}
