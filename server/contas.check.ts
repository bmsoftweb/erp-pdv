/**
 * Regras das mesas e comandas (Requisito XIII) contra o banco de verdade, na empresa 9991 do banco de demonstração (bmerp_999999), dentro de uma
 * transação desfeita no fim: nada fica gravado. Rode com: npx tsx --env-file=.env server/contas.check.ts
 */
import assert from 'node:assert/strict';
import { pool } from './db.js';
import { comBanco } from './banco.js';
import { contaComItens, contasAbertas, contestar, fecharSeVazia, gerarNotasProducao, insumosSugeridos, itensDaVenda, lancar, marcarPronto, mesasDoSalao, pedidosCozinha, mesaObsFisco, numeroConta, producaoDoDia, soltarItens, transferir, type Quem } from './contas.js';

assert.equal(numeroConta(' 0012 '), '12');
assert.equal(numeroConta('0'), '0');
assert.equal(numeroConta('a-7'), 'A7');
assert.throws(() => numeroConta(''), /inválido/);
assert.throws(() => numeroConta('12345678901234'), /inválido/);
assert.equal(mesaObsFisco('12'), '0000000012');
assert.equal(mesaObsFisco('A7'), 'A7');

/** Banco e empresa da demonstração: a produção não entra no teste */
const BANCO = 'bmerp_999999';
const EMP = 9991;
const c: any = await comBanco(BANCO, () => pool.getConnection());
try {
  await c.beginTransaction();
  const [[e]] = await c.query('SELECT grupo_id FROM sys_empresas WHERE id = ?', [EMP]);
  const [[p]] = await c.query('SELECT id, preco_venda FROM cad_produtos WHERE grupo_id = ? AND ativo = 1 AND preco_venda > 0 LIMIT 1', [e.grupo_id]);
  assert.ok(p, 'precisa de um produto ativo com preço no grupo da empresa de demonstração');
  const q: Quem = { empresa: EMP, grupo: Number(e.grupo_id), usuario: null, caixa: null };
  // Sem cadastro de mesas na transação: qualquer número abre (as mesas de teste ZZ… não estão no cadastro)
  await c.query('DELETE FROM pdv_mesas WHERE empresa_id = ?', [EMP]);
  // Números que não colidem com mesas de teste abertas de verdade
  const [m1, m2] = ['ZZTESTE1', 'ZZTESTE2'];

  // Abre no 1º item, com o preço do cadastro; o 2º lançamento usa a mesma conta
  const a = await lancar(c, q, m1, 'M', [{ produtoId: p.id, quantidade: 3 }]);
  const a2 = await lancar(c, q, m1, 'M', [{ produtoId: p.id, quantidade: 1, valorUnitario: 2.5 }]);
  assert.equal(a2.id, a.id);
  let t = (await contaComItens(c, EMP, m1))!;
  assert.equal(t.itens.length, 2);
  assert.equal(t.itens[0].valorUnitario, Number(p.preco_venda));
  assert.equal(t.aviso, 'AGUARDE A EMISSÃO DO DOCUMENTO FISCAL');
  await assert.rejects(lancar(c, q, m1, 'M', [{ produtoId: p.id, quantidade: 0 }]), /Quantidade/);

  // Parte da quantidade: a origem fica com 2, o destino abre com 1 e o "Transf. da Mesa"
  const [i1, i2] = t.itens;
  await transferir(c, q, m1, m2, undefined, [{ id: i1.id, quantidade: 1 }]);
  t = (await contaComItens(c, EMP, m1))!;
  assert.equal(t.itens.find((i: any) => i.id === i1.id)!.quantidade, 2);
  let d = (await contaComItens(c, EMP, m2))!;
  assert.equal(d.itens.length, 1);
  assert.equal(d.itens[0].quantidade, 1);
  assert.equal(d.itens[0].transferencia, `Transf. da Mesa ${m1}`);
  await assert.rejects(transferir(c, q, m1, m2, undefined, [{ id: i1.id, quantidade: 5 }]), /maior/);
  await assert.rejects(transferir(c, q, m1, m1, undefined), /mesma/);

  // Contestado: exige motivo, continua na conta e vai junto na transferência
  await assert.rejects(contestar(c, q, i2.id, true, ''), /motivo/);
  await contestar(c, q, i2.id, true, 'Cliente não pediu');
  // Conta inteira: a origem deixa de estar aberta (XIII, § 1º) e o número fica livre
  await transferir(c, q, m1, m2, undefined);
  assert.equal(await contaComItens(c, EMP, m1), null);
  d = (await contaComItens(c, EMP, m2))!;
  assert.equal(d.itens.length, 3);
  assert.equal(d.itens.find((i: any) => i.id === i2.id)!.contestado!.motivo, 'Cliente não pediu');
  const [[orig]] = await c.query('SELECT situacao FROM pdv_contas WHERE id = ?', [a.id]);
  assert.equal(orig.situacao, 'T');
  const [[log]] = await c.query('SELECT COUNT(*) AS n FROM pdv_contas_transferencias WHERE conta_origem_id = ?', [a.id]);
  assert.equal(Number(log.n), 3); // 1 parcial + 2 da conta inteira: base do S6

  // O número volta a abrir como conta nova
  const b = await lancar(c, q, m1, 'C', [{ produtoId: p.id, quantidade: 0.355, valorUnitario: 69.9 }]);
  assert.notEqual(b.id, a.id);
  const lista = await contasAbertas(c, EMP);
  assert.equal(lista.find((x: any) => x.numero === m1)!.total, 24.81); // 0,355 kg × 69,90 = 24,8145 → 24,81
  // Posto de pesagem (XIV, I): o item da balança fica marcado (origem B), o lançado não
  await lancar(c, q, m1, 'C', [{ produtoId: p.id, quantidade: 0.455 }], 'B');
  assert.deepEqual((await contaComItens(c, EMP, m1))!.itens.map((i: any) => i.balanca), [false, true]);

  // Fechamento (XIII, VI): a venda prende os não contestados, com o preço da conta; o contestado fica para a NFC-e à parte
  const v1 = await itensDaVenda(c, EMP, { id: d.id }, '1111111111', true);
  assert.equal(v1.mesa, m2);
  assert.equal(v1.itens.length, 2);
  assert.ok(v1.itens.every((i: any) => i.produtoId === Number(p.id)));
  assert.equal((await contaComItens(c, EMP, m2))!.itens.length, 1); // presos à venda: só o contestado aparece
  await assert.rejects(itensDaVenda(c, EMP, { id: d.id }, '2222222222', true), /não tem itens para fechar/); // outro caixa
  assert.equal((await itensDaVenda(c, EMP, { id: d.id }, '1111111111', true)).itens.length, 2); // reenvio da mesma venda
  // Nota que não saiu: os itens voltam; prende de novo
  await soltarItens(d.id, '1111111111', c);
  assert.equal((await contaComItens(c, EMP, m2))!.itens.length, 3);
  await itensDaVenda(c, EMP, { id: d.id }, '1111111111', true);
  // Nota registrada: com o contestado ainda sem DF-e a mesa continua aberta
  await fecharSeVazia(c, d.id);
  assert.ok(await contaComItens(c, EMP, m2));
  const v2 = await itensDaVenda(c, EMP, { id: d.id, contestados: true }, '3333333333', true);
  assert.equal(v2.itens.length, 1);
  await fecharSeVazia(c, d.id);
  assert.equal(await contaComItens(c, EMP, m2), null);
  const [[fechada]] = await c.query('SELECT situacao, fechada_em FROM pdv_contas WHERE id = ?', [d.id]);
  assert.equal(fechada.situacao, 'F');
  assert.ok(fechada.fechada_em);
  // Reenvio depois de fechada ainda acha os itens da venda; venda nova, não
  assert.equal((await itensDaVenda(c, EMP, { id: d.id, contestados: true }, '3333333333', false)).itens.length, 1);
  await assert.rejects(itensDaVenda(c, EMP, { id: d.id }, '4444444444', false), /não está mais aberta/);

  // Produção do dia (Teste 18): só IPPT P, NFC-e autorizada do ambiente e não cancelada, uma linha por unitário do DF-e
  const [[outro]] = await c.query('SELECT id FROM cad_produtos WHERE grupo_id = ? AND id <> ? LIMIT 1', [e.grupo_id, p.id]);
  await c.query("UPDATE cad_produtos SET ippt = 'P' WHERE id = ?", [p.id]);
  await c.query("UPDATE cad_produtos SET ippt = 'T' WHERE id = ?", [outro.id]);
  const DIA = '2001-01-02';
  const EMIT = EMP; // emitente existente (chave estrangeira); a data de 2001 isola das notas de verdade
  const venda = async (id: string, cancelado: string, situacao: string, ambiente: number, itens: [number, number, number, number][]) => {
    await c.query("INSERT INTO mov_nfce (id_app, empresa_id, serie, numero, data, valor, cancelado) VALUES (?, ?, '1', 1, ?, 0, ?)", [id, EMP, DIA, cancelado]);
    await c.query('INSERT INTO nfe_documentos (empresa_id, numero, serie, modelo, referencia, situacao, ambiente) VALUES (?, ?, 999, 65, ?, ?, ?)', [EMIT, Number(id.slice(-1)), `PDV-${id}`, situacao, ambiente]); // série 999: não colide
    for (const [k, [prod, qtd, unit, total]] of itens.entries())
      await c.query('INSERT INTO mov_nfce_produtos (id_app, mov_nfce_id_app, produto_id, qtdade, valor_unit, valor_total) VALUES (?, ?, ?, ?, ?, ?)', [`${id}${k}`, id, prod, qtd, unit, total]);
  };
  await venda('ZZPROD1', 'N', 'autorizada', 2, [[p.id, 0.5, 39.9, 19.95], [p.id, 0.3, 39.9, 11.97], [p.id, 1, 35, 35], [outro.id, 1, 5, 5]]);
  await venda('ZZPROD2', 'N', 'contingencia', 2, [[p.id, 0.2, 39.9, 7.98]]);
  await venda('ZZPROD3', 'S', 'autorizada', 2, [[p.id, 9, 39.9, 359.1]]); // cancelada no caixa
  await venda('ZZPROD4', 'N', 'cancelada', 2, [[p.id, 9, 39.9, 359.1]]); // cancelada no erp-nfe
  await venda('ZZPROD5', 'N', 'autorizada', 1, [[p.id, 9, 39.9, 359.1]]); // outro ambiente
  assert.deepEqual(
    (await producaoDoDia(c, EMP, EMIT, 2, DIA)).map((l: any) => [l.valorUnitario, l.quantidade, l.valorTotal, l.documentos]),
    [[35, 1, 35, 1], [39.9, 1, 39.9, 2]], // 0,5 + 0,3 + 0,2 kg a 39,90 = 39,90 em 2 NFC-e
  );

  // Insumos pela ficha técnica: 2 kg vendidos × 0,25 do componente = 0,5, com o custo do cadastro (sem movimento de estoque)
  const [[ins]] = await c.query(`SELECT p.id, p.preco_custo, p.unidade_id FROM cad_produtos p WHERE p.grupo_id = ? AND p.id NOT IN (?, ?)
        AND NOT EXISTS (SELECT 1 FROM est_estoque_movimentacoes m WHERE m.produto_id = p.id AND m.empresa_id = ?) LIMIT 1`,
    [e.grupo_id, p.id, outro.id, EMP]);
  await c.query('DELETE FROM cad_produtos_composicao WHERE produto_pai_id = ?', [p.id]);
  await c.query('INSERT INTO cad_produtos_composicao (produto_pai_id, componente_prod_id, quantidade, unidade_id) VALUES (?, ?, 0.25, ?)', [p.id, ins.id, ins.unidade_id]);
  await c.query('DELETE FROM est_estoque_movimentacoes WHERE empresa_id = ? AND produto_id = ?', [EMP, ins.id]);
  await c.query('UPDATE cad_produtos SET preco_custo = 4.5 WHERE id = ?', [ins.id]);
  const prod = await producaoDoDia(c, EMP, EMIT, 2, DIA);
  assert.deepEqual((await insumosSugeridos(c, EMP, prod)).map((i: any) => [i.produtoId, i.quantidade, i.valorUnitario]), [[ins.id, 0.5, 4.5]]);

  // Notas da produção: sem as naturezas 5.926/1.926 avisa; com elas, duas vendas abertas para a própria empresa
  const [[emp]] = await c.query('SELECT cnpj FROM sys_empresas WHERE id = ?', [EMP]);
  const cnpj = String(emp.cnpj).replace(/\D/g, '');
  // A própria empresa como pessoa (destinatário das notas da produção, com IE): a demonstração não tem
  const [[eu]] = await c.query('SELECT ie FROM cad_pessoas WHERE grupo_id = ? AND cpf_cnpj = ? LIMIT 1', [e.grupo_id, cnpj]);
  if (!eu) await c.query("INSERT INTO cad_pessoas (grupo_id, nome, cpf_cnpj, ie) VALUES (?, 'ZZTESTE própria empresa', ?, '123456789')", [e.grupo_id, cnpj]);
  else if (!String(eu.ie ?? '').replace(/\D/g, '')) await c.query("UPDATE cad_pessoas SET ie = '123456789' WHERE grupo_id = ? AND cpf_cnpj = ?", [e.grupo_id, cnpj]);
  const insumos = [{ produtoId: ins.id, quantidade: 0.5, valorUnitario: 4.5 }];
  await c.query("UPDATE ven_naturezas_operacao SET ativo = 0 WHERE empresa_id = ? AND cfop_estadual IN ('5926', '1926')", [EMP]);
  await assert.rejects(gerarNotasProducao(c, q, cnpj, DIA, prod, insumos), /CFOP 5\.926/);
  for (const [descricao, cfop, tipo] of [['ZZTESTE insumos', '5926', 1], ['ZZTESTE produtos', '1926', 0]])
    await c.query("INSERT INTO ven_naturezas_operacao (empresa_id, descricao, documento, finalidade, tipo_operacao, cfop_estadual, cfop_interestadual, consumidor_final, movimenta_estoque, ativo) VALUES (?, ?, 'nfe', 1, ?, ?, '', 0, 1, 1)", [EMP, descricao, tipo, cfop]);
  await assert.rejects(gerarNotasProducao(c, q, cnpj, DIA, prod, [{ ...insumos[0], quantidade: 0 }]), /quantidade/);
  const notas = await gerarNotasProducao(c, q, cnpj, DIA, prod, insumos);
  assert.equal(notas.insumos.total, 2.25); // 0,5 × 4,50
  assert.equal(notas.produtos.total, 74.9); // 1 × 35 + 1 × 39,90
  const [vs] = await c.query(
    `SELECT v.referencia, v.status, v.valor_total, n.cfop_estadual, COUNT(i.id) AS itens, MAX(pa.forma_pagamento) AS forma
       FROM ven_vendas v JOIN ven_naturezas_operacao n ON n.id = v.natureza_id JOIN ven_venda_itens i ON i.venda_id = v.id
       JOIN ven_venda_parcelas pa ON pa.venda_id = v.id
      WHERE v.empresa_id = ? AND v.referencia LIKE ? GROUP BY v.id ORDER BY v.referencia`, [EMP, `PDV-PRODUCAO-${DIA}-%`]);
  assert.deepEqual(vs.map((v: any) => [v.referencia.slice(-1), v.status, Number(v.valor_total), v.cfop_estadual, Number(v.itens), v.forma]),
    [['I', 'aberta', 2.25, '5926', 1, 'Sem pagamento'], ['P', 'aberta', 74.9, '1926', 2, 'Sem pagamento']]);
  await assert.rejects(gerarNotasProducao(c, q, cnpj, DIA, prod, insumos), /já foram geradas/);

  // Cozinha (XV): só o produto marcado, um pedido por lançamento, sem valor; parte transferida já pronta não volta
  await c.query('UPDATE cad_produtos SET cozinha = 1 WHERE id = ?', [p.id]);
  const [[bebida]] = await c.query('SELECT id FROM cad_produtos WHERE grupo_id = ? AND id <> ? AND ativo = 1 AND preco_venda > 0 LIMIT 1', [e.grupo_id, p.id]);
  await c.query('UPDATE cad_produtos SET cozinha = 0 WHERE id = ?', [bebida.id]);
  await c.query('UPDATE pdv_contas_itens SET preparado_em = NOW() WHERE preparado_em IS NULL'); // pendências de verdade fora da conta
  const [m3, m4] = ['ZZTESTE3', 'ZZTESTE4'];
  await lancar(c, q, m3, 'M', [{ produtoId: p.id, quantidade: 2 }, { produtoId: bebida.id, quantidade: 1 }]);
  await lancar(c, q, m3, 'M', [{ produtoId: p.id, quantidade: 0.355 }], 'B'); // pesado: não vai
  let ped = (await pedidosCozinha(c, EMP)).filter((x: any) => x.numero === m3);
  assert.equal(ped.length, 1);
  assert.deepEqual(ped[0].itens.map((i: any) => i.quantidade), [2]);
  assert.deepEqual(Object.keys(ped[0]).sort(), ['garcom', 'ids', 'itens', 'mesa', 'numero', 'tipo']);
  assert.deepEqual(Object.keys(ped[0].itens[0]).sort(), ['nome', 'quantidade', 'unidade']); // nada de valor
  await marcarPronto(c, EMP, ped[0].ids);
  assert.equal((await pedidosCozinha(c, EMP)).filter((x: any) => x.numero === m3).length, 0);
  const [[it]] = await c.query('SELECT id FROM pdv_contas_itens WHERE id = ?', [ped[0].ids[0]]);
  await transferir(c, q, m3, m4, 'M', [{ id: Number(it.id), quantidade: 1 }]);
  assert.equal((await pedidosCozinha(c, EMP)).filter((x: any) => x.numero === m4).length, 0);
  await lancar(c, q, m4, 'M', [{ produtoId: p.id, quantidade: 1 }]);
  ped = (await pedidosCozinha(c, EMP)).filter((x: any) => x.numero === m4);
  assert.equal(ped.length, 1);

  // Cadastro de mesas: com mesa cadastrada, só abre mesa do cadastro e ativa; comanda continua livre
  await c.query("INSERT INTO pdv_mesas (empresa_id, numero, area, ativo, criado_em) VALUES (?, 'ZZM1', 'Salão', 1, NOW()), (?, 'ZZM2', 'Salão', 0, NOW())", [EMP, EMP]);
  await lancar(c, q, 'ZZM1', 'M', [{ produtoId: p.id, quantidade: 1 }]);
  await assert.rejects(lancar(c, q, 'ZZM2', 'M', [{ produtoId: p.id, quantidade: 1 }]), /não está no cadastro/);
  await assert.rejects(lancar(c, q, 'ZZM9', 'M', [{ produtoId: p.id, quantidade: 1 }]), /não está no cadastro/);
  await lancar(c, q, 'ZZM9', 'C', [{ produtoId: p.id, quantidade: 1 }]);
  await lancar(c, q, m4, 'M', [{ produtoId: p.id, quantidade: 1 }]); // já aberta antes do cadastro: continua
  assert.deepEqual((await mesasDoSalao(c, EMP)).map((m: any) => [m.numero, m.ativo]), [['ZZM1', true], ['ZZM2', false]]);
  console.log('contas.check: ok');
} finally {
  await c.rollback();
  c.release();
  await comBanco(BANCO, () => pool.end());
}
