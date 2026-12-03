import React, { useEffect, useState } from 'react';
import { LogOut, Utensils } from 'lucide-react';
import { BOTAO_SECUNDARIO } from './Janela';
import { AvisoErro } from './AvisoErro';
import { Mesas, api } from './Mesas';
import { Palco } from './Palco';
import { substituirProdutos } from '@/lib/localDB';
import { useRestaurante } from '@/lib/paf';
import type { UsuarioPdv } from '@/app/page';

/**
 * Celular do garçom (/garcom; PAF-NFC-e SC, Requisito XIII; XVI, § 1º: é extensão do PAF, não MRE): a mesma tela de
 * mesas do caixa, sem o fechamento, que é só no caixa (tela de emissão). Cada item fica com o usuário que lançou.
 * Tudo em tela cheia: abaixo do cabeçalho é um palco, e as janelas (mesas, lançar, transferir, confirmação) ocupam ele todo.
 */
export function Garcom({ usuario, onSair }: { usuario: UsuarioPdv; onSair: () => void }) {
  const restaurante = useRestaurante();
  const [pronto, setPronto] = useState(false);
  const [erro, setErro] = useState('');

  // A busca de produtos da tela de mesas é a base local: baixa ao abrir
  useEffect(() => {
    api('/api/produtos/sync')
      .then(substituirProdutos)
      .then(() => setPronto(true))
      .catch((e) => setErro(e.message));
  }, []);

  return (
    <div className="h-dvh bg-stone-50 flex flex-col">
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 bg-white border-b border-stone-200">
        <div className="flex items-center gap-2 min-w-0">
          <Utensils size={20} className="text-blue-600 shrink-0" />
          <span className="font-bold text-stone-900">Garçom</span>
          <span className="text-xs text-stone-500 truncate">{usuario.empresaNome} · {usuario.userName}</span>
        </div>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={onSair}><LogOut size={16} /> Sair</button>
      </header>
      <Palco className="flex-1 min-h-0 flex">
        {!restaurante ? (
          <p className="m-auto text-stone-500">Esta filial não usa mesas nem comandas.</p>
        ) : (
          pronto && <Mesas onFechar={onSair} garcom />
        )}
      </Palco>
      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro('')} />}
    </div>
  );
}
