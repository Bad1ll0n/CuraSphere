'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { MOMENTOS_GLICEMIA, classificarGlicemia, HIPERGLICEMIA_GRAVE } from '@org/shared';
import { Badge, Button } from '@/components/ui';
import { useToast } from '@/components/toast';
import { useGlicemias, useRegistarGlicemia } from '@/lib/hooks/use-glicemias';

interface Props {
  doenteId: string;
  utilizador: { id: string; role: string; nome?: string } | null;
}

const TOM = { hipoglicemia_grave: 'danger', hipoglicemia: 'danger', normal: 'success', hiperglicemia: 'warning', hiperglicemia_grave: 'danger' } as const;

/**
 * CLI-02 (revisão da equipa, 14/12) — glicemia capilar na ficha: registo à cabeceira (valor,
 * momento, cetonemia quando > 300) e tendência dos últimos 7 dias. Uma hipoglicemia mostra logo o
 * protocolo 15/15; a reavaliação aos 15 min fica como tarefa e o alerta vai à equipa.
 */
export function GlicemiasPanel({ doenteId, utilizador }: Props) {
  const t = useTranslations('glycemia');
  const toast = useToast();
  const { data: glicemias = [], isLoading } = useGlicemias(doenteId);
  const registar = useRegistarGlicemia();
  const [valor, setValor] = useState('');
  const [momento, setMomento] = useState<string>('pre_almoco');
  const [cetonemia, setCetonemia] = useState('');
  const [protocolo, setProtocolo] = useState<string[] | null>(null);
  const podeRegistar = ['enfermeiro', 'medico'].includes(utilizador?.role ?? '');
  const n = Number(valor);

  const submeter = async () => {
    if (!(n >= 10 && n <= 700)) return;
    try {
      const r = await registar.mutateAsync({
        doenteId, valor: Math.round(n), momento,
        ...(cetonemia ? { cetonemia: Number(cetonemia.replace(',', '.')) } : {}),
      });
      setValor(''); setCetonemia('');
      setProtocolo(r.protocolo ?? null);
      if (r.alerta?.tipo === 'hipoglicemia') toast.error(t('hypoAlert', { valor: r.glicemia.valor }));
      else if (r.alerta) toast.warning(t('hyperAlert', { valor: r.glicemia.valor }));
      else toast.success(t('saved'));
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t('saveError'));
    }
  };

  return (
    <section className="card" aria-labelledby="titulo-glicemias">
      <div className="flex items-center justify-between" style={{ marginBottom: 8 }}>
        <h3 id="titulo-glicemias" className="text-sm font-bold text-slate-800">{t('title')}</h3>
        <span className="text-xs text-slate-500">{t('lastDays', { dias: 7 })}</span>
      </div>

      {protocolo && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 text-red-900 text-sm" style={{ padding: '10px 12px', marginBottom: 10 }}>
          <strong>{t('protocolTitle')}</strong>
          <ol className="list-decimal" style={{ paddingLeft: 18, marginTop: 4 }}>
            {protocolo.map((p) => <li key={p}>{p}</li>)}
          </ol>
          <Button variant="secondary" size="sm" onClick={() => setProtocolo(null)} style={{ marginTop: 6 }}>{t('protocolClose')}</Button>
        </div>
      )}

      {podeRegistar && (
        <div className="flex flex-wrap items-end gap-2" style={{ marginBottom: 10 }}>
          <label className="text-xs text-slate-600 flex flex-col">
            {t('value')}
            <input type="number" inputMode="numeric" min={10} max={700} value={valor} onChange={(e) => setValor(e.target.value)}
              className="border border-slate-300 rounded-md text-sm" style={{ padding: '6px 8px', width: 110 }} />
          </label>
          <label className="text-xs text-slate-600 flex flex-col">
            {t('moment')}
            <select value={momento} onChange={(e) => setMomento(e.target.value)} className="border border-slate-300 rounded-md text-sm" style={{ padding: '6px 8px' }}>
              {MOMENTOS_GLICEMIA.map((m) => <option key={m} value={m}>{t(`moments.${m}`)}</option>)}
            </select>
          </label>
          {n > HIPERGLICEMIA_GRAVE && (
            <label className="text-xs text-slate-600 flex flex-col">
              {t('ketones')}
              <input type="number" step="0.1" min={0} max={15} value={cetonemia} onChange={(e) => setCetonemia(e.target.value)}
                className="border border-slate-300 rounded-md text-sm" style={{ padding: '6px 8px', width: 110 }} />
            </label>
          )}
          <Button size="sm" onClick={submeter} loading={registar.isPending} disabled={!(n >= 10 && n <= 700)}>{t('register')}</Button>
        </div>
      )}

      {isLoading ? (
        <p className="text-xs text-slate-500">{t('loading')}</p>
      ) : glicemias.length === 0 ? (
        <p className="text-xs text-slate-500">{t('empty')}</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="py-1">{t('when')}</th><th>{t('moment')}</th><th className="text-right">{t('valueShort')}</th><th className="text-right">{t('ketonesShort')}</th>
            </tr>
          </thead>
          <tbody>
            {glicemias.map((g) => {
              const c = classificarGlicemia(g.valor);
              return (
                <tr key={g.id} className="border-t border-slate-100">
                  <td className="py-1 text-xs text-slate-600">{new Date(g.medidoEm).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="text-xs">{t(`moments.${g.momento}`)}</td>
                  <td className="text-right"><Badge tone={TOM[c]}>{g.valor}</Badge></td>
                  <td className="text-right text-xs">{g.cetonemia ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
