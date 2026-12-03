/** Relatório do fechamento do caixa: 40 colunas e as contas da gaveta. Rode com: npx tsx lib/fechamento.check.ts */
import assert from 'node:assert/strict';
import { textoFechamento, type Fechamento } from '../components/ResumoCaixa';

const f: Fechamento = {
  abertura: { troco: 100, em: '2026-12-03 08:00:00' },
  formas: [{ tPag: '01', vendas: 3, valor: 45.5 }, { tPag: '03', vendas: 2, valor: 1234.56 }, { tPag: '10', vendas: 1, valor: 20 }],
  total: { vendas: 6, valor: 1300.06 },
  movimentos: [{ tipo: 'U', valor: 50, motivo: 'Reforço de troco', criado_em: '2026-12-03 09:15:00' },
    { tipo: 'S', valor: 30, motivo: 'Recolhido para o cofre da gerência no fim da manhã', criado_em: '2026-12-03 12:00:00' }],
  suprimentos: 50,
  sangrias: 30,
  esperado: 165.5, // 100 + 45,50 + 50 − 30
  contado: 160,
  diferenca: -5.5,
  observacao: 'Uma nota de cinco reais rasgada ficou separada no cofre para troca no banco',
  fechadoEm: '2026-12-03 18:02:00',
  caixa: 2,
  operador: 'MARIA DA SILVA',
};
const t = textoFechamento(f);
console.log(t);
const linhas = t.split('\n');
assert.ok(linhas.every((l) => l.length <= 40), 'linha com mais de 40 colunas');
assert.ok(linhas.some((l) => l.startsWith('Esperado') && l.endsWith('R$ 165,50')));
assert.ok(linhas.some((l) => l.startsWith('Contado') && l.endsWith('R$ 160,00')));
assert.ok(linhas.some((l) => l.startsWith('Diferença') && l.endsWith('FALTA R$ 5,50')));
assert.ok(linhas.some((l) => l.startsWith('TOTAL (6 vendas)') && l.endsWith('R$ 1.300,06')));
assert.ok(linhas.some((l) => l.startsWith('Vendas em dinheiro') && l.endsWith('45,50')));
assert.ok(textoFechamento({ ...f, diferenca: 0 }).includes('CONFERE'));
console.log('fechamento: ok');
