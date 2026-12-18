'use client';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  FREQUENCIA_DEITAR, FREQUENCIA_REFEICOES, REGIMES_INSULINA, UNIDADES_DOSE, eInsulina, lerEsquemaTexto, regimeHabitual, validarEsquemaInsulina,
  type EsquemaInsulina, type RegimeInsulina,
} from '@org/shared';

const ROTULO = 'block text-xs font-semibold text-slate-500 uppercase tracking-wide';
const CAMPO = 'w-full border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500';

/** UX-17: dose em valor + unidade de lista fechada (a mesma que a API e o CHECK da BD aceitam). */
export function CampoDoseEstruturada({ valor, onValor, unidade, onUnidade }: {
  valor: string; onValor: (v: string) => void; unidade: string; onUnidade: (u: string) => void;
}) {
  const t = useTranslations('prescricao');
  return (
    <>
      <label htmlFor="fmedicaca-1" className={ROTULO} style={{ marginBottom: '8px' }}>{t('dose')} *</label>
      <div className="flex gap-2">
        <input id="fmedicaca-1" type="text" inputMode="decimal" value={valor} onChange={(e) => onValor(e.target.value.replace(/[^0-9.,]/g, ''))}
          placeholder="500" aria-describedby="fmedicaca-1-ajuda" className={CAMPO} style={{ padding: '10px 14px' }} />
        <select aria-label={t('unit')} value={unidade} onChange={(e) => onUnidade(e.target.value)}
          className="border border-slate-200 rounded-xl text-sm text-slate-800 bg-white" style={{ padding: '10px 8px' }}>
          {UNIDADES_DOSE.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>
      <p id="fmedicaca-1-ajuda" className="text-xs text-slate-500" style={{ marginTop: '4px' }}>{t('doseHint')}</p>
    </>
  );
}

/** UX-17: para que é e por quanto tempo (sem duração = até nova ordem). */
export function CamposIndicacaoDuracao({ indicacao, onIndicacao, duracao, onDuracao }: {
  indicacao: string; onIndicacao: (v: string) => void; duracao: string; onDuracao: (v: string) => void;
}) {
  const t = useTranslations('prescricao');
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label htmlFor="fmed-indicacao" className={ROTULO} style={{ marginBottom: '8px' }}>{t('indication')}</label>
        <input id="fmed-indicacao" type="text" maxLength={300} value={indicacao} onChange={(e) => onIndicacao(e.target.value)}
          placeholder={t('indicationPlaceholder')} className={CAMPO} style={{ padding: '10px 14px' }} />
      </div>
      <div>
        <label htmlFor="fmed-duracao" className={ROTULO} style={{ marginBottom: '8px' }}>{t('duration')}</label>
        <input id="fmed-duracao" type="number" min={1} max={365} value={duracao} onChange={(e) => onDuracao(e.target.value)}
          placeholder={t('durationPlaceholder')} className={CAMPO} style={{ padding: '10px 14px' }} />
      </div>
    </div>
  );
}

/** UX-17: na lista ativa, para que é e até quando. */
export function IndicacaoEFim({ indicacao, dataFimPrevista }: { indicacao?: string | null; dataFimPrevista?: string | null }) {
  const t = useTranslations('prescricao');
  if (!indicacao && !dataFimPrevista) return null;
  const partes = [
    indicacao ? t('forIndication', { indicacao }) : null,
    dataFimPrevista ? t('until', { data: new Date(dataFimPrevista).toLocaleDateString('pt-PT') }) : null,
  ].filter(Boolean);
  return <p className="text-xs text-slate-500" style={{ marginTop: '2px' }}>{partes.join(' · ')}</p>;
}

export interface CorpoInsulina { regimeInsulina: RegimeInsulina; esquemaInsulina?: EsquemaInsulina }
/** Na correção, a dose sai do esquema: não há unidades a escrever. */
export const doseVemDoEsquema = (i: CorpoInsulina | null): boolean => i?.regimeInsulina === 'correcao' && !!i.esquemaInsulina;

/**
 * CLI-02 — insulina: basal (dose fixa), prandial (por refeição, com correção opcional) ou só
 * correção. O esquema escreve-se "150-199:2; 200-249:4". Ao escolher o regime, `onDefinir` acerta
 * a via, a unidade e a frequência. Só aparece para insulinas.
 */
export function CampoInsulina({ nome, onInsulina, onDefinir }: {
  nome: string; onInsulina: (i: CorpoInsulina | null) => void; onDefinir: (d: { via: string; unidade: string; frequencia?: string }) => void;
}) {
  const tg = useTranslations('glycemia');
  const [texto, setTexto] = useState('');
  const [regime, setRegime] = useState<RegimeInsulina | ''>('');
  const insulina = eInsulina(nome);
  const habitual = regimeHabitual(nome);
  const comEsquema = regime === 'prandial' || regime === 'correcao';
  const esquema = comEsquema && texto.trim() ? lerEsquemaTexto(texto) : null;
  const erros = comEsquema && texto.trim() ? (esquema ? validarEsquemaInsulina(esquema) : [tg('schemeFormat')]) : [];
  const corpo: CorpoInsulina | null = insulina && regime ? { regimeInsulina: regime, ...(esquema && !erros.length ? { esquemaInsulina: esquema } : {}) } : null;
  const escolher = (r: RegimeInsulina | '') => {
    setRegime(r);
    if (r) onDefinir({ via: 'sc', unidade: 'UI', frequencia: r === 'basal' ? FREQUENCIA_DEITAR : FREQUENCIA_REFEICOES });
  };
  useEffect(() => { escolher(habitual ?? ''); }, [habitual]);
  useEffect(() => { onInsulina(corpo); }, [JSON.stringify(corpo), onInsulina]);
  if (!insulina) return null;
  return (
    <div style={{ marginTop: '10px' }}>
      <label htmlFor="fmed-regime" className={ROTULO} style={{ marginBottom: '8px' }}>{tg('regimeLabel')}</label>
      <select id="fmed-regime" value={regime} onChange={(e) => escolher(e.target.value as RegimeInsulina | '')} aria-describedby="fmed-regime-ajuda"
        className={`${CAMPO} bg-white`} style={{ padding: '10px 14px' }}>
        <option value="">{tg('regime.nenhum')}</option>
        {REGIMES_INSULINA.map((r) => <option key={r} value={r}>{tg(`regime.${r}`)}</option>)}
      </select>
      {regime && <p id="fmed-regime-ajuda" className="text-xs text-slate-500" style={{ marginTop: '4px' }}>{tg(`regimeHint.${regime}`)}</p>}
      {comEsquema && (
        <>
          <label htmlFor="fmed-esquema" className={ROTULO} style={{ margin: '10px 0 8px' }}>{tg('schemeLabel')}{regime === 'correcao' && ' *'}</label>
          <textarea id="fmed-esquema" rows={2} value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder="150-199:2; 200-249:4; 250-299:6" aria-describedby="fmed-esquema-ajuda" className={CAMPO} style={{ padding: '8px 12px' }} />
          <p id="fmed-esquema-ajuda" className="text-xs text-slate-500" style={{ marginTop: '4px' }}>
            {erros.length ? <span className="text-red-600">{erros.join('; ')}</span> : tg('schemeHint')}
          </p>
        </>
      )}
    </div>
  );
}
