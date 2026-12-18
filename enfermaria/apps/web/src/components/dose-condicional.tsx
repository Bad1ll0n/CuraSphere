'use client';

import { useTranslations } from 'next-intl';
import { PARAMETROS_CONDICAO, textoCondicao, textoInfusao, textoInsulina, type AvaliacaoCondicoes, type CondicaoAvaliada, type CondicaoDose, type InfusaoIntermitente, type InsulinaPrescrita } from '@org/shared';

/** CLI-06: a diluição e as condições da dose; com avaliação, o último valor e se a dose se pode dar. */
export function DetalheDose({ infusao, condicoes, avaliacao, insulina }: {
  infusao?: InfusaoIntermitente | null; condicoes?: CondicaoDose[] | null; avaliacao?: AvaliacaoCondicoes | null; insulina?: InsulinaPrescrita | null;
}) {
  const t = useTranslations('administer');
  const lista: (CondicaoDose & Partial<CondicaoAvaliada>)[] = avaliacao?.condicoes ?? condicoes ?? [];
  if (!infusao && !lista.length && !insulina) return null;
  return (
    <div className="text-xs text-slate-600" style={{ marginTop: '2px' }}>
      {insulina && <div>{textoInsulina(insulina)}</div>}
      {infusao && <div>{textoInfusao(infusao)}</div>}
      {lista.map((c) => {
        const r = c.resultado ? c : null;
        const cor = !r ? 'text-slate-700' : r.resultado === 'cumprida' ? 'text-emerald-700' : r.resultado === 'impede' ? 'text-red-700' : 'text-amber-800';
        return (
          <div key={`${c.tipo}${c.parametro}${c.operador}`} className={`font-semibold ${cor}`}>
            {textoCondicao(c)}
            {r && <span className="font-normal"> — {r.medido == null || !r.medidoEm
              ? t('conditionNoValue')
              : t('conditionLast', {
                valor: `${r.medido.toString().replace('.', ',')} ${PARAMETROS_CONDICAO[c.parametro].unidade}`,
                hora: new Date(r.medidoEm).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }),
              })}</span>}
          </div>
        );
      })}
    </div>
  );
}
