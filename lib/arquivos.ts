/** Lê o erro JSON de uma resposta da API (ou o status) */
export async function erroDe(r: Response): Promise<string> {
  const d = await r.json().catch(() => ({}));
  return d?.error || `Erro ${r.status}`;
}

/** Baixa o corpo da resposta como arquivo, com o nome que o servidor mandou */
export async function baixar(r: Response, nomePadrao: string) {
  if (!r.ok) throw new Error(await erroDe(r));
  const nome = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || nomePadrao;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Manda para a impressora pelo print() de um iframe escondido (`src` = endereço, ou `html` pronto). Com o Chrome do
 * caixa aberto com --kiosk-printing, sai direto na impressora padrão do Windows, sem a janela de impressão.
 */
export function imprimirNoFrame(conteudo: { src: string } | { html: string }): Promise<void> {
  return new Promise((ok) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0';
    f.onload = () => {
      f.contentWindow?.print();
      setTimeout(() => f.remove(), 60_000);
      ok();
    };
    if ('src' in conteudo) f.src = conteudo.src;
    else f.srcdoc = conteudo.html;
    document.body.appendChild(f);
  });
}

/** BMsoft - Agente PDV: agente instalado no caixa (agente/, baixado pelo menu Mais) que imprime sem a janela do navegador */
export const AGENTE_IMPRESSAO = '/agente/AgentePDV.exe';

/**
 * Manda ao agente (PDF do DANFE ou texto do comprovante). false = sem agente, site não liberado nele, impressora
 * com erro ou DANFE em folha A4: quem chamou imprime pelo navegador.
 */
export async function peloAgente(corpo: Blob, tipo: 'application/pdf' | 'text/plain; charset=utf-8' | 'application/octet-stream'): Promise<boolean> {
  try {
    const r = await fetch('http://127.0.0.1:17890/imprimir', { method: 'POST', headers: { 'Content-Type': tipo }, body: corpo });
    if (!r.ok && r.status !== 415) console.warn('BMsoft - Agente PDV:', await erroDe(r));
    return r.ok;
  } catch {
    return false; // agente não instalado ou fechado
  }
}

/** Relatório em texto (40 colunas) pelo agente; sem ele, pelo navegador */
export async function imprimirTexto(texto: string) {
  if (await peloAgente(new Blob([texto]), 'text/plain; charset=utf-8')) return;
  const esc = texto.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  await imprimirNoFrame({ html: `<style>@page{margin:4mm}pre{font:12px monospace;margin:0}</style><pre>${esc}</pre>` });
}

/** Gaveta de dinheiro pelo agente (só abre se estiver ligada nele); sem agente, nada acontece */
export function abrirGaveta() {
  fetch('http://127.0.0.1:17890/gaveta', { method: 'POST' }).catch(() => {});
}

/** Agente no modo ESC/POS: largura da bobina em pontos (576 = 80 mm, 384 = 58 mm); null = driver ou sem agente */
async function larguraEscpos(): Promise<number | null> {
  try {
    const s = await (await fetch('http://127.0.0.1:17890/status', { signal: AbortSignal.timeout(1500) })).json();
    return s?.modo === 'escpos' ? Number(s.largura) || 576 : null;
  } catch {
    return null;
  }
}

/** DANFE (NFC-e ou NF-e) gerado pelo erp-nfe, direto para a impressora */
export async function imprimirDanfe(chave: string, via?: 'estabelecimento') {
  const corpo = (extra = {}) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chave, ...(via && { via }), ...extra }),
  });
  // Térmica em ESC/POS: comandos prontos (letras e QR-Code da impressora); falhou (NF-e em folha etc.), vai o PDF
  const largura = await larguraEscpos();
  if (largura) {
    const e = await fetch('/api/nfce/danfe', corpo({ formato: 'escpos', largura })).catch(() => null);
    // erp-nfe sem o ESC/POS devolve o PDF: não manda PDF cru para a térmica
    const comandos = e?.ok && e.headers.get('Content-Type')?.startsWith('application/octet-stream');
    if (comandos && (await peloAgente(await e.blob(), 'application/octet-stream'))) return;
  }
  const r = await fetch('/api/nfce/danfe', corpo());
  if (!r.ok) throw new Error(await erroDe(r));
  const pdf = await r.blob();
  if (await peloAgente(pdf, 'application/pdf')) return;
  const url = URL.createObjectURL(pdf);
  await imprimirNoFrame({ src: url });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** NFC-e emitida em contingência offline: tpEmis 9 no 35º dígito da chave */
export const emContingencia = (chave?: string | null, situacao?: string) => situacao === 'contingencia' || chave?.[34] === '9';

/** Chaves com a pergunta de reimpressão na tela: a próxima rodada da fila não pergunta de novo */
const emPergunta = new Set<string>();

/**
 * Contingências regeradas que a SEFAZ autorizou (Anexo 11, art. 104, § 4º, III): o DANFE entregue tinha outra
 * chave, então pergunta e reimprime o da nota autorizada. O erp-nfe devolve as mesmas até o aviso de reimpressas
 * (/api/nfce/reimpresso): recusada a pergunta, ela volta na próxima rodada.
 */
export async function reimprimirAutorizadas(autorizadas: { chave: string; referencia?: string }[] | undefined, confirmar: (m: string, titulo?: string) => Promise<boolean>) {
  const novas = (autorizadas ?? []).filter((a) => a?.chave && !emPergunta.has(a.chave));
  if (!novas.length) return;
  novas.forEach((a) => emPergunta.add(a.chave));
  try {
    const n = novas.length;
    if (!(await confirmar(`Reimprimir o DANFE ${n > 1 ? `das ${n} NFC-e regeradas que a SEFAZ autorizou` : 'da NFC-e regerada que a SEFAZ autorizou'}? Entregue ao cliente.`, 'Reimpressão do DANFE'))) return;
    for (const a of novas) await imprimirDanfe(a.chave);
    const r = await fetch('/api/nfce/reimpresso', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chaves: novas.map((a) => a.chave) }),
    });
    if (!r.ok) throw new Error(`DANFE reimpresso, mas o aviso ao erp-nfe falhou (a pergunta volta): ${await erroDe(r)}`);
  } finally {
    novas.forEach((a) => emPergunta.delete(a.chave));
  }
}
