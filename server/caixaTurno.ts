import { Router } from 'express';
import { pool } from './db.js';
import { empresaDa } from './auth.js';
import { dataHoraSql } from '../lib/dataHora.js';
import { emitenteDe, falha, rota } from './notas.js';

/**
 * Turno do caixa (extras/2026-12-03_pdv_caixa_movimentos.sql): abertura com o troco inicial, suprimentos, sangrias e
 * fechamento com o dinheiro contado. O turno vai da última abertura até o fechamento seguinte.
 */

const DATA = "DATE_FORMAT(criado_em, '%Y-%m-%d %H:%i:%s') AS criado_em";
const centavos = (v: number) => Math.round(v * 100) / 100;

/** Valor digitado: número, 2 casas, sem negativo */
function valorDe(v: unknown, zeroVale = false) {
  const n = centavos(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 1e9 || (!zeroVale && n === 0)) falha('Informe um valor válido.');
  return n;
}

/** Abertura sem fechamento depois dela = caixa aberto */
async function aberturaDe(empresa: number, caixa: number) {
  const [[u]]: any = await pool.query(
    `SELECT id, tipo, valor, ${DATA} FROM pdv_caixa_movimentos WHERE empresa_id = ? AND caixa_id = ? AND tipo IN ('A', 'F') ORDER BY id DESC LIMIT 1`,
    [empresa, caixa],
  );
  return u?.tipo === 'A' ? { id: Number(u.id), troco: Number(u.valor), em: String(u.criado_em) } : null;
}

/** Vendas do turno por forma de pagamento (dinheiro já sem o troco; sem as canceladas aqui ou no erp-nfe), movimentos e dinheiro esperado */
async function resumoDo(empresa: number, caixa: number, emitente: number, abertura: { id: number; troco: number; em: string }) {
  const [linhas]: any = await pool.query(
    `SELECT p.tpag, COUNT(DISTINCT p.mov_nfce_id_app) AS vendas, SUM(p.valor) AS valor
       FROM mov_nfce_pagamentos p
       JOIN mov_nfce n ON n.id_app = p.mov_nfce_id_app
       LEFT JOIN nfe_documentos d ON d.empresa_id = ? AND d.referencia = CONCAT('PDV-', p.mov_nfce_id_app)
      WHERE p.empresa_id = ? AND p.criado_em >= ? AND n.caixa_id = ? AND n.cancelado <> 'S' AND (d.situacao IS NULL OR d.situacao <> 'cancelada')
      GROUP BY p.tpag WITH ROLLUP`,
    [emitente, empresa, abertura.em, caixa],
  );
  const [movimentos]: any = await pool.query(
    `SELECT tipo, valor, motivo, ${DATA} FROM pdv_caixa_movimentos WHERE empresa_id = ? AND caixa_id = ? AND id > ? ORDER BY id`,
    [empresa, caixa, abertura.id],
  );
  const num = (l: any) => ({ vendas: Number(l.vendas), valor: Number(l.valor) });
  const total = linhas.find((l: any) => l.tpag === null);
  const formas = linhas.filter((l: any) => l.tpag !== null).sort((a: any, b: any) => a.tpag.localeCompare(b.tpag)).map((l: any) => ({ tPag: l.tpag, ...num(l) }));
  const soma = (t: string) => movimentos.filter((m: any) => m.tipo === t).reduce((s: number, m: any) => s + Number(m.valor), 0);
  const dinheiro = formas.find((f: any) => f.tPag === '01')?.valor ?? 0;
  return {
    abertura,
    formas,
    total: total ? num(total) : { vendas: 0, valor: 0 },
    movimentos: movimentos.map((m: any) => ({ ...m, valor: Number(m.valor) })),
    suprimentos: centavos(soma('U')),
    sangrias: centavos(soma('S')),
    esperado: centavos(abertura.troco + dinheiro + soma('U') - soma('S')),
  };
}

export function createCaixaTurnoRouter() {
  const r = Router();
  // ponytail: sem trava entre duas telas do mesmo caixa abrindo/fechando no mesmo segundo; SELECT ... FOR UPDATE se acontecer
  const contexto = async (res: any, s: any) => {
    if (s.caixaId == null) falha('Sessão sem caixa.', 401);
    const empresa = empresaDa(res);
    return { empresa, caixa: Number(s.caixaId), usuario: Number(s.userId) || null, abertura: await aberturaDe(empresa, Number(s.caixaId)) };
  };
  const aberto = (a: Awaited<ReturnType<typeof aberturaDe>>) => a ?? falha('O caixa está fechado: faça a abertura primeiro.');
  const gravar = (c: { empresa: number; caixa: number; usuario: number | null }, tipo: string, valor: number, motivo = '', esperado: number | null = null) =>
    pool.query(
      'INSERT INTO pdv_caixa_movimentos (empresa_id, caixa_id, usuario_id, tipo, valor, esperado, motivo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [c.empresa, c.caixa, c.usuario, tipo, valor, esperado, motivo.slice(0, 100), dataHoraSql()],
    );

  /** Situação do caixa: fechado (abertura null) ou o resumo do turno aberto */
  r.get('/caixa/turno', rota(async (_req, res, s) => {
    const c = await contexto(res, s);
    if (!c.abertura) return { abertura: null };
    const emit = await emitenteDe(Number(s.userId), c.empresa);
    return resumoDo(c.empresa, c.caixa, emit.id, c.abertura);
  }));

  r.post('/caixa/abrir', rota(async (req, res, s) => {
    const c = await contexto(res, s);
    if (c.abertura) falha('O caixa já está aberto.', 409);
    await gravar(c, 'A', valorDe(req.body?.troco, true));
    return { success: true };
  }));

  /** Suprimento (U: dinheiro que entra na gaveta) ou sangria (S: dinheiro que sai) */
  r.post('/caixa/movimento', rota(async (req, res, s) => {
    const c = await contexto(res, s);
    aberto(c.abertura);
    const tipo = String(req.body?.tipo ?? '');
    if (tipo !== 'U' && tipo !== 'S') falha('Movimento inválido.');
    await gravar(c, tipo, valorDe(req.body?.valor), String(req.body?.motivo ?? '').trim());
    return { success: true };
  }));

  /** Fechamento: grava o dinheiro contado e o esperado; a diferença sai da tela e fica no registro */
  r.post('/caixa/fechar', rota(async (req, res, s) => {
    const c = await contexto(res, s);
    const emit = await emitenteDe(Number(s.userId), c.empresa);
    const resumo = await resumoDo(c.empresa, c.caixa, emit.id, aberto(c.abertura));
    const contado = valorDe(req.body?.contado, true);
    const observacao = String(req.body?.motivo ?? '').trim();
    await gravar(c, 'F', contado, observacao, resumo.esperado);
    // Cabeçalho do relatório impresso do fechamento
    return { ...resumo, contado, diferenca: centavos(contado - resumo.esperado), observacao,
      fechadoEm: dataHoraSql(), caixa: s.caixaNumero ?? c.caixa, operador: String(s.userName ?? '') };
  }));

  return r;
}
