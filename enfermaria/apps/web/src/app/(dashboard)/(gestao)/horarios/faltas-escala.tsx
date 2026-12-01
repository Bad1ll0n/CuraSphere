'use client';

import { useTranslations } from 'next-intl';

export interface Falta { data: string; tipo: string; motivo: string }

/** O que a geração não conseguiu cumprir: turnos abaixo dos mínimos ou sem a competência obrigatória. */
export function FaltasEscala({ servico: nome, lista }: { servico: string; lista: Falta[] }) {
  const t = useTranslations('staffing');
  const servico = nome || t('allServices');
  return (
    <div role="status" className={`rounded-xl text-sm ${lista.length ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-green-50 border border-green-200 text-green-800'}`} style={{ padding: '10px 14px', margin: '10px 0' }}>
      {lista.length ? t('gaps', { servico, n: lista.length }) : t('noGaps', { servico })}
      {lista.length > 0 && (
        <ul className="text-xs" style={{ marginTop: '4px' }}>
          {lista.slice(0, 12).map((f) => <li key={`${f.data}-${f.tipo}-${f.motivo}`}>{f.data} · {t(`shift.${f.tipo}`)} — {f.motivo}</li>)}
        </ul>
      )}
    </div>
  );
}
