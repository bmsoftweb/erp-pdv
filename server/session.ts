import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { getIronSession, type SessionOptions } from 'iron-session';
import { comBanco } from './banco.js';

export interface SessionData {
  userId?: number;
  userName?: string;
  /** Filial escolhida no login (sys_empresas.id) */
  empresaId?: number;
  empresaNome?: string;
  /** Grupo da filial (sys_grupos.id): os produtos são do grupo */
  grupoId?: number;
  grupoNome?: string;
  perfil?: string;
  /** Caixa deste computador (pdv_caixas), quando registrado */
  caixaId?: number;
  caixaNumero?: number;
  /** Banco do usuário (server/banco.ts) */
  banco?: string;
  isLoggedIn: boolean;
}

// Sem segredo no .env o app não sobe: um valor padrão no código permitiria forjar o cookie de sessão
const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) {
  throw new Error('SESSION_SECRET não definido (ou com menos de 32 caracteres) no .env.');
}

export const sessionOptions: SessionOptions = {
  password: secret,
  cookieName: 'bm_pdv_sessao',
  cookieOptions: {
    secure: true, // MUST be true for SameSite=None
    sameSite: 'none', // Required for cross-origin iframe (Master)
    httpOnly: true,
    path: '/',
  },
};

/** "Manter Conectado" no login: a sessão dura 30 dias (sem ele, o padrão do iron-session) */
export const sessaoMantida: SessionOptions = { ...sessionOptions, ttl: 30 * 24 * 60 * 60 };

/**
 * Senha lembrada no login (o navegador embutido não tem cofre de senhas): a senha cifrada aqui (AES-256-GCM, chave
 * derivada do SESSION_SECRET), presa ao login. O navegador guarda só isto, que só serve para entrar neste app.
 */
const CHAVE_LEMBRETE = crypto.createHash('sha256').update(`bmpdv-lembrete:${secret}`).digest();

export function cifrarLembrete(login: string, senha: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', CHAVE_LEMBRETE, iv);
  const dados = Buffer.concat([c.update(`lembrete:${login.trim().toLowerCase()}:${senha}`, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), dados]).toString('base64url');
}

/** A senha do lembrete, se ele for deste login; senão null */
export function abrirLembrete(login: string, lembrete: string): string | null {
  try {
    const b = Buffer.from(lembrete, 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', CHAVE_LEMBRETE, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const t = Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    const prefixo = `lembrete:${login.trim().toLowerCase()}:`;
    return t.startsWith(prefixo) ? t.slice(prefixo.length) : null;
  } catch {
    return null;
  }
}

/** Antes de tudo que consulta o banco: a requisição inteira roda no banco do usuário, que o login gravou na sessão */
export async function bancoDaSessao(req: Request, res: Response, next: NextFunction) {
  try {
    const s = await getIronSession<SessionData>(req, res, sessionOptions);
    comBanco(s.isLoggedIn ? s.banco : null, next);
  } catch (err) {
    next(err);
  }
}

/** Caixa (pdv_caixas) em que este computador foi registrado com o token */
export interface TerminalData {
  caixaId?: number;
  token?: string;
  /** Banco em que o caixa está cadastrado (server/banco.ts); sem ele, o padrão */
  banco?: string;
}

/**
 * Cookie do registro: lacrado com o mesmo segredo (o navegador não consegue forjar nem editar) e sem validade no lacre.
 * O navegador limita o cookie a ~400 dias; cada login renova. Limpar os dados do site no navegador apaga o registro.
 */
export const terminalOptions: SessionOptions = {
  password: secret,
  cookieName: 'bm_pdv_terminal',
  ttl: 0,
  cookieOptions: sessionOptions.cookieOptions,
};
