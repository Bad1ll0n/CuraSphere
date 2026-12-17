'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { PONTOS_VIGILANCIA_CONTENCAO, TIPOS_CONTENCAO, VALIDADE_MAXIMA_CONTENCAO_H, type TipoContencao } from '@org/shared';
import { Badge, Button } from '@/components/ui';
import { useToast } from '@/components/toast';
import { pedirTexto } from '@/components/motivo-remocao';
import { useAcoesContencao, useContencoes, type Contencao } from '@/lib/hooks/use-contencao';

interface Props { doenteId: string; utilizador: { id: string; role: string } | null }

const quando = (d: string) => new Date(d).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const msgErro = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
type Ponto = (typeof PONTOS_VIGILANCIA_CONTENCAO)[number];

/**
 * CLI-08 (revisão da equipa, 14/12) — contenção física ou química. Prescrição médica com motivo e
 * validade (máx. 24 h) e informação à família; vigilância de enfermagem (circulação, pele,
 * hidratação, eliminação) de 1/1 h a 4/4 h, que aparece como tarefa no turno; renovação só com
 * reavaliação médica; expirada sem reavaliação = vermelho aqui e na faixa de identificação.
 */
export function ContencaoPanel({ doenteId, utilizador }: Props) {
  const t = useTranslations('restraint');
  const toast = useToast();
  const { data: lista = [], isLoading, isError } = useContencoes(doenteId);
  const acoes = useAcoesContencao(doenteId);
  const papel = utilizador?.role ?? '';
  const eMedico = papel === 'medico';
  const podeVigiar = ['enfermeiro', 'medico'].includes(papel);
  const ativa = lista.find((c) => c.estado !== 'terminada');
  const anteriores = lista.filter((c) => c.estado === 'terminada').slice(0, 5);

  const correr = async (p: Promise<unknown>, ok: string) => {
    try { await p; toast.success(ok); return true; } catch (e) { toast.error(msgErro(e) ?? t('error')); return false; }
  };

  if (isLoading) return <div className="rounded-2xl bg-slate-100 animate-pulse" style={{ height: '64px', marginTop: '20px' }} aria-busy="true" />;
  if (isError) return <p role="alert" className="text-sm text-red-700" style={{ marginTop: '20px' }}>{t('loadError')}</p>;

  return (
    <section aria-labelledby="titulo-contencao" className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px', marginTop: '20px' }}>
      <h2 id="titulo-contencao" className="text-base font-bold text-slate-900" style={{ marginBottom: '12px' }}>{t('title')}</h2>
      {ativa ? (
        <Ativa c={ativa} t={t} eMedico={eMedico} podeVigiar={podeVigiar}
          onVigiar={(v) => correr(acoes.vigilancia.mutateAsync({ id: ativa.id, ...v }), t('checked'))}
          onRenovar={async () => {
            const motivo = await pedirTexto({ titulo: t('renewTitle'), descricao: t('renewBody', { h: VALIDADE_MAXIMA_CONTENCAO_H }), rotulo: t('reassessment'), botao: t('renew') });
            if (motivo) void correr(acoes.renovar.mutateAsync({ id: ativa.id, duracaoHoras: VALIDADE_MAXIMA_CONTENCAO_H, motivo }), t('renewed'));
          }}
          onTerminar={async () => {
            const motivo = await pedirTexto({ titulo: t('endTitle'), descricao: t('endBody'), rotulo: t('reason'), botao: t('end'), minimo: 3 });
            if (motivo) void correr(acoes.terminar.mutateAsync({ id: ativa.id, motivo }), t('ended'));
          }} />
      ) : eMedico ? (
        <Prescrever t={t} aGravar={acoes.prescrever.isPending}
          onPrescrever={(c) => correr(acoes.prescrever.mutateAsync(c), t('prescribed'))} />
      ) : <p className="text-sm text-slate-500">{t('none')}</p>}

      {anteriores.length > 0 && (
        <ul className="text-xs text-slate-500 flex flex-col gap-0.5" style={{ marginTop: '12px' }}>
          {anteriores.map((c) => (
            <li key={c.id}>{t('past', { tipo: t(`type.${c.tipo}`), dispositivo: c.dispositivo, inicio: quando(c.iniciadaEm), fim: c.terminadaEm ? quando(c.terminadaEm) : '—' })}{c.motivoFim ? ` · ${c.motivoFim}` : ''}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Ativa({ c, t, eMedico, podeVigiar, onVigiar, onRenovar, onTerminar }: {
  c: Contencao; t: ReturnType<typeof useTranslations>; eMedico: boolean; podeVigiar: boolean;
  onVigiar: (v: { circulacaoOk: boolean; peleOk: boolean; hidratacaoOk: boolean; eliminacaoOk: boolean; observacoes?: string }) => Promise<boolean>;
  onRenovar: () => void; onTerminar: () => void;
}) {
  const [pontos, setPontos] = useState<Record<Ponto, boolean>>({ circulacao: false, pele: false, hidratacao: false, eliminacao: false });
  const [obs, setObs] = useState('');
  const todosOk = PONTOS_VIGILANCIA_CONTENCAO.every((p) => pontos[p]);
  const pronto = todosOk || obs.trim().length >= 3;
  const ultima = c.vigilancias[0];
  const registar = async () => {
    const ok = await onVigiar({ circulacaoOk: pontos.circulacao, peleOk: pontos.pele, hidratacaoOk: pontos.hidratacao, eliminacaoOk: pontos.eliminacao, ...(obs.trim() ? { observacoes: obs.trim() } : {}) });
    if (ok) { setPontos({ circulacao: false, pele: false, hidratacao: false, eliminacao: false }); setObs(''); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={c.estado === 'expirada' ? 'danger' : 'warning'}>{c.estado === 'expirada' ? t('expired') : t('active')}</Badge>
        <span className="font-semibold text-slate-900">{t(`type.${c.tipo}`)} · {c.dispositivo}</span>
        <span className={`text-xs ${c.estado === 'expirada' ? 'font-bold text-red-700' : 'text-slate-600'}`}>{t('validUntil', { quando: quando(c.validaAte) })}</span>
      </div>
      <p className="text-xs text-slate-700 whitespace-pre-line">{c.motivo}</p>
      <p className="text-xs text-slate-500">
        {t('prescribedBy', { nome: c.prescritaPor?.nome ?? '—', quando: quando(c.iniciadaEm) })} · {c.familiaInformada ? t('familyInformed') : t('familyNotInformed')}
        {c.notaFamilia ? ` (${c.notaFamilia})` : ''} · {t('every', { h: c.intervaloVigilanciaH })}{c.reavaliacoes ? ` · ${t('reassessed', { n: c.reavaliacoes })}` : ''}
      </p>
      <p className={`text-xs ${c.vigilanciaEmAtraso ? 'font-bold text-red-700' : 'text-slate-600'}`}>
        {ultima ? t('lastCheck', { quando: quando(ultima.registadaEm), nome: ultima.registadaPor?.nome ?? '—' }) : t('noChecks')}
        {c.proximaVigilancia ? ` · ${t('nextCheck', { quando: quando(c.proximaVigilancia) })}` : ''}
      </p>
      {podeVigiar && (
        <div className="rounded-lg border border-slate-200" style={{ padding: '10px 12px' }}>
          <div className="text-xs font-semibold text-slate-700" style={{ marginBottom: '6px' }}>{t('checkTitle')}</div>
          <div className="flex flex-wrap gap-3">
            {PONTOS_VIGILANCIA_CONTENCAO.map((p) => (
              <label key={p} className="flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={pontos[p]} onChange={(e) => setPontos((x) => ({ ...x, [p]: e.target.checked }))} />
                {t(`point.${p}`)}
              </label>
            ))}
          </div>
          <input value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500} aria-label={t('notes')}
            placeholder={todosOk ? t('notesOptional') : t('notesRequired')}
            className="w-full rounded border border-slate-200 text-xs" style={{ padding: '6px 8px', marginTop: '8px' }} />
          <div className="flex flex-wrap gap-2" style={{ marginTop: '8px' }}>
            <Button variant="primary" disabled={!pronto} onClick={() => void registar()}>{t('recordCheck')}</Button>
            {eMedico && <Button variant="secondary" onClick={onRenovar}>{t('renew')}</Button>}
            <Button variant="danger" onClick={onTerminar}>{t('end')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Prescrever({ t, aGravar, onPrescrever }: {
  t: ReturnType<typeof useTranslations>; aGravar: boolean;
  onPrescrever: (c: { tipo: TipoContencao; dispositivo: string; motivo: string; duracaoHoras: number; intervaloVigilanciaH: number; familiaInformada: boolean; notaFamilia?: string }) => Promise<boolean>;
}) {
  const [tipo, setTipo] = useState<TipoContencao>('fisica');
  const [dispositivo, setDispositivo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [horas, setHoras] = useState(12);
  const [intervalo, setIntervalo] = useState(2);
  const [familia, setFamilia] = useState(false);
  const [notaFamilia, setNotaFamilia] = useState('');
  const pronto = dispositivo.trim().length >= 2 && motivo.trim().length >= 10 && !aGravar;
  const campo = 'rounded-lg border border-slate-200 text-sm';
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-slate-500">{t('prescribeHint')}</p>
      <div className="flex flex-wrap gap-2">
        <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoContencao)} aria-label={t('typeLabel')} className={campo} style={{ padding: '7px 10px' }}>
          {TIPOS_CONTENCAO.map((x) => <option key={x} value={x}>{t(`type.${x}`)}</option>)}
        </select>
        <input value={dispositivo} onChange={(e) => setDispositivo(e.target.value)} maxLength={200} placeholder={t('devicePlaceholder')} aria-label={t('device')}
          className={`${campo} flex-1 min-w-[200px]`} style={{ padding: '7px 10px' }} />
      </div>
      <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500} placeholder={t('reasonPlaceholder')} aria-label={t('reason')}
        className={campo} style={{ padding: '7px 10px' }} />
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
        <label className="flex items-center gap-1.5">{t('duration')}
          <input type="number" min={1} max={VALIDADE_MAXIMA_CONTENCAO_H} value={horas} onChange={(e) => setHoras(Math.min(VALIDADE_MAXIMA_CONTENCAO_H, Math.max(1, Number(e.target.value) || 1)))}
            className="w-16 rounded border border-slate-200" style={{ padding: '4px 6px' }} /> h</label>
        <label className="flex items-center gap-1.5">{t('interval')}
          <select value={intervalo} onChange={(e) => setIntervalo(Number(e.target.value))} className="rounded border border-slate-200" style={{ padding: '4px 6px' }}>
            {[1, 2, 4].map((h) => <option key={h} value={h}>{t('every', { h })}</option>)}
          </select></label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={familia} onChange={(e) => setFamilia(e.target.checked)} />{t('familyInformed')}</label>
        <input value={notaFamilia} onChange={(e) => setNotaFamilia(e.target.value)} maxLength={300} placeholder={t('familyNote')} aria-label={t('familyNote')}
          className="flex-1 min-w-[160px] rounded border border-slate-200" style={{ padding: '4px 6px' }} />
      </div>
      <div><Button variant="primary" disabled={!pronto} onClick={() => void onPrescrever({ tipo, dispositivo: dispositivo.trim(), motivo: motivo.trim(), duracaoHoras: horas, intervaloVigilanciaH: intervalo, familiaInformada: familia, ...(notaFamilia.trim() ? { notaFamilia: notaFamilia.trim() } : {}) })}>{t('prescribe')}</Button></div>
    </div>
  );
}
