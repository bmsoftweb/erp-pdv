/**
 * Estoque pelos DF-e contra o banco de verdade, na empresa 0 (testes), numa transação desfeita no fim: as transações
 * de baixarEstoque/estornarCancelados correm dentro dela. Rode com: npx tsx --env-file=.env server/estoque.check.ts
 */
import assert from 'node:assert/strict';
import { pool } from './db.js';
import { baixarEstoque, estornarCancelados } from './estoque.js';

const c: any = await pool.getConnection();
const fim = c.rollback.bind(c);
const solta = c.release.bind(c);
await c.beginTransaction();
Object.assign(c, { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {} });
(pool as any).getConnection = async () => c;
try {
  const [[loc]] = await c.query("SELECT id FROM cad_produtos_localizacoes WHERE empresa_id = 0 AND ativo = 1 AND tipo <> 'virtual' LIMIT 1");
  assert.ok(loc, 'precisa de uma localização física na empresa 0');
  const [[p]] = await c.query('SELECT id FROM cad_produtos WHERE grupo_id = (SELECT grupo_id FROM sys_empresas WHERE id = 0) AND ativo = 1 LIMIT 1');
  const saldo = async () => {
    const [[s]] = await c.query(
      `SELECT COALESCE(SUM(s.quantidade), 0) AS q FROM est_estoque_saldo s JOIN cad_produtos_lotes l ON l.id = s.lote_id
         JOIN cad_produtos_localizacoes lc ON lc.id = s.localizacao_id WHERE l.produto_id = ? AND lc.empresa_id = 0 AND lc.tipo <> 'virtual'`, [p.id]);
    return Number(s.q);
  };
  const nota = async (numero: number) => {
    const [r] = await c.query("INSERT INTO nfe_documentos (empresa_id, numero, serie, modelo, referencia, situacao, ambiente) VALUES (0, ?, 999, 55, ?, 'autorizada', 2)", [numero, `ZZEST${numero}`]);
    return Number(r.insertId);
  };
  await estornarCancelados(0); // pendências de antes não entram na conta
  const s0 = await saldo();

  // NF-e de entrada (1.926): entra uma vez só; cancelada, sai de novo uma vez só; emitida de novo, entra outra vez
  const ent = await nota(1);
  await baixarEstoque(0, ent, [{ produto_id: p.id, quantidade: 2 }], 'teste', 'entrada', 'entrada');
  await baixarEstoque(0, ent, [{ produto_id: p.id, quantidade: 2 }], 'teste', 'entrada', 'entrada');
  assert.equal(await saldo(), s0 + 2);
  await c.query("UPDATE nfe_documentos SET situacao = 'cancelada' WHERE id = ?", [ent]);
  await estornarCancelados(0);
  await estornarCancelados(0);
  assert.equal(await saldo(), s0);
  await c.query("UPDATE nfe_documentos SET situacao = 'autorizada' WHERE id = ?", [ent]);
  await baixarEstoque(0, ent, [{ produto_id: p.id, quantidade: 2 }], 'teste', 'entrada', 'entrada');
  assert.equal(await saldo(), s0 + 2);

  // Saída (venda): continua como antes, e o estorno devolve
  const sai = await nota(2);
  await baixarEstoque(0, sai, [{ produto_id: p.id, quantidade: 0.5 }], 'teste', 'saída');
  assert.equal(await saldo(), s0 + 1.5);
  await c.query("UPDATE nfe_documentos SET situacao = 'rejeitada' WHERE id = ?", [sai]);
  await estornarCancelados(0);
  assert.equal(await saldo(), s0 + 2);
  console.log('estoque.check: ok');
} finally {
  await fim();
  solta();
  await pool.end();
}
