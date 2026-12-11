import type { Request, Response } from 'express';
import { getIronSession } from 'iron-session';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { sessaoMantida, sessionOptions, SessionData } from './session.js';
import { bancoAtual } from './banco.js';
import { pool } from './db.js';

// Login do ERP (mesmo do erp-vendas), usado pela tela de login (/api/login) e pela entrada vinda do Master (/api/entrar):
// sys_usuarios.login + senha_hash (bcrypt; aceita legado texto/md5/sha e converte; senha vazia = primeiro acesso)
const EMPRESA_PADRAO = Number(process.env.ID_EMPRESA) || 1;

const ehBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

function senhaConfere(digitada: string, gravada: string): boolean {
  if (!gravada.trim()) return false;
  if (ehBcrypt(gravada)) {
    try {
      if (bcrypt.compareSync(digitada, gravada)) return true;
    } catch {
      // segue para os demais formatos
    }
  }
  if (digitada === gravada) return true;
  return ['md5', 'sha256', 'sha1'].some((alg) => crypto.createHash(alg).update(digitada).digest('hex') === gravada.toLowerCase());
}

const SQL_USUARIO = `
  SELECT u.id, u.login, COALESCE(NULLIF(TRIM(u.nome), ''), u.login) AS nome, u.senha_hash, u.empresa_id,
         (SELECT p.nome FROM sys_perfis p WHERE p.id = u.perfil_id) AS perfil
    FROM sys_usuarios u
   WHERE u.ativo = 1 AND LOWER(TRIM(u.login)) = ? LIMIT 1`;

const SQL_FILIAL = `
  SELECT e.id, COALESCE(NULLIF(e.nome_fantasia, ''), e.razao_social) AS nome, e.grupo_id, g.nome AS grupo_nome
    FROM sys_empresas e LEFT JOIN sys_grupos g ON g.id = e.grupo_id`;

export type Filial = { id: number; nome: string; grupo_id: number; grupo_nome: string | null };

/** Erro de acesso: a mensagem vai para o usuário */
export class ErroAcesso extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

/**
 * Filiais em que o usuário pode entrar (sys_usuarios_empresas). Sem nenhuma: a empresa do próprio usuário
 * quando ela existe em sys_empresas (a 0 é a de demonstração); senão, a padrão do .env.
 */
async function filiaisDo(u: any): Promise<Filial[]> {
  const [lista]: any = await pool.query(
    `${SQL_FILIAL} JOIN sys_usuarios_empresas ue ON ue.empresa_id = e.id WHERE ue.usuario_id = ? AND COALESCE(e.ativo, 1) = 1 ORDER BY e.id`,
    [u.id],
  );
  if (lista.length) return lista;
  const [propria]: any = await pool.query(`${SQL_FILIAL} WHERE e.id = ?`, [u.empresa_id]);
  if (propria.length) return propria;
  const [padrao]: any = await pool.query(`${SQL_FILIAL} WHERE e.id = ?`, [EMPRESA_PADRAO]);
  return padrao;
}

/** Confere usuário e senha (grava a senha no primeiro acesso) e devolve o usuário e as filiais liberadas */
export async function autenticar(login: string, senha: string): Promise<{ u: any; filiais: Filial[] }> {
  if (!login) throw new ErroAcesso(400, 'Informe o seu usuário.');
  const [rows]: any = await pool.query(SQL_USUARIO, [login.toLowerCase()]);
  if (!rows.length) throw new ErroAcesso(401, `O usuário "${login}" não foi localizado ou está inativo.`);

  const u = rows[0];
  const gravada = String(u.senha_hash ?? '');
  if (!gravada.trim() || gravada.toUpperCase() === 'NULL') {
    // Senha em branco no banco = primeiro acesso: grava o que foi digitado em bcrypt
    if (senha.trim().length < 4) throw new ErroAcesso(401, 'Primeiro acesso: defina uma senha com pelo menos 4 caracteres.');
    await pool.query('UPDATE sys_usuarios SET senha_hash = ? WHERE id = ?', [bcrypt.hashSync(senha, 10), u.id]);
  } else {
    if (!senhaConfere(senha, gravada)) throw new ErroAcesso(401, 'Usuário/senha inválido(s).');
    // Senha em formato legado passa para bcrypt
    if (!ehBcrypt(gravada)) await pool.query('UPDATE sys_usuarios SET senha_hash = ? WHERE id = ?', [bcrypt.hashSync(senha, 10), u.id]).catch(() => {});
  }
  const filiais = await filiaisDo(u);
  if (!filiais.length) throw new ErroAcesso(403, 'Nenhuma empresa liberada para este usuário.');
  return { u, filiais };
}

/** Abre a sessão do PDV na filial escolhida (e no caixa deste computador, quando registrado) */
export async function abrirSessao(req: Request, res: Response, u: any, f: Filial, caixa?: { id: number; numero: number } | null, manter = false) {
  await pool.query('UPDATE sys_usuarios SET ultimo_acesso = NOW() WHERE id = ?', [u.id]).catch(() => {});
  const session = await getIronSession<SessionData>(req, res, manter ? sessaoMantida : sessionOptions);
  session.userId = Number(u.id);
  session.userName = String(u.nome || u.login);
  session.empresaId = Number(f.id);
  session.empresaNome = f.nome || `Empresa ${f.id}`;
  session.grupoId = Number(f.grupo_id);
  session.grupoNome = f.grupo_nome || `Grupo ${f.grupo_id}`;
  session.perfil = u.perfil || '';
  session.caixaId = caixa ? Number(caixa.id) : undefined;
  session.caixaNumero = caixa ? Number(caixa.numero) : undefined;
  session.banco = bancoAtual();
  session.isLoggedIn = true;
  await session.save();
  return session;
}

/**
 * UF do PAF-NFC-e que a filial segue (sys_empresas.paf_uf; null = não usa PAF). Cada estado tem os seus requisitos;
 * hoje só o de SC é atendido. Lida a cada chamada: a troca no Master vale na hora, sem novo login.
 */
export async function pafUf(empresaId: number): Promise<string | null> {
  const [[e]]: any = await pool.query('SELECT paf_uf FROM sys_empresas WHERE id = ?', [empresaId]).catch((err: any) => {
    // Antes do script extras/2026-11-29_sys_empresas_paf_uf.sql do erp-pdv: o PAF de SC continua ligado, como era
    if (err?.code === 'ER_BAD_FIELD_ERROR') return [[{ paf_uf: 'SC' }]];
    throw err;
  });
  return e?.paf_uf ? String(e.paf_uf).toUpperCase() : null;
}

/**
 * Cabeçalho do cupom na tela de venda: o emitente do erp-nfe (nfe_empresas, o mesmo do DANFE NFC-e), nas linhas do
 * danfe.ts de lá; em homologação, o aviso também. null = filial ainda não cadastrada como emitente.
 */
export async function cabecalhoCupom(empresaId: number): Promise<{ linhas: string[]; homologacao: boolean } | null> {
  const [[e]]: any = await pool.query('SELECT * FROM nfe_empresas WHERE id = ?', [empresaId]);
  if (!e) return null;
  const cnpj = String(e.cnpj ?? '').replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
  const d = String(e.fone ?? '').replace(/\D/g, '');
  const fone = d.length === 10 || d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : d;
  const { ambienteDe } = await import('./menuFiscal.js'); // dinâmico: o menuFiscal importa este arquivo
  return {
    linhas: [
      String(e.razao_social ?? ''),
      `CNPJ: ${cnpj}  IE: ${e.inscricao_estadual || ''}`,
      [`${e.logradouro || ''}, ${e.numero || ''}`, e.complemento, e.bairro].filter(Boolean).join(' - '),
      `${e.municipio || ''}/${e.uf || ''}${fone ? `  Fone: ${fone}` : ''}`,
    ],
    homologacao: (await ambienteDe(empresaId)) === 2,
  };
}

/** Filial de bar/restaurante (sys_empresas.paf_restaurante, script extras/2026-12-02_pdv_contas.sql do erp-pdv): mesas e comandas */
export async function ehRestaurante(empresaId: number): Promise<boolean> {
  const [[e]]: any = await pool.query('SELECT paf_restaurante FROM sys_empresas WHERE id = ?', [empresaId]).catch((err: any) => {
    if (err?.code === 'ER_BAD_FIELD_ERROR') return [[null]]; // antes do script: sem mesas
    throw err;
  });
  return Number(e?.paf_restaurante) === 1;
}
