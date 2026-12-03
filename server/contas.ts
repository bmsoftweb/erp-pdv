import { Router } from 'express';
import { pool } from './db.js';
import { empresaDa, grupoDa } from './auth.js';
import { ehRestaurante } from './acessoErp.js';
import { emitenteDe, falha, rota } from './notas.js';
import { ambienteDe } from './menuFiscal.js';
import { dataHoraSql, dataSql } from '../lib/dataHora.js';
import { digitos, totalDoItem } from '../lib/fiscal.js';

/**
 * Mesas e contas de cliente (comandas) do PAF-NFC-e SC, Bloco II (Requisitos XIII e XIV; estudo em
 * extras/2026-12-02_estudo_paf_bares_restaurantes.md, tabelas em extras/2026-12-02_pdv_contas.sql).
 * A conta abre no 1º item e os itens ficam no banco até o DF-e, sem estoque nem financeiro antes (XIII, I e II).
 * Não há rota para apagar item (XIII, IV; Teste 15): ele sai da conta por transferência ou pelo DF-e, e o contestado
 * pelo consumidor só é marcado (vai numa NFC-e à parte, cancelada logo depois: XIII, V).
 */

/** Toda tela que mostra itens de conta aberta, menos a de emissão (XIII, § 3º) */
export const AVISO_CONTA = 'AGUARDE A EMISSÃO DO DOCUMENTO FISCAL';

type Con = { query: (sql: string, valores?: unknown[]) => Promise<any> };
export interface Quem { empresa: number; grupo: number; usuario: number | null; caixa: number | null }
export interface ItemLancado { produtoId: number; quantidade: number; valorUnitario?: number }

/**
 * Número da mesa ou comanda: letras e dígitos, até 13 (Arquivo V). Só dígitos perde os zeros da esquerda, para o
 * cartão "0123" lido no leitor ser a mesma conta do "123" digitado.
 */
export function numeroConta(v: unknown): string {
  const s = String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  const n = /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s;
  if (!n || n.length > 13) falha('Número da mesa ou comanda inválido: use até 13 letras e números.');
  return n;
}

const quantidade = (v: unknown) => {
  const q = Math.round(Number(v) * 1e4) / 1e4;
  if (!(q > 0) || q > 99999) falha('Quantidade inválida.');
  return q;
};

/** Texto ao lado do item transferido (XIII, III; "mesa" pode ser "conta de cliente": § 2º) */
const textoTransferencia = (tipo: string, numero: string) => `Transf. da ${tipo === 'C' ? 'Conta' : 'Mesa'} ${numero}`;

async function contaAberta(c: Con, empresa: number, numero: string, travar = false) {
  // Datas em texto (hora de Brasília), sem passar por Date/UTC
  const [[r]] = await c.query(`SELECT *, DATE_FORMAT(aberta_em, '%Y-%m-%d %H:%i:%s') AS aberta_em_texto FROM pdv_contas WHERE empresa_id = ? AND numero_aberta = ?${travar ? ' FOR UPDATE' : ''}`, [empresa, numero]);
  return r ?? null;
}

/**
 * Conta aberta com esse número ou uma nova, aberta agora (XIII, I). Dois lançamentos ao mesmo tempo no mesmo número:
 * o índice único (empresa_id, numero_aberta) segura o segundo, que passa a usar a conta do primeiro.
 */
/** Mesas do salão (pdv_mesas, extras/2026-12-02_pdv_mesas.sql); [] antes do script */
export async function mesasDoSalao(c: Con, empresa: number) {
  const [rows]: any = await c
    .query('SELECT id, numero, nome, area, ativo FROM pdv_mesas WHERE empresa_id = ?', [empresa])
    .catch((e: any) => (e?.code === 'ER_NO_SUCH_TABLE' ? [[]] : Promise.reject(e)));
  return (rows as any[])
    .map((m) => ({ id: Number(m.id), numero: String(m.numero), nome: m.nome ?? '', area: m.area ?? '', ativo: Number(m.ativo) === 1 }))
    .sort((a, b) => a.area.localeCompare(b.area) || a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }));
}

/** Com mesa cadastrada na filial, a mesa nova tem de ser do cadastro e ativa; comanda e filial sem cadastro: livre */
async function conferirMesa(c: Con, empresa: number, numero: string) {
  const mesas = await mesasDoSalao(c, empresa);
  if (mesas.length && !mesas.some((m) => m.ativo && m.numero === numero))
    falha(`A mesa ${numero} não está no cadastro de mesas ativas (Mais → Mesas do salão). Para comanda, abra como Comanda.`);
}

async function abrirOuPegar(c: Con, q: Quem, numero: string, tipo: string) {
  const ja = await contaAberta(c, q.empresa, numero, true);
  if (ja) return ja;
  if (tipo !== 'M' && tipo !== 'C') falha('Tipo de conta inválido.');
  if (tipo === 'M') await conferirMesa(c, q.empresa, numero);
  const agora = dataHoraSql();
  try {
    const [r] = await c.query(
      'INSERT INTO pdv_contas (empresa_id, tipo, numero, aberta_em, usuario_id, criado_em) VALUES (?, ?, ?, ?, ?, ?)',
      [q.empresa, tipo, numero, agora, q.usuario, agora],
    );
    return { id: r.insertId, empresa_id: q.empresa, tipo, numero, aberta_em: agora };
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return contaAberta(c, q.empresa, numero, true);
    throw e;
  }
}

/**
 * Lança itens na conta (abre no 1º). Preço: o que o caixa mandou (lista de preço, clube) ou o do cadastro.
 * Origem B = peso capturado da balança no posto de pesagem (XIV, I); L = lançado pelo caixa ou garçom
 */
export async function lancar(c: Con, q: Quem, numero: string, tipo: string, itens: ItemLancado[], origem: 'L' | 'B' = 'L', mesa?: unknown) {
  if (!Array.isArray(itens) || !itens.length) falha('Informe os itens.');
  const ids = [...new Set(itens.map((i) => Number(i.produtoId)))];
  const [produtos] = await c.query('SELECT id, nome, preco_venda FROM cad_produtos WHERE id IN (?) AND grupo_id = ? AND ativo = 1', [ids, q.grupo]);
  const porId = new Map<number, any>(produtos.map((p: any) => [Number(p.id), p]));
  const linhas = itens.map((i, n) => {
    const p = porId.get(Number(i.produtoId)) ?? falha(`Item ${n + 1}: produto não encontrado ou inativo.`);
    const vu = Math.round(Number(i.valorUnitario ?? p.preco_venda) * 1e4) / 1e4;
    if (!(vu > 0)) falha(`Item ${n + 1} (${p.nome}): produto sem preço.`);
    return { produto: Number(p.id), q: quantidade(i.quantidade), vu };
  });
  const conta = await abrirOuPegar(c, q, numero, tipo);
  // Comanda: a mesa onde o cliente está, para a entrega (extras/2026-12-03_pdv_contas_mesa.sql); trocou, vale a nova
  if (conta.tipo === 'C' && mesa) {
    const m = numeroConta(mesa);
    await conferirMesa(c, q.empresa, m);
    await c.query('UPDATE pdv_contas SET mesa = ? WHERE id = ?', [m, conta.id]).catch((e: any) =>
      e?.code === 'ER_BAD_FIELD_ERROR' ? falha('Falta a coluna da mesa da comanda: rode o extras/2026-12-03_pdv_contas_mesa.sql.') : Promise.reject(e));
  }
  const agora = dataHoraSql();
  for (const l of linhas) {
    await c.query(
      `INSERT INTO pdv_contas_itens (conta_id, produto_id, quantidade, valor_unitario, origem, caixa_id, usuario_id, lancado_em, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [conta.id, l.produto, l.q, l.vu, origem, q.caixa, q.usuario, agora, agora],
    );
  }
  return conta;
}

/**
 * Transfere itens (ou parte da quantidade) para outra conta, que abre se preciso (XIII, III). Sem itens = a conta
 * inteira. A origem sem item nenhum deixa de estar aberta (XIII, § 1º). Cada item vira uma linha do log (S6).
 * ponytail: duas transferências cruzadas ao mesmo tempo (5→7 e 7→5) podem dar deadlock no MySQL; uma falha e é refeita.
 */
export async function transferir(c: Con, q: Quem, origemNumero: string, destinoNumero: string, tipoDestino: string | undefined,
  itens?: { id: number; quantidade?: number }[]) {
  if (origemNumero === destinoNumero) falha('A conta de destino é a mesma da origem.');
  const origem = await contaAberta(c, q.empresa, origemNumero, true);
  if (!origem) falha(`Não há conta aberta com o número ${origemNumero}.`);
  const [daOrigem] = await c.query('SELECT * FROM pdv_contas_itens WHERE conta_id = ? AND mov_nfce_id_app IS NULL ORDER BY id FOR UPDATE', [origem.id]);
  const porId = new Map<number, any>(daOrigem.map((i: any) => [Number(i.id), i]));
  const pedidos = Array.isArray(itens) && itens.length
    ? itens.map((t) => {
        const i = porId.get(Number(t.id)) ?? falha('Item não encontrado nesta conta.');
        const qt = t.quantidade == null ? Number(i.quantidade) : quantidade(t.quantidade);
        if (qt > Number(i.quantidade)) falha('A quantidade a transferir é maior que a do item.');
        return { i, qt };
      })
    : daOrigem.map((i: any) => ({ i, qt: Number(i.quantidade) }));
  if (!pedidos.length) falha('A conta não tem itens para transferir.');
  if (new Set(pedidos.map((p: any) => p.i.id)).size !== pedidos.length) falha('Item repetido na transferência.');

  const destino = await abrirOuPegar(c, q, destinoNumero, tipoDestino ?? origem.tipo);
  const agora = dataHoraSql();
  for (const { i, qt } of pedidos) {
    let itemId = Number(i.id);
    if (qt < Number(i.quantidade)) {
      // Parte da quantidade: a origem fica com o resto e nasce uma linha igual na conta de destino
      await c.query('UPDATE pdv_contas_itens SET quantidade = quantidade - ?, atualizado_em = ? WHERE id = ?', [qt, agora, itemId]);
      const [r] = await c.query(
        `INSERT INTO pdv_contas_itens (conta_id, produto_id, variante_id, quantidade, valor_unitario, origem, caixa_id, usuario_id, lancado_em, preparado_em,
           transferencia_de_conta_id, cancelar_em, cancelar_motivo, cancelar_usuario_id, criado_em)
         SELECT ?, produto_id, variante_id, ?, valor_unitario, origem, caixa_id, usuario_id, lancado_em, preparado_em, ?, cancelar_em, cancelar_motivo, cancelar_usuario_id, ?
           FROM pdv_contas_itens WHERE id = ?`,
        [destino.id, qt, origem.id, agora, itemId],
      );
      itemId = r.insertId;
    } else {
      await c.query('UPDATE pdv_contas_itens SET conta_id = ?, transferencia_de_conta_id = ?, atualizado_em = ? WHERE id = ?', [destino.id, origem.id, agora, itemId]);
    }
    await c.query(
      `INSERT INTO pdv_contas_transferencias (item_id, conta_origem_id, conta_destino_id, produto_id, variante_id, quantidade, valor_unitario, transferido_em, usuario_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [itemId, origem.id, destino.id, i.produto_id, i.variante_id, qt, i.valor_unitario, agora, q.usuario],
    );
  }
  const [[resta]] = await c.query('SELECT COUNT(*) AS n FROM pdv_contas_itens WHERE conta_id = ? AND mov_nfce_id_app IS NULL', [origem.id]);
  if (!Number(resta.n)) await c.query("UPDATE pdv_contas SET situacao = 'T', fechada_em = ?, atualizado_em = ? WHERE id = ?", [agora, agora, origem.id]);
  return destino;
}

/** Marca (ou desmarca) o item contestado pelo consumidor. Ele continua na conta e no Arquivo V (S5) */
export async function contestar(c: Con, q: Quem, itemId: number, marcar: boolean, motivo: string) {
  const [[i]] = await c.query(
    `SELECT i.id FROM pdv_contas_itens i JOIN pdv_contas t ON t.id = i.conta_id
      WHERE i.id = ? AND t.empresa_id = ? AND t.situacao = 'A' AND i.mov_nfce_id_app IS NULL FOR UPDATE`,
    [itemId, q.empresa],
  );
  if (!i) falha('Item não encontrado numa conta aberta.');
  const m = String(motivo ?? '').trim().slice(0, 100);
  if (marcar && !m) falha('Informe o motivo da contestação.');
  const agora = dataHoraSql();
  await c.query(
    'UPDATE pdv_contas_itens SET cancelar_em = ?, cancelar_motivo = ?, cancelar_usuario_id = ?, atualizado_em = ? WHERE id = ?',
    marcar ? [agora, m, q.usuario, agora, itemId] : [null, '', null, agora, itemId],
  );
}

/** Itens ainda sem DF-e das contas abertas (de uma só, com contaId), com o total pela regra A/T do produto */
export async function itensAbertos(c: Con, empresa: number, contaId?: number) {
  const [itens] = await c.query(
    `SELECT i.id, i.conta_id, i.produto_id, p.codigo_barras, p.nome, u.sigla AS unidade, p.iat, i.quantidade, i.valor_unitario, i.origem, DATE_FORMAT(i.lancado_em, '%Y-%m-%d %H:%i:%s') AS lancado_em,
            DATE_FORMAT(i.cancelar_em, '%Y-%m-%d %H:%i:%s') AS cancelar_em, i.cancelar_motivo, o.tipo AS origem_tipo, o.numero AS origem_numero, us.nome AS usuario
       FROM pdv_contas_itens i
       JOIN pdv_contas t ON t.id = i.conta_id
       JOIN cad_produtos p ON p.id = i.produto_id
       LEFT JOIN cad_produtos_unidades_medida u ON u.id = p.unidade_id
       LEFT JOIN pdv_contas o ON o.id = i.transferencia_de_conta_id
       LEFT JOIN sys_usuarios us ON us.id = i.usuario_id
      WHERE t.empresa_id = ? AND t.situacao = 'A' AND i.mov_nfce_id_app IS NULL${contaId ? ' AND t.id = ?' : ''}
      ORDER BY i.id`,
    contaId ? [empresa, contaId] : [empresa],
  );
  return itens.map((i: any) => ({
    id: Number(i.id),
    contaId: Number(i.conta_id),
    produtoId: Number(i.produto_id),
    codigoBarras: i.codigo_barras ?? '',
    nome: i.nome,
    unidade: i.unidade || 'UN',
    iat: i.iat ?? 'A',
    quantidade: Number(i.quantidade),
    valorUnitario: Number(i.valor_unitario),
    valorTotal: totalDoItem(Number(i.quantidade), Number(i.valor_unitario), i.iat),
    balanca: i.origem === 'B',
    lancadoEm: i.lancado_em,
    usuario: i.usuario ?? '',
    transferencia: i.origem_numero ? textoTransferencia(i.origem_tipo, i.origem_numero) : '',
    contestado: i.cancelar_em ? { em: i.cancelar_em, motivo: i.cancelar_motivo } : null,
  }));
}

const centavos = (v: number) => Math.round(v * 100) / 100;

/** Contas abertas da filial com o total (tela de mesas e Menu Fiscal "Mesas Abertas": XIII e Requisito VI, V) */
export async function contasAbertas(c: Con, empresa: number) {
  // SELECT *: a mesa da comanda só existe depois do extras/2026-12-03_pdv_contas_mesa.sql
  const [contas] = await c.query("SELECT *, DATE_FORMAT(aberta_em, '%Y-%m-%d %H:%i:%s') AS aberta_em FROM pdv_contas WHERE empresa_id = ? AND situacao = 'A' ORDER BY pdv_contas.aberta_em, pdv_contas.numero", [empresa]);
  const itens = await itensAbertos(c, empresa);
  return contas.map((t: any) => {
    const meus = itens.filter((i: any) => i.contaId === Number(t.id));
    return { id: Number(t.id), tipo: t.tipo, numero: t.numero, mesa: t.mesa ?? '', abertaEm: t.aberta_em, itens: meus.length, total: centavos(meus.reduce((s: number, i: any) => s + i.valorTotal, 0)) };
  });
}

/**
 * Transferências para contas que continuam abertas (Menu Fiscal "Transferências entre Mesas" e S6 do Arquivo V:
 * Requisito VI, VI), com a conta de origem e a abertura dela, na ordem do arquivo
 */
export async function transferenciasAbertas(c: Con, empresa: number) {
  const [rows] = await c.query(
    `SELECT DATE_FORMAT(t.transferido_em, '%Y-%m-%d %H:%i:%s') AS transferido_em, t.quantidade, t.valor_unitario,
            o.tipo AS origem_tipo, o.numero AS origem_numero, DATE_FORMAT(o.aberta_em, '%Y-%m-%d %H:%i:%s') AS origem_aberta_em,
            d.tipo AS destino_tipo, d.numero AS destino_numero, p.id AS produto_id, p.codigo_barras, p.nome, u.sigla AS unidade
       FROM pdv_contas_transferencias t
       JOIN pdv_contas d ON d.id = t.conta_destino_id
       JOIN pdv_contas o ON o.id = t.conta_origem_id
       JOIN cad_produtos p ON p.id = t.produto_id
       LEFT JOIN cad_produtos_unidades_medida u ON u.id = p.unidade_id
      WHERE d.empresa_id = ? AND d.situacao = 'A'
      ORDER BY o.aberta_em, o.numero, t.transferido_em, t.id`,
    [empresa],
  );
  return rows.map((t: any) => ({
    em: t.transferido_em,
    origem: { tipo: t.origem_tipo, numero: t.origem_numero, abertaEm: t.origem_aberta_em },
    destino: { tipo: t.destino_tipo, numero: t.destino_numero },
    produtoId: Number(t.produto_id),
    codigoBarras: t.codigo_barras ?? '',
    nome: t.nome,
    unidade: t.unidade || 'UN',
    quantidade: Number(t.quantidade),
    valorUnitario: Number(t.valor_unitario),
  }));
}

/**
 * Produção do dia (XIV, VI e VII; Teste 18, passo 3): produtos de produção própria (IPPT P) vendidos na data pelo
 * caixa, com o valor unitário que saiu nos DF-e (uma linha por unitário). Só DF-e autorizado ou em contingência, do
 * ambiente em uso, e não cancelado. Base da NF-e 1.926 (produtos resultantes)
 */
export async function producaoDoDia(c: Con, empresa: number, emitId: number, ambiente: number, data: string) {
  const [rows]: any = await c.query(
    `SELECT p.id, p.codigo_barras, p.nome, u.sigla AS unidade, p.iat, mp.valor_unit, SUM(mp.qtdade) AS quantidade,
            SUM(mp.valor_total) AS total, COUNT(DISTINCT n.id_app) AS documentos
       FROM mov_nfce n
       JOIN mov_nfce_produtos mp ON mp.mov_nfce_id_app = n.id_app
       JOIN nfe_documentos d ON d.empresa_id = ? AND d.referencia = CONCAT('PDV-', n.id_app) AND d.ambiente = ?
       JOIN cad_produtos p ON p.id = mp.produto_id
       LEFT JOIN cad_produtos_unidades_medida u ON u.id = p.unidade_id
      WHERE n.empresa_id = ? AND n.data = ? AND n.cancelado <> 'S' AND d.situacao IN ('autorizada', 'contingencia') AND p.ippt = 'P'
      GROUP BY p.id, p.codigo_barras, p.nome, u.sigla, p.iat, mp.valor_unit
      ORDER BY p.nome, mp.valor_unit`,
    [emitId, ambiente, empresa, data],
  );
  return rows.map((r: any) => ({
    produtoId: Number(r.id),
    codigo: digitos(r.codigo_barras) || String(r.id),
    nome: r.nome,
    iat: r.iat ?? 'A',
    unidade: r.unidade || 'UN',
    quantidade: Number(r.quantidade),
    valorUnitario: Number(r.valor_unit),
    valorTotal: centavos(Number(r.total)),
    documentos: Number(r.documentos),
  }));
}

/**
 * Insumos da produção (XIV, VI; Teste 18, passo 2), sugeridos pela ficha técnica do erp-estoque: quantidade vendida de
 * cada preparado × quantidade do componente, com o custo médio do estoque da filial (sem movimento: o custo do
 * cadastro). O caixa confere e corrige antes de gerar a NF-e 5.926.
 * ponytail: componente na unidade do próprio cadastro e sem variante; converter pela unidade_id da composição se precisar
 */
export async function insumosSugeridos(c: Con, empresa: number, producao: { produtoId: number; quantidade: number }[]) {
  if (!producao.length) return [];
  const vendido = new Map<number, number>();
  for (const l of producao) vendido.set(l.produtoId, (vendido.get(l.produtoId) ?? 0) + l.quantidade);
  const [rows]: any = await c.query(
    `SELECT k.produto_pai_id, k.quantidade, p.id, p.codigo_barras, p.nome, u.sigla AS unidade, p.preco_custo,
            (SELECT m.custo_medio FROM est_estoque_movimentacoes m WHERE m.empresa_id = ? AND m.produto_id = p.id ORDER BY m.id DESC LIMIT 1) AS custo_medio
       FROM cad_produtos_composicao k
       JOIN cad_produtos p ON p.id = k.componente_prod_id
       LEFT JOIN cad_produtos_unidades_medida u ON u.id = p.unidade_id
      WHERE k.produto_pai_id IN (?)`,
    [empresa, [...vendido.keys()]],
  );
  const insumos = new Map<number, any>();
  for (const r of rows) {
    const i = insumos.get(Number(r.id)) ?? { produtoId: Number(r.id), codigo: digitos(r.codigo_barras) || String(r.id), nome: r.nome, unidade: r.unidade || 'UN',
      quantidade: 0, valorUnitario: Number(r.custo_medio) > 0 ? Number(r.custo_medio) : Number(r.preco_custo) || 0 };
    i.quantidade += vendido.get(Number(r.produto_pai_id))! * Number(r.quantidade);
    insumos.set(i.produtoId, i);
  }
  return [...insumos.values()]
    .map((i) => ({ ...i, quantidade: Math.round(i.quantidade * 10000) / 10000, valorUnitario: Math.round(i.valorUnitario * 100) / 100 }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
}

/**
 * Notas da produção do dia (XIV, VI e VII; Teste 18): duas vendas abertas no erp-vendas para a própria empresa, que o
 * usuário emite no Faturar de lá. Saída dos insumos (CFOP 5.926) pelo custo e entrada dos preparados (CFOP 1.926) pelo
 * unitário dos DF-e. CST/CSOSN pelo grupo tributário de cada produto (o erp-vendas resolve na emissão). A referência
 * PDV-PRODUCAO-<data> impede gerar duas vezes a mesma data.
 */
export async function gerarNotasProducao(c: Con, q: Quem, cnpj: string, data: string, producao: any[], insumosTela: unknown) {
  if (!producao.length) falha('Nenhum produto de produção própria vendido nesta data.');
  const lista = Array.isArray(insumosTela) ? insumosTela : [];
  if (!lista.length) falha('Informe os insumos usados na produção.');
  const ids = lista.map((i: any) => Number(i?.produtoId) || 0);
  const [cad]: any = await c.query(
    `SELECT p.id, p.nome, p.iat, u.sigla AS unidade FROM cad_produtos p LEFT JOIN cad_produtos_unidades_medida u ON u.id = p.unidade_id
      WHERE p.id IN (?) AND p.grupo_id = ?`, [ids, q.grupo]);
  const porId = new Map<number, any>(cad.map((p: any) => [Number(p.id), p]));
  const insumos = lista.map((i: any) => {
    const p = porId.get(Number(i?.produtoId));
    if (!p) falha('Insumo não encontrado no cadastro de produtos.');
    const quantidade = Math.round(Number(i.quantidade) * 10000) / 10000;
    const valorUnitario = Math.round(Number(i.valorUnitario) * 100) / 100;
    if (!(quantidade > 0)) falha(`${p.nome}: informe a quantidade usada.`);
    if (!(valorUnitario > 0)) falha(`${p.nome}: informe o custo unitário.`);
    return { produtoId: Number(p.id), nome: p.nome, unidade: p.unidade || 'UN', iat: p.iat ?? 'A', quantidade, valorUnitario };
  });

  const ref = `PDV-PRODUCAO-${data}`;
  const [ja]: any = await c.query('SELECT numero FROM ven_vendas WHERE empresa_id = ? AND referencia IN (?, ?)', [q.empresa, `${ref}-I`, `${ref}-P`]);
  if (ja.length) falha(`As notas da produção desta data já foram geradas no erp-vendas (venda ${ja.map((v: any) => v.numero).join(' e ')}).`, 409);
  const natureza = async (cfop: string): Promise<number> => {
    const [[n]]: any = await c.query("SELECT id FROM ven_naturezas_operacao WHERE empresa_id = ? AND cfop_estadual = ? AND documento = 'nfe' AND ativo = 1 ORDER BY id LIMIT 1", [q.empresa, cfop]);
    return n?.id ?? falha(`Falta a natureza de operação NF-e com CFOP ${cfop[0]}.${cfop.slice(1)} no erp-vendas (Naturezas de operação, incluir as padrão).`);
  };
  const [natI, natP] = [await natureza('5926'), await natureza('1926')];
  const [[pessoa]]: any = await c.query('SELECT id, ie FROM cad_pessoas WHERE grupo_id = ? AND cpf_cnpj = ? ORDER BY id LIMIT 1', [q.grupo, cnpj]);
  if (!pessoa) falha(`Cadastre a própria empresa (CNPJ ${cnpj}) como pessoa: ela é o destinatário das notas da produção.`);
  // Destinatário contribuinte sem IE: a SEFAZ rejeita (232)
  if (!digitos(pessoa.ie)) falha(`Informe a inscrição estadual da própria empresa (CNPJ ${cnpj}) no cadastro de pessoas: ela é o destinatário das notas da produção.`);
  const hoje = dataSql();
  const dia = data.split('-').reverse().join('/');

  const criar = async (sufixo: string, natureza_id: number, itens: any[], info: string) => {
    const linhas = itens.map((i, n) => ({
      item: n + 1, produto_id: i.produtoId, descricao: String(i.nome).slice(0, 120), unidade: String(i.unidade).slice(0, 6),
      quantidade: i.quantidade, preco_unitario: i.valorUnitario, valor_desconto: 0, valor_total: totalDoItem(i.quantidade, i.valorUnitario, i.iat),
    }));
    const total = centavos(linhas.reduce((s, l) => s + l.valor_total, 0));
    const dados = {
      empresa_id: q.empresa, natureza_id, pessoa_id: pessoa.id, data_emissao: hoje, origem: 'api', referencia: `${ref}-${sufixo}`, modalidade_frete: 9,
      valor_produtos: total, valor_desconto: 0, valor_frete: 0, valor_total: total, informacoes_complementares: info, usuario_id: q.usuario,
    };
    // ponytail: número MAX+1 com nova tentativa, como o inserirNumerado do erp-vendas
    for (let tentativa = 0; ; tentativa++) {
      const [[m]]: any = await c.query('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM ven_vendas WHERE empresa_id = ?', [q.empresa]);
      try {
        await c.query('SAVEPOINT num');
        const [r]: any = await c.query('INSERT INTO ven_vendas SET ?', [{ ...dados, numero: m.n }]);
        for (const l of linhas) await c.query('INSERT INTO ven_venda_itens SET ?', [{ ...l, venda_id: r.insertId }]);
        await c.query('INSERT INTO ven_venda_parcelas SET ?', [{ venda_id: r.insertId, numero: 1, vencimento: hoje, forma_pagamento: 'Sem pagamento', valor: total }]);
        return { numero: Number(m.n), total };
      } catch (e: any) {
        if (e?.code !== 'ER_DUP_ENTRY' || tentativa >= 4) throw e;
        if (String(e.message).includes('referencia')) falha('As notas da produção desta data já foram geradas no erp-vendas.', 409);
        await c.query('ROLLBACK TO SAVEPOINT num');
      }
    }
  };
  return {
    insumos: await criar('I', natI, insumos, `Saída de insumos para a produção de ${dia} (reclassificação: self-service a quilo).`),
    produtos: await criar('P', natP, producao, `Entrada dos produtos preparados vendidos em ${dia}, pelo valor unitário das NFC-e (reclassificação: self-service a quilo).`),
  };
}

/**
 * Pedidos para a cozinha (Requisito XV; Teste 19): itens com a marca "Vai para a cozinha" no cadastro (erp-estoque)
 * lançados hoje e ainda não prontos, um
 * pedido por lançamento (conta + momento + garçom). Leva SÓ o número da mesa ou comanda (com a mesa da comanda), o garçom e os produtos: nada de valor
 * (proibido) nem hora. O pesado na balança (self-service) não vai. A mesa é a atual: transferido, o pedido acompanha.
 */
export async function pedidosCozinha(c: Con, empresa: number) {
  const sql = `SELECT i.id, i.conta_id, i.usuario_id, i.lancado_em, t.tipo, t.numero, t.mesa, us.nome AS garcom, p.nome, u.sigla AS unidade, i.quantidade
       FROM pdv_contas_itens i
       JOIN pdv_contas t ON t.id = i.conta_id
       JOIN cad_produtos p ON p.id = i.produto_id
       LEFT JOIN cad_produtos_unidades_medida u ON u.id = p.unidade_id
       LEFT JOIN sys_usuarios us ON us.id = i.usuario_id
      WHERE t.empresa_id = ? AND i.preparado_em IS NULL AND i.origem = 'L' AND p.cozinha = 1 AND i.lancado_em >= ?
      ORDER BY i.lancado_em, i.id`;
  // Antes do script da mesa da comanda, sem a mesa
  const [rows]: any = await c.query(sql, [empresa, dataSql()]).catch((e: any) =>
    e?.code === 'ER_BAD_FIELD_ERROR' ? c.query(sql.replace('t.mesa', 'NULL AS mesa'), [empresa, dataSql()]) : Promise.reject(e));
  type Pedido = { ids: number[]; tipo: string; numero: string; mesa: string; garcom: string; itens: { nome: string; quantidade: number; unidade: string }[] };
  const pedidos = new Map<string, Pedido>();
  for (const r of rows) {
    const chave = `${r.conta_id}|${String(r.lancado_em)}|${r.usuario_id}`;
    const ped: Pedido = pedidos.get(chave) ?? { ids: [], tipo: r.tipo, numero: r.numero, mesa: r.mesa ?? '', garcom: r.garcom || 'Caixa', itens: [] };
    ped.ids.push(Number(r.id));
    ped.itens.push({ nome: r.nome, quantidade: Number(r.quantidade), unidade: r.unidade || 'UN' });
    pedidos.set(chave, ped);
  }
  return [...pedidos.values()];
}

/** Cozinha marca o pedido como pronto: sai da tela */
export async function marcarPronto(c: Con, empresa: number, ids: unknown) {
  const lista = Array.isArray(ids) ? ids.map(Number).filter((n) => n > 0) : [];
  if (!lista.length) falha('Informe o pedido.');
  await c.query(
    `UPDATE pdv_contas_itens i JOIN pdv_contas t ON t.id = i.conta_id SET i.preparado_em = ?
      WHERE i.id IN (?) AND t.empresa_id = ? AND i.preparado_em IS NULL`,
    [dataHoraSql(), lista, empresa],
  );
}

/** Uma conta aberta com os itens; null se o número não está aberto */
export async function contaComItens(c: Con, empresa: number, numero: string) {
  const t = await contaAberta(c, empresa, numero);
  if (!t) return null;
  const itens = await itensAbertos(c, empresa, Number(t.id));
  return { id: Number(t.id), tipo: t.tipo, numero: t.numero, mesa: t.mesa ?? '', abertaEm: t.aberta_em_texto, itens, total: centavos(itens.reduce((s: number, i: any) => s + i.valorTotal, 0)), aviso: AVISO_CONTA };
}

/** Mesa ou comanda que a venda do caixa fecha (Venda.conta do /nfce/emitir) */
export interface ContaVenda { id: number; contestados?: boolean }

/** Número no obsFisco "MESA" (XIII, VII): só dígitos vai com 10, como no exemplo da especificação (0000000001) */
export const mesaObsFisco = (numero: string) => (/^\d+$/.test(numero) ? numero.padStart(10, '0') : numero);

/**
 * Itens que esta venda fecha: os não contestados ou, com `contestados`, só os contestados (NFC-e à parte, cancelada
 * logo depois: XIII, V). Os preços são os da conta, nunca os do caixa. Com `prender`, os itens ficam presos à venda
 * (mov_nfce_id_app = idApp) antes de a nota sair: outro caixa fechando a mesma mesa não acha mais nada, e transferir
 * ou contestar deixa de valer para eles. Reenvio da mesma venda (idApp) acha os itens que ela já prendeu, mesmo com a
 * conta fechada, como o erp-nfe devolve a mesma nota.
 */
export async function itensDaVenda(c: Con, empresa: number, cv: ContaVenda, idApp: string, prender: boolean) {
  const [[t]] = await c.query('SELECT id, tipo, numero, situacao FROM pdv_contas WHERE id = ? AND empresa_id = ? FOR UPDATE', [Number(cv?.id), empresa]);
  if (!t) falha('Mesa ou comanda não encontrada.');
  const CAMPOS = 'SELECT id, produto_id, quantidade, valor_unitario FROM pdv_contas_itens WHERE conta_id = ?';
  let [itens] = await c.query(`${CAMPOS} AND mov_nfce_id_app = ? ORDER BY id`, [t.id, idApp]);
  if (!itens.length) {
    if (t.situacao !== 'A') falha(`A ${t.tipo === 'C' ? 'comanda' : 'mesa'} ${t.numero} não está mais aberta.`);
    [itens] = await c.query(`${CAMPOS} AND mov_nfce_id_app IS NULL AND cancelar_em IS ${cv.contestados ? 'NOT ' : ''}NULL ORDER BY id FOR UPDATE`, [t.id]);
    if (!itens.length) falha(cv.contestados ? 'A conta não tem itens contestados.' : 'A conta não tem itens para fechar (os contestados saem numa NFC-e à parte).');
    if (prender) await c.query('UPDATE pdv_contas_itens SET mov_nfce_id_app = ?, atualizado_em = ? WHERE id IN (?)', [idApp, dataHoraSql(), itens.map((i: any) => i.id)]);
  }
  return {
    id: Number(t.id),
    mesa: mesaObsFisco(t.numero),
    itens: itens.map((i: any) => ({ produtoId: Number(i.produto_id), quantidade: Number(i.quantidade), valorUnitario: Number(i.valor_unitario) })),
  };
}

export const prenderItens = (empresa: number, cv: ContaVenda, idApp: string) => emTransacao((c) => itensDaVenda(c, empresa, cv, idApp, true));
export const conferirItens = (empresa: number, cv: ContaVenda, idApp: string) => itensDaVenda(pool as unknown as Con, empresa, cv, idApp, false);

/**
 * A nota não saiu (recusada, erro, sem resposta): os itens voltam para a conta.
 * ponytail: sem resposta do erp-nfe a nota pode ter saído; o reenvio com o mesmo idApp prende os itens de novo, mas
 * se outro caixa fechar a mesa antes, sai nota em dobro. Guardar o estado "enviada" se isso aparecer.
 */
export async function soltarItens(contaId: number, idApp: string, c: Con = pool as unknown as Con) {
  await c.query('UPDATE pdv_contas_itens SET mov_nfce_id_app = NULL, atualizado_em = ? WHERE conta_id = ? AND mov_nfce_id_app = ?', [dataHoraSql(), contaId, idApp]);
}

/** Nota registrada: a conta fecha quando não sobra item sem DF-e (XIII, § 1º). Na transação do registro da venda */
export async function fecharSeVazia(c: Con, contaId: number) {
  const agora = dataHoraSql();
  await c.query(
    `UPDATE pdv_contas SET situacao = 'F', fechada_em = ?, atualizado_em = ?
      WHERE id = ? AND situacao = 'A' AND NOT EXISTS (SELECT 1 FROM pdv_contas_itens WHERE conta_id = ? AND mov_nfce_id_app IS NULL)`,
    [agora, agora, contaId, contaId],
  );
}

async function emTransacao<T>(fn: (c: Con) => Promise<T>): Promise<T> {
  const c = await pool.getConnection();
  try {
    await c.beginTransaction();
    const r = await fn(c as unknown as Con);
    await c.commit();
    return r;
  } catch (e) {
    await c.rollback();
    throw e;
  } finally {
    c.release();
  }
}

export function createContasRouter() {
  const r = Router();
  const quem = (res: any, s: any): Quem => ({ empresa: empresaDa(res), grupo: grupoDa(res), usuario: Number(s.userId) || null, caixa: s.caixaId ?? null });

  r.use('/contas', async (_req, res, next) => {
    try {
      if (!(await ehRestaurante(empresaDa(res)))) return void res.status(403).json({ error: 'Esta filial não usa mesas nem comandas.' });
      next();
    } catch (e) {
      next(e);
    }
  });

  r.get('/producao-do-dia', rota(async (req, res, s) => {
    const empresa = empresaDa(res);
    if (!(await ehRestaurante(empresa))) falha('Esta filial não usa self-service nem produção própria.', 403);
    const data = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.data ?? '')) ? String(req.query.data) : dataSql();
    const emit = await emitenteDe(Number(s.userId), empresa);
    const itens = await producaoDoDia(pool as unknown as Con, empresa, emit.id, await ambienteDe(emit.id), data);
    return { data, itens, insumos: await insumosSugeridos(pool as unknown as Con, empresa, itens) };
  }));

  r.post('/producao-do-dia/notas', rota(async (req, res, s) => {
    const q = quem(res, s);
    if (!(await ehRestaurante(q.empresa))) falha('Esta filial não usa self-service nem produção própria.', 403);
    const data = String(req.body?.data ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) falha('Data inválida.');
    const emit = await emitenteDe(Number(s.userId), q.empresa);
    const producao = await producaoDoDia(pool as unknown as Con, q.empresa, emit.id, await ambienteDe(emit.id), data);
    return emTransacao((c) => gerarNotasProducao(c, q, digitos(emit.cnpj), data, producao, req.body?.insumos));
  }));

  // Tela da cozinha (/cozinha): só os pedidos, sem valor
  r.use('/cozinha', async (_req, res, next) => {
    try {
      if (!(await ehRestaurante(empresaDa(res)))) return void res.status(403).json({ error: 'Esta filial não usa mesas nem comandas.' });
      next();
    } catch (e) {
      next(e);
    }
  });
  // Cadastro de mesas do salão (Mais → Mesas do salão)
  r.use('/salao', async (_req, res, next) => {
    try {
      if (!(await ehRestaurante(empresaDa(res)))) return void res.status(403).json({ error: 'Esta filial não usa mesas nem comandas.' });
      next();
    } catch (e) {
      next(e);
    }
  });
  r.get('/salao', rota(async (_req, res) => ({ mesas: await mesasDoSalao(pool as unknown as Con, empresaDa(res)) })));
  r.post('/salao', rota(async (req, res) => {
    const empresa = empresaDa(res);
    const b = req.body ?? {};
    const nome = String(b.nome ?? '').trim().slice(0, 40) || null;
    const area = String(b.area ?? '').trim().slice(0, 30) || null;
    const agora = dataHoraSql();
    if (Number(b.id)) {
      const [r2]: any = await pool.query('UPDATE pdv_mesas SET nome = ?, area = ?, ativo = ?, atualizado_em = ? WHERE id = ? AND empresa_id = ?',
        [nome, area, b.ativo ? 1 : 0, agora, Number(b.id), empresa]);
      if (!r2.affectedRows) falha('Mesa não encontrada.', 404);
    } else {
      const numero = numeroConta(b.numero);
      await pool.query('INSERT INTO pdv_mesas (empresa_id, numero, nome, area, ativo, criado_em) VALUES (?, ?, ?, ?, 1, ?)', [empresa, numero, nome, area, agora])
        .catch((e: any) => (e?.code === 'ER_DUP_ENTRY' ? falha(`A mesa ${numero} já está cadastrada.`, 409) : Promise.reject(e)));
    }
    return { mesas: await mesasDoSalao(pool as unknown as Con, empresa) };
  }));
  // Várias de uma vez (ex.: de 1 a 40); as que já existem ficam como estão
  r.post('/salao/faixa', rota(async (req, res) => {
    const empresa = empresaDa(res);
    const [de, ate] = [Number(req.body?.de), Number(req.body?.ate)];
    if (!Number.isInteger(de) || !Number.isInteger(ate) || de < 1 || ate < de) falha('Informe a faixa: do número ao número (ex.: de 1 a 40).');
    if (ate - de >= 300) falha('No máximo 300 mesas de uma vez.');
    const area = String(req.body?.area ?? '').trim().slice(0, 30) || null;
    const agora = dataHoraSql();
    const linhas = Array.from({ length: ate - de + 1 }, (_, k) => [empresa, String(de + k), area, agora]);
    await pool.query('INSERT IGNORE INTO pdv_mesas (empresa_id, numero, area, criado_em) VALUES ?', [linhas]);
    return { mesas: await mesasDoSalao(pool as unknown as Con, empresa) };
  }));
  // Sem chave estrangeira: a conta guarda o número, então apagar a mesa não mexe no histórico
  r.delete('/salao/:id', rota(async (req, res) => {
    const empresa = empresaDa(res);
    const [[m]]: any = await pool.query('SELECT numero FROM pdv_mesas WHERE id = ? AND empresa_id = ?', [Number(req.params.id), empresa]);
    if (!m) falha('Mesa não encontrada.', 404);
    if (await contaAberta(pool as unknown as Con, empresa, m.numero)) falha(`A mesa ${m.numero} está aberta: feche ou transfira antes de excluir.`, 409);
    await pool.query('DELETE FROM pdv_mesas WHERE id = ? AND empresa_id = ?', [Number(req.params.id), empresa]);
    return { mesas: await mesasDoSalao(pool as unknown as Con, empresa) };
  }));

  r.get('/cozinha', rota(async (_req, res) => ({ pedidos: await pedidosCozinha(pool as unknown as Con, empresaDa(res)) })));
  r.post('/cozinha/pronto', rota(async (req, res) => {
    await marcarPronto(pool as unknown as Con, empresaDa(res), req.body?.ids);
    return { ok: true };
  }));

  r.get('/contas', rota(async (_req, res) => ({ contas: await contasAbertas(pool as unknown as Con, empresaDa(res)), aviso: AVISO_CONTA })));

  r.get('/contas/:numero', rota(async (req, res) => ({ conta: await contaComItens(pool as unknown as Con, empresaDa(res), numeroConta(req.params.numero)) })));

  r.post('/contas/:numero/itens', rota(async (req, res, s) => {
    const q = quem(res, s);
    const numero = numeroConta(req.params.numero);
    await emTransacao((c) => lancar(c, q, numero, String(req.body?.tipo ?? 'M'), req.body?.itens, 'L', req.body?.mesa));
    return { conta: await contaComItens(pool as unknown as Con, q.empresa, numero) };
  }));

  /**
   * Posto de pesagem do self-service (XIV, I): o peso vem da balança, lido pela tela /pesagem (que não tem campo de
   * peso), e entra na hora na conta de cliente, que abre se ainda não existe. Só produto vendido por quilo, pelo preço do cadastro
   */
  r.post('/contas/:numero/pesagem', rota(async (req, res, s) => {
    const q = quem(res, s);
    const numero = numeroConta(req.params.numero);
    const peso = Math.round(Number(req.body?.peso) * 1000) / 1000;
    if (!(peso > 0)) falha('Sem peso na balança: coloque o prato e leia de novo.');
    const produtoId = Number(req.body?.produtoId);
    const [[p]]: any = await pool.query(
      'SELECT u.sigla FROM cad_produtos p LEFT JOIN cad_produtos_unidades_medida u ON u.id = p.unidade_id WHERE p.id = ? AND p.grupo_id = ?',
      [produtoId, q.grupo],
    );
    if (String(p?.sigla ?? '').toUpperCase() !== 'KG') falha('O produto da pesagem tem de ser vendido por quilo (unidade KG).');
    await emTransacao((c) => lancar(c, q, numero, 'C', [{ produtoId, quantidade: peso }], 'B'));
    return { conta: await contaComItens(pool as unknown as Con, q.empresa, numero) };
  }));

  r.post('/contas/:numero/transferir', rota(async (req, res, s) => {
    const q = quem(res, s);
    const b = req.body ?? {};
    const destino = numeroConta(b.destino);
    await emTransacao((c) => transferir(c, q, numeroConta(req.params.numero), destino, b.tipo, b.itens));
    return { conta: await contaComItens(pool as unknown as Con, q.empresa, destino) };
  }));

  r.post('/contas/itens/:id/contestar', rota(async (req, res, s) => {
    const q = quem(res, s);
    await emTransacao((c) => contestar(c, q, Number(req.params.id), req.body?.marcar !== false, req.body?.motivo));
    return { success: true };
  }));

  return r;
}
