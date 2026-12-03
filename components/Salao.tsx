import React, { useEffect, useId, useState } from 'react';
import { LayoutGrid, Pencil, Plus, Rows3, Trash2 } from 'lucide-react';
import { Janela, BOTAO_PRIMARIO, BOTAO_SECUNDARIO } from './Janela';
import { Toggle } from './Toggle';
import { NumberField } from './NumberField';
import { AvisoErro } from './AvisoErro';
import { INPUT_CLASS, LABEL_CLASS } from './campos';
import { api, normal } from './Mesas';
import { erroDe } from '@/lib/arquivos';

export interface MesaSalao { id: number; numero: string; nome: string; area: string; ativo: boolean }

const NOVA = { id: 0, numero: '', nome: '', area: '', ativo: true };
const TH = 'border border-stone-200 px-2 py-1.5';
const TD = 'border border-stone-200 px-2 py-1.5';

/** Área com sugestões das que já existem */
function CampoArea({ valor, mesas, onChange }: { valor: string; mesas: MesaSalao[]; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <>
      <input className={INPUT_CLASS} list={id} maxLength={30} placeholder="Ex.: Salão, Varanda" value={valor} onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)} />
      <datalist id={id}>{[...new Set(mesas.map((m) => m.area).filter(Boolean))].map((a) => <option key={a} value={a} />)}</datalist>
    </>
  );
}

/**
 * Mesas do salão (pdv_mesas): com mesa cadastrada, só abre mesa por número do cadastro (ativa); comanda é livre.
 * A área agrupa o mapa da tela de mesas.
 */
export function Salao({ onFechar, confirmar }: { onFechar: () => void; confirmar: (mensagem: string, titulo?: string) => Promise<boolean> }) {
  const [mesas, setMesas] = useState<MesaSalao[]>([]);
  const [edicao, setEdicao] = useState<typeof NOVA | null>(null);
  const [faixa, setFaixa] = useState<{ de: string; ate: string; area: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    api('/api/salao').then((d) => setMesas(d.mesas)).catch((e) => setErro(e.message));
  }, []);

  const enviar = async (fn: () => Promise<{ mesas: MesaSalao[] }>) => {
    setSalvando(true);
    try {
      setMesas((await fn()).mesas);
      setEdicao(null);
      setFaixa(null);
    } catch (e: any) {
      setErro(e?.message || String(e));
    } finally {
      setSalvando(false);
    }
  };

  const excluir = async (m: MesaSalao) => {
    if (!(await confirmar(`Excluir a mesa ${m.numero}${m.nome ? ` (${m.nome})` : ''} do cadastro?`, 'Exclusão de Mesa'))) return;
    await enviar(async () => {
      const r = await fetch(`/api/salao/${m.id}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(await erroDe(r));
      return r.json();
    });
  };

  const aviso = erro && <AvisoErro mensagem={erro} onFechar={() => setErro('')} />;

  if (edicao) return (
    <Janela
      key="edicao"
      titulo={edicao.id ? `Mesa ${edicao.numero}` : 'Nova mesa'}
      onFechar={() => setEdicao(null)}
      rodape={<>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={() => setEdicao(null)}>Voltar</button>
        <button type="button" className={BOTAO_PRIMARIO} disabled={salvando} onClick={() => {
          if (!edicao.id && !normal(edicao.numero)) return setErro('Informe o número da mesa.');
          void enviar(() => api('/api/salao', { ...edicao, numero: normal(edicao.numero) }));
        }}>Salvar</button>
      </>}
    >
      {aviso}
      <div className="space-y-4">
        <div className="w-40">
          <label className={LABEL_CLASS}>Número</label>
          <input
            autoFocus={!edicao.id} required disabled={!!edicao.id} maxLength={13} className={`${INPUT_CLASS} font-mono uppercase`} value={edicao.numero}
            title={edicao.id ? 'O número não muda: é o que fica nas contas da mesa' : 'Letras e dígitos, até 13'}
            onFocus={(e) => e.target.select()} onChange={(e) => setEdicao({ ...edicao, numero: e.target.value })}
          />
        </div>
        <div>
          <label className={LABEL_CLASS}>Nome (opcional)</label>
          <input autoFocus={!!edicao.id} className={INPUT_CLASS} maxLength={40} placeholder="Ex.: Janela, Varanda 3" value={edicao.nome} onFocus={(e) => e.target.select()} onChange={(e) => setEdicao({ ...edicao, nome: e.target.value })} />
        </div>
        <div>
          <label className={LABEL_CLASS}>Área (opcional)</label>
          <CampoArea valor={edicao.area} mesas={mesas} onChange={(area) => setEdicao({ ...edicao, area })} />
        </div>
        {!!edicao.id && <Toggle checked={edicao.ativo} onChange={(v) => setEdicao({ ...edicao, ativo: v })} label="Ativa" />}
      </div>
    </Janela>
  );

  if (faixa) return (
    <Janela
      key="faixa"
      titulo="Incluir várias mesas"
      onFechar={() => setFaixa(null)}
      rodape={<>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={() => setFaixa(null)}>Voltar</button>
        <button type="button" className={BOTAO_PRIMARIO} disabled={salvando} onClick={() => void enviar(() => api('/api/salao/faixa', { de: Number(faixa.de), ate: Number(faixa.ate), area: faixa.area }))}>Incluir</button>
      </>}
    >
      {aviso}
      <div className="space-y-4">
        <div className="flex gap-3">
          <div className="w-32">
            <label className={LABEL_CLASS}>Da mesa</label>
            <NumberField value={faixa.de} scale={0} required onChange={(de) => setFaixa({ ...faixa, de })} className={INPUT_CLASS} />
          </div>
          <div className="w-32">
            <label className={LABEL_CLASS}>Até a mesa</label>
            <NumberField value={faixa.ate} scale={0} required onChange={(ate) => setFaixa({ ...faixa, ate })} className={INPUT_CLASS} />
          </div>
        </div>
        <div>
          <label className={LABEL_CLASS}>Área (opcional)</label>
          <CampoArea valor={faixa.area} mesas={mesas} onChange={(area) => setFaixa({ ...faixa, area })} />
        </div>
        <p className="text-[11px] text-stone-400">Os números que já estão no cadastro ficam como estão.</p>
      </div>
    </Janela>
  );

  return (
    <Janela
      key="lista"
      titulo={<><LayoutGrid size={18} className="text-blue-600" /> Mesas do salão</>}
      largura="max-w-3xl"
      onFechar={onFechar}
      rodape={<>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={onFechar}>Fechar</button>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={() => setFaixa({ de: '', ate: '', area: '' })}><Rows3 size={16} /> Incluir várias</button>
        <button type="button" className={BOTAO_PRIMARIO} onClick={() => setEdicao({ ...NOVA })}><Plus size={16} /> Nova</button>
      </>}
    >
      {aviso}
      <table className="w-full text-sm border border-stone-200">
        <thead className="bg-stone-50 text-xs text-stone-500">
          <tr>
            <th className={`${TH} text-left`}>Número</th>
            <th className={`${TH} text-left`}>Nome</th>
            <th className={`${TH} text-left`}>Área</th>
            <th className={`${TH} text-center`}>Situação</th>
            <th className={`${TH} w-[72px]`}>Ações</th>
          </tr>
        </thead>
        <tbody>
          {mesas.map((m) => (
            <tr key={m.id} className={m.ativo ? '' : 'text-stone-400'}>
              <td className={`${TD} font-mono`}>{m.numero}</td>
              <td className={TD}>{m.nome}</td>
              <td className={TD}>{m.area}</td>
              <td className={`${TD} text-center`}>{m.ativo ? 'Ativa' : 'Inativa'}</td>
              <td className={`${TD} text-center whitespace-nowrap`}>
                <button type="button" title="Editar" onClick={() => setEdicao({ ...m })} className="p-1 text-stone-500 hover:text-blue-600 cursor-pointer"><Pencil size={15} /></button>
                <button type="button" title="Excluir" onClick={() => void excluir(m)} className="p-1 text-stone-500 hover:text-red-600 cursor-pointer"><Trash2 size={15} /></button>
              </td>
            </tr>
          ))}
          {!mesas.length && (
            <tr>
              <td colSpan={5} className="px-2 py-6 text-center text-stone-400">
                Nenhuma mesa cadastrada: qualquer número abre mesa. Cadastrando, só os números do cadastro abrem.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Janela>
  );
}
