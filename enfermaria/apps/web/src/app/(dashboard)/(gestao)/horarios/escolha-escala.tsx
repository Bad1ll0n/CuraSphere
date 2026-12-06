'use client';

import { useTranslations } from 'next-intl';

interface EscalaResumo { id: string; servico: string; turnos: unknown[] }

/** Que escala do mês ver: a geral ou a de um serviço. Sem geral, a opção leva ao ecrã para a criar. */
export function EscolhaEscala({ escalas, servico, onEscolher }: {
  escalas: EscalaResumo[]; servico: string; onEscolher: (servico: string) => void;
}) {
  const t = useTranslations('rosters');
  if (escalas.length === 0) return null;
  return (
    <select aria-label={t('choose')} value={servico} onChange={(e) => onEscolher(e.target.value)}
      className="bg-white border border-slate-200 rounded-xl text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30 shadow-sm"
      style={{ padding: '10px 14px' }}>
      {!escalas.some((e) => e.servico === '') && <option value="">{t('generalMissing')}</option>}
      {escalas.map((e) => (
        <option key={e.id} value={e.servico}>{t('option', { nome: e.servico || t('general'), n: e.turnos.length })}</option>
      ))}
    </select>
  );
}

/** Antes de criar uma escala: as que já existem no mês, para não pôr as mesmas pessoas em duas. */
export function AvisoSemEscala({ escalas }: { escalas: EscalaResumo[] }) {
  const t = useTranslations('rosters');
  if (escalas.length === 0) return <p className="text-slate-500 text-sm" style={{ marginBottom: '24px' }}>{t('none')}</p>;
  return (
    <p role="alert" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl text-center" style={{ padding: '12px 16px', marginBottom: '24px', maxWidth: '520px' }}>
      {t('others', { nomes: escalas.map((e) => e.servico || t('general')).join(', ') })}
    </p>
  );
}

/** Um calendário vazio não diz se não há turnos ou se algo falhou. */
export function SemTurnos() {
  const t = useTranslations('rosters');
  return <p role="status" className="text-sm text-slate-500" style={{ marginBottom: '20px' }}>{t('noShifts')}</p>;
}
