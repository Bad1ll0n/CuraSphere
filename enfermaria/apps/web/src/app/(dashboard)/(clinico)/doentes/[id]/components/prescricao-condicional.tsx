'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ACESSOS_PERFUSAO, MAX_CONDICOES, OPERADORES_CONDICAO, PARAMETROS_CONDICAO, PARAMETROS_CONDICAO_IDS, SOLUCOES_PERFUSAO, TIPOS_CONDICAO,
  type AcessoPerfusao, type OperadorCondicao, type ParametroCondicao, type TipoCondicao,
} from '@org/shared';
import { INFUSAO_NOVA, lerInfusaoForm, lerLinhas, linhaCondicaoNova, type FormInfusao, type LinhaCondicao } from '@/lib/dose-condicional';

const CAMPO = 'border border-slate-200 rounded-xl text-sm text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500';
const ROTULO = 'block text-xs font-semibold text-slate-500 uppercase tracking-wide';
const PAD = { padding: '8px 10px' };
const SINAIS: Record<OperadorCondicao, string> = { '>=': '≥', '>': '>', '<=': '≤', '<': '<' };

/** CLI-06: o estado da dose condicional e da perfusão curta, e o que se envia ao prescrever. */
export function useDoseExtra(podeInfusao: boolean) {
  const [linhas, setLinhas] = useState<LinhaCondicao[]>([]);
  const [form, setForm] = useState<FormInfusao | null>(null);
  const lida = podeInfusao && form ? lerInfusaoForm(form) : null;
  return {
    linhas, setLinhas, form, setForm, podeInfusao,
    invalida: !!lerLinhas(linhas).erro || (podeInfusao && !!form && !lida),
    limpar: () => { setLinhas([]); setForm(null); },
    corpo: (justificacaoLimite?: string) => ({
      ...(linhas.length ? { condicoes: lerLinhas(linhas).condicoes } : {}),
      ...(lida ? { infusao: { ...lida.infusao, ...(justificacaoLimite ? { justificacaoLimite } : {}) } } : {}),
    }),
  };
}

export function CamposDoseExtra({ extra, sos }: { extra: ReturnType<typeof useDoseExtra>; sos: boolean }) {
  return (
    <>
      {extra.podeInfusao && <CamposInfusao form={extra.form} onForm={extra.setForm} />}
      <CamposCondicoes linhas={extra.linhas} onLinhas={extra.setLinhas} sos={sos} />
    </>
  );
}

/** QA-08: em SOS, o intervalo mínimo (obrigatório) e o máximo de tomas em 24 h. */
export function CamposSOS({ intervalo, onIntervalo, maxDia, onMaxDia }: {
  intervalo: string; onIntervalo: (v: string) => void; maxDia: string; onMaxDia: (v: string) => void;
}) {
  const t = useTranslations('prescricao');
  return (
    <div className="grid grid-cols-2 gap-3" style={{ marginBottom: '16px' }}>
      <div>
        <label htmlFor="sos-intervalo" className={ROTULO} style={{ marginBottom: '6px' }}>{t('prnInterval')} *</label>
        <input id="sos-intervalo" type="number" min={1} max={72} value={intervalo} onChange={(e) => onIntervalo(e.target.value)} className={`${CAMPO} w-full`} style={{ padding: '10px 14px' }} />
      </div>
      <div>
        <label htmlFor="sos-max" className={ROTULO} style={{ marginBottom: '6px' }}>{t('prnMax')}</label>
        <input id="sos-max" type="number" min={1} max={24} value={maxDia} onChange={(e) => onMaxDia(e.target.value)} placeholder={t('optional')} className={`${CAMPO} w-full`} style={{ padding: '10px 14px' }} />
      </div>
    </div>
  );
}

/** CLI-06: "dar se" / "não dar se" um sinal vital. O servidor compara com a última medição no ato. */
function CamposCondicoes({ linhas, onLinhas, sos }: { linhas: LinhaCondicao[]; onLinhas: (l: LinhaCondicao[]) => void; sos: boolean }) {
  const t = useTranslations('prescricao');
  const mudar = (i: number, d: Partial<LinhaCondicao>) => onLinhas(linhas.map((l, j) => (j === i ? { ...l, ...d } : l)));
  const { erro } = lerLinhas(linhas);
  return (
    <fieldset style={{ marginBottom: '16px' }}>
      <legend className={ROTULO} style={{ marginBottom: '6px' }}>{t('conditions')}</legend>
      <div className="flex flex-col gap-2">
        {linhas.map((l, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select aria-label={t('conditionType')} value={l.tipo} onChange={(e) => mudar(i, { tipo: e.target.value as TipoCondicao })} className={CAMPO} style={PAD}>
              {TIPOS_CONDICAO.map((x) => <option key={x} value={x}>{t(`conditionKind.${x}`)}</option>)}
            </select>
            <select aria-label={t('conditionParameter')} value={l.parametro} onChange={(e) => mudar(i, { parametro: e.target.value as ParametroCondicao })} className={CAMPO} style={PAD}>
              {PARAMETROS_CONDICAO_IDS.map((x) => <option key={x} value={x}>{PARAMETROS_CONDICAO[x].nome}</option>)}
            </select>
            <select aria-label={t('conditionOperator')} value={l.operador} onChange={(e) => mudar(i, { operador: e.target.value as OperadorCondicao })} className={CAMPO} style={PAD}>
              {OPERADORES_CONDICAO.map((x) => <option key={x} value={x}>{SINAIS[x]}</option>)}
            </select>
            <input aria-label={t('conditionValue')} inputMode="decimal" value={l.valor} onChange={(e) => mudar(i, { valor: e.target.value.replace(/[^0-9.,]/g, '') })}
              className={CAMPO} style={{ ...PAD, width: '72px' }} />
            <span className="text-xs text-slate-500">{PARAMETROS_CONDICAO[l.parametro].unidade}</span>
            <button type="button" onClick={() => onLinhas(linhas.filter((_, j) => j !== i))} className="text-xs font-semibold text-red-700" style={PAD}>{t('conditionRemove')}</button>
          </div>
        ))}
      </div>
      {linhas.length < MAX_CONDICOES && (
        <button type="button" onClick={() => onLinhas([...linhas, linhaCondicaoNova(sos)])} className="text-xs font-semibold text-blue-700" style={{ padding: '6px 0' }}>{t('conditionAdd')}</button>
      )}
      {linhas.length > 0 && <p className={`text-xs ${erro ? 'text-red-600' : 'text-slate-500'}`}>{erro ?? t('conditionHint')}</p>}
    </fieldset>
  );
}

/** CLI-06: toma IV diluída, a correr em minutos. O ritmo aparece antes de prescrever. */
function CamposInfusao({ form, onForm }: { form: FormInfusao | null; onForm: (f: FormInfusao | null) => void }) {
  const t = useTranslations('prescricao');
  const lida = form ? lerInfusaoForm(form) : null;
  return (
    <fieldset style={{ marginBottom: '16px' }}>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={!!form} onChange={(e) => onForm(e.target.checked ? INFUSAO_NOVA : null)} />
        {t('infusion')}
      </label>
      {form && (
        <>
          <div className="grid grid-cols-2 gap-3" style={{ marginTop: '8px' }}>
            <label className={ROTULO}>{t('infusionFluid')}
              <select value={form.solucao} onChange={(e) => onForm({ ...form, solucao: e.target.value })} className={`${CAMPO} w-full normal-case font-normal`} style={PAD}>
                {SOLUCOES_PERFUSAO.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
            <label className={ROTULO}>{t('infusionAccess')}
              <select value={form.acesso} onChange={(e) => onForm({ ...form, acesso: e.target.value as AcessoPerfusao })} className={`${CAMPO} w-full normal-case font-normal`} style={PAD}>
                {ACESSOS_PERFUSAO.map((x) => <option key={x} value={x}>{t(`access.${x}`)}</option>)}
              </select>
            </label>
            <label className={ROTULO}>{t('infusionVolume')}
              <input type="number" min={10} max={1000} value={form.volume} onChange={(e) => onForm({ ...form, volume: e.target.value })} className={`${CAMPO} w-full`} style={PAD} />
            </label>
            <label className={ROTULO}>{t('infusionTime')}
              <input type="number" min={5} max={480} value={form.duracao} onChange={(e) => onForm({ ...form, duracao: e.target.value })} className={`${CAMPO} w-full`} style={PAD} />
            </label>
          </div>
          <p className={`text-xs ${lida ? 'text-slate-600' : 'text-red-600'}`} style={{ marginTop: '6px' }}>
            {lida ? t('infusionRate', { ritmo: lida.ritmoMlH.toString().replace('.', ',') }) : t('infusionInvalid')}
          </p>
        </>
      )}
    </fieldset>
  );
}
