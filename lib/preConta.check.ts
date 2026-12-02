/** Pré-conta (XIII, § 3º): aviso, 40 colunas, sem o contestado e sem dado fiscal. Rode com: npx tsx lib/preConta.check.ts */
import assert from 'node:assert/strict';
import { textoPreConta, type Conta } from '../components/Mesas';

const item = (id: number, nome: string, q: number, vu: number, vt: number, contestado = false) => ({
  id, produtoId: id, nome, unidade: 'UN', iat: 'A', quantidade: q, valorUnitario: vu, valorTotal: vt, balanca: false, lancadoEm: '', usuario: '',
  transferencia: '', contestado: contestado ? { em: '', motivo: 'x' } : null,
});
const conta: Conta = { id: 1, tipo: 'M', numero: '9', abertaEm: '2026-12-02 15:54:00', total: 0,
  itens: [item(1, 'BOLO DE CHOCOLATE UN', 2, 24.9, 49.8), item(2, 'AGUA MINERAL SEM GAS 500ML', 1, 2, 2), item(3, 'CERVEJA', 1, 9, 9, true)] };
const t = textoPreConta(conta, '2026-12-02 16:10');
const linhas = t.split('\n');
console.log(t);
assert.ok(linhas.every((l) => l.length <= 40));
assert.ok(t.includes('AGUARDE A EMISSÃO DO'));
assert.ok(!t.includes('CERVEJA'));
assert.ok(linhas.some((l) => l.startsWith('TOTAL') && l.endsWith('R$ 51,80'))); // 49,80 + 2,00
assert.ok(!/chave|nfc-e|s[ée]rie|protocolo/i.test(t));
console.log('preConta: ok');
