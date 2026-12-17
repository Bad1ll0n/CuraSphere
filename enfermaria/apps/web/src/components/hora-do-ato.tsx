'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ATRASO_COM_MOTIVO_MIN, MAX_ATRASO_ATO_MIN, estadoHoraDoAto, minutosAtras, paraInputLocal, type HoraDoAto,
} from '@/lib/hora-do-ato';

export * from '@/lib/hora-do-ato';

/**
 * UX-09 — chip "Hora do ato: agora ▾". Abre "há 15 / 30 / 60 min / outra"; acima de 1 h pede o
 * motivo. Usado no diálogo de administração e no registo de sinais vitais.
 */
export function HoraDoAtoCampo({ valor, onChange }: { valor: HoraDoAto; onChange: (h: HoraDoAto) => void }) {
  const t = useTranslations('actTime');
  const [aberto, setAberto] = useState(false);
  const agora = new Date();
  const min = minutosAtras(valor, agora);
  const estado = estadoHoraDoAto(valor, agora);
  const hora = valor.em?.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  const escolher = (minutos: number | null) => {
    onChange({ em: minutos == null ? null : new Date(Date.now() - minutos * 60_000), motivo: valor.motivo });
    setAberto(false);
  };

  return (
    <div className="flex flex-col gap-1.5 text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{t('label')}</span>
        <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}
          className={`rounded-full border font-semibold ${valor.em ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-slate-50 border-slate-200'}`}
          style={{ padding: '3px 10px', minHeight: '28px' }}>
          {valor.em ? t('at', { hora: hora ?? '', min }) : t('now')} ▾
        </button>
      </div>
      {aberto && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('label')}>
          <button type="button" onClick={() => escolher(null)} className="rounded border border-slate-200 bg-white" style={{ padding: '4px 8px' }}>{t('now')}</button>
          {[15, 30, 60].map((m) => (
            <button key={m} type="button" onClick={() => escolher(m)} className="rounded border border-slate-200 bg-white" style={{ padding: '4px 8px' }}>
              {t('ago', { min: m })}
            </button>
          ))}
          <input type="datetime-local" aria-label={t('other')}
            min={paraInputLocal(new Date(Date.now() - MAX_ATRASO_ATO_MIN * 60_000))} max={paraInputLocal(new Date())}
            value={valor.em ? paraInputLocal(valor.em) : ''}
            onChange={(e) => { if (e.target.value) onChange({ em: new Date(e.target.value), motivo: valor.motivo }); }}
            className="rounded border border-slate-200" style={{ padding: '3px 6px' }} />
        </div>
      )}
      {min > ATRASO_COM_MOTIVO_MIN && estado !== 'antiga' && (
        <input value={valor.motivo} onChange={(e) => onChange({ ...valor, motivo: e.target.value })} maxLength={200}
          placeholder={t('reasonPlaceholder')} aria-label={t('reasonLabel')}
          className={`rounded border text-xs ${estado === 'precisa-motivo' ? 'border-amber-400' : 'border-slate-200'}`} style={{ padding: '6px 8px' }} />
      )}
      {estado === 'antiga' && <p role="alert" className="text-red-700">{t('tooOld', { h: MAX_ATRASO_ATO_MIN / 60 })}</p>}
      {estado === 'futuro' && <p role="alert" className="text-red-700">{t('future')}</p>}
    </div>
  );
}
