import React from 'react';
import type { CabecalhoCupom } from '@/lib/paf';

/**
 * Cupom na tela de venda, cópia do DANFE NFC-e que sai na impressora (erp-nfe, server/nfe/danfe.ts, conteudoBobina):
 * Courier em 64 colunas (fonte B do ESC/POS na bobina de 80 mm), com a letra do tamanho que cabe na largura da coluna.
 * Antes de emitir não há chave, QR-Code nem pagamento: vai do emitente aos totais, com o rodapé do caixa.
 * Sem lixeira: item sai pela função Cancelar Item (F6), como no caixa.
 */
const COLUNAS = 64;

export interface LinhaCupom {
  id: string;
  codigo: string;
  descricao: string;
  quantidade: number;
  unidade: string;
  unitario: number;
  total: number;
  /** Desconto/acréscimo no item e observação (mesa, contestação): linhas abaixo do item, só na tela */
  extras: { texto: string; cor?: string }[];
}

const moeda = (v: number, casas = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

/** Colunas da direita com largura fixa, como no DANFE */
const direita = (qtd: string, un: string, unit: string, total: string) =>
  `${qtd.padStart(7)} ${un.slice(0, 4).padEnd(4)}${unit.padStart(9)}${total.padStart(10)}`;

/** Uma linha só: esquerda cortada no que sobra, direita alinhada à direita */
const linha = (esq: string, dir = '') => {
  const resto = COLUNAS - dir.length - (dir ? 1 : 0);
  return esq.slice(0, resto).padEnd(resto + (dir ? 1 : 0)) + dir;
};
const TRACOS = '-'.repeat(COLUNAS);

const Pre: React.FC<{ s: string; className?: string }> = ({ s, className = '' }) => <div className={`whitespace-pre ${className}`}>{s}</div>;
const Centro: React.FC<{ s: string; className?: string }> = ({ s, className = '' }) => <div className={`whitespace-pre-wrap text-center ${className}`}>{s}</div>;

export const CupomTela = React.forwardRef<
  HTMLDivElement,
  {
    cabecalho: CabecalhoCupom | null;
    empresaNome: string;
    itens: LinhaCupom[];
    total: number;
    operador: string;
    empresa?: number;
    caixa?: number;
    /** null = itens fixos (mesa/comanda ou finalizando) */
    onEditar: ((id: string) => void) | null;
  }
>(function CupomTela({ cabecalho, empresaNome, itens, total, operador, empresa, caixa, onEditar }, ref) {
  const tres = (v: unknown) => String(v ?? '').padStart(3, '0');
  return (
    <div ref={ref} className="flex-1 min-h-0 overflow-y-auto bg-[#FFFFC7] border border-stone-200 rounded-lg py-3 text-black font-['Courier_New',Courier,monospace]">
      {/* A letra sai da largura: 64 colunas de 0,6 em (Courier) ocupam a coluna inteira */}
      <div className="px-3 [container-type:inline-size]">
        <div className="leading-[1.35]" style={{ fontSize: `calc(100cqw / ${COLUNAS * 0.6})` }}>
          {cabecalho ? (
            <>
              <Centro s={cabecalho.linhas[0]} className="font-bold" />
              {cabecalho.linhas.slice(1).map((l, i) => <Centro key={i} s={l} />)}
            </>
          ) : (
            <Centro s={empresaNome} className="font-bold" />
          )}
          <Pre s={TRACOS} />
          <Centro s="DOCUMENTO AUXILIAR DA NOTA FISCAL DE CONSUMIDOR ELETRÔNICA" className="font-bold" />
          {cabecalho?.homologacao && <Centro s="EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL" className="font-bold text-[#d92d20]" />}
          <Pre s={TRACOS} />
          <Pre s={linha('CODIGO DESCRICAO', direita('QTDE', 'UN', 'UNIT', 'TOTAL'))} />
          {itens.length === 0 && <Centro s="(cupom vazio: escaneie um produto)" className="text-stone-500 py-2" />}
          {itens.map((it, i) => {
            const unit = it.unitario.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
            return (
              <div
                key={it.id}
                onClick={onEditar ? () => onEditar(it.id) : undefined}
                title={onEditar ? `Item ${tres(i + 1)}: alterar valor` : undefined}
                data-dica-desc="Desconto ou acréscimo no item, pelo unitário ou pelo total"
                className={`-mx-3 px-3 ${i === itens.length - 1 ? 'bg-amber-200/60' : ''} ${onEditar ? 'cursor-pointer hover:bg-white/70' : ''}`}
              >
                <Pre s={linha(`${it.codigo} ${it.descricao}`, direita(moeda(it.quantidade, 3), it.unidade.toUpperCase(), unit, moeda(it.total)))} />
                {it.extras.map((x, k) => (
                  <Pre key={k} s={`  ${x.texto}`} className={`overflow-hidden ${x.cor ?? ''}`} />
                ))}
              </div>
            );
          })}
          <Pre s={TRACOS} />
          <Pre s={linha('QTD. TOTAL DE ITENS', String(itens.length))} />
          <Pre s={linha('VALOR TOTAL R$', moeda(total))} className="font-bold" />
          <Pre s={TRACOS} />
          <Pre s={linha(`Operador: ${operador}`, `Emp.: ${tres(empresa)} PDV: ${tres(caixa)}`)} />
        </div>
      </div>
    </div>
  );
});
