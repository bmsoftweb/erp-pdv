import React, { useEffect, useState } from 'react';
import { Check, ChefHat, LogOut } from 'lucide-react';
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO } from './Janela';
import { AvisoErro } from './AvisoErro';
import { MenuFiscal } from './MenuFiscal';
import { api, nomeConta, qtdTexto } from './Mesas';
import { usePafUf, useRestaurante } from '@/lib/paf';
import type { UsuarioPdv } from '@/app/page';

interface Pedido { ids: number[]; tipo: string; numero: string; mesa: string; garcom: string; itens: { nome: string; quantidade: number; unidade: string }[] }

/**
 * Tela da cozinha (/cozinha; PAF-NFC-e SC, Requisito XV, Teste 19), no monitor da produção: os pedidos de preparo
 * lançados nas mesas e comandas, do mais antigo para o mais novo. Cada pedido mostra SÓ a mesa (na comanda, o número
 * dela e a mesa da entrega), o garçom e os
 * produtos (é proibido mandar valor). "Pronto" tira da tela. Atualiza sozinha a cada 5 s.
 */
export function Cozinha({ usuario, onSair }: { usuario: UsuarioPdv; onSair: () => void }) {
  const restaurante = useRestaurante();
  const pafUf = usePafUf();
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState('');
  const [menuFiscal, setMenuFiscal] = useState(false);

  const carregar = () => api('/api/cozinha').then((d) => setPedidos(d.pedidos)).catch((e) => setErro(e.message));
  useEffect(() => {
    if (!restaurante) return;
    void carregar();
    // ponytail: consulta a cada 5 s; empurrar pelo servidor (SSE) se a cozinha precisar de resposta mais rápida
    const t = setInterval(() => void carregar(), 5000);
    return () => clearInterval(t);
  }, [restaurante]);

  const pronto = async (p: Pedido) => {
    setPedidos((l) => l?.filter((x) => x !== p) ?? null);
    try {
      await api('/api/cozinha/pronto', { ids: p.ids });
    } catch (e: any) {
      setErro(e.message);
      void carregar();
    }
  };

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col">
      <header className="flex items-center justify-between gap-3 px-6 py-3 bg-white border-b border-stone-200">
        <div className="flex items-center gap-2 min-w-0">
          <ChefHat size={22} className="text-blue-600 shrink-0" />
          <span className="font-bold text-stone-900">Cozinha</span>
          {pedidos && <span className="text-sm text-stone-500">{pedidos.length} {pedidos.length === 1 ? 'pedido' : 'pedidos'}</span>}
          <span className="text-xs text-stone-400 truncate">{usuario.empresaNome}</span>
        </div>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={onSair}><LogOut size={16} /> Sair</button>
      </header>

      {!restaurante ? (
        <p className="m-auto text-stone-500">Esta filial não usa mesas nem comandas.</p>
      ) : pedidos && !pedidos.length ? (
        <p className="m-auto text-stone-400">Nenhum pedido para preparar.</p>
      ) : (
        <main className="p-4 grid gap-4 grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] items-start">
          {pedidos?.map((p) => (
            <section key={p.ids[0]} className="bg-white rounded-xl border border-stone-200 shadow-xs flex flex-col">
              <div className="px-4 py-3 border-b border-stone-200">
                {/* A mesa é o destino da entrega: em destaque; a comanda vem menor embaixo */}
                {p.tipo === 'C' ? (
                  <>
                    <p className={p.mesa ? 'text-3xl font-black text-stone-900' : 'text-lg font-bold text-stone-400'}>{p.mesa ? `Mesa ${p.mesa}` : 'Mesa não informada'}</p>
                    <p className="text-lg font-bold text-blue-700">Comanda {p.numero}</p>
                  </>
                ) : (
                  <p className="text-3xl font-black text-stone-900">{nomeConta(p.tipo)} {p.numero}</p>
                )}
                <p className="text-sm text-stone-500">Garçom: {p.garcom}</p>
              </div>
              <ul className="px-4 py-3 space-y-1.5 flex-1">
                {p.itens.map((i, k) => (
                  <li key={k} className="flex gap-2 text-base text-stone-800">
                    <span className="font-bold tabular-nums shrink-0">{qtdTexto(i.quantidade, i.unidade)}{i.unidade.toUpperCase() === 'UN' ? '×' : ` ${i.unidade.toLowerCase()}`}</span>
                    <span>{i.nome}</span>
                  </li>
                ))}
              </ul>
              <div className="px-4 pb-4">
                <button type="button" className={`${BOTAO_PRIMARIO} w-full`} onClick={() => void pronto(p)}><Check size={16} /> Pronto</button>
              </div>
            </section>
          ))}
        </main>
      )}

      <footer className="mt-auto flex justify-end px-6 py-3">
        {pafUf !== null && <MenuFiscal aberto={menuFiscal} setAberto={setMenuFiscal} />}
      </footer>
      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro('')} />}
    </div>
  );
}
