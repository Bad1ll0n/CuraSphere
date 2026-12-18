'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { insulinaDe, type CondicaoDose, type InfusaoIntermitente } from '@org/shared';
import { DetalheDose } from '@/components/dose-condicional';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useToast } from '@/components/toast';
import { pedirTexto } from '@/components/motivo-remocao';
import { ErroCarregamento } from '@/components/erro-carregamento';
import { EmptyState } from '@/components/empty-state';
import { Badge, Button } from '@/components/ui';

interface Pendente {
  id: string; nome: string; dose: string; via: string; frequencia: string; iniciadoEm: string; esperaMin: number;
  prioridade: { antimicrobiano: boolean; altoRisco: boolean; primeiraDosePorDar: boolean };
  doente: { id: string; nome: string; numeroProcesso: string | null; cama: { numero: string; quarto: string } | null };
  prescritoPor: { nome: string } | null;
}

interface Contexto {
  medicacao: { nome: string; dose: string; via: string; frequencia: string; indicacao: string | null; duracaoDias: number | null; dataFimPrevista: string | null; prescritoPor: string | null; condicoes?: CondicaoDose[] | null; infusao?: InfusaoIntermitente | null } & Parameters<typeof insulinaDe>[0];
  doente: { id: string; nome: string; numeroProcesso: string | null; sexo: string | null; idade: number | null; pesoKg: number | null };
  renal: { tfg: number; estadio: string; creatinina: number; unidade: string; ajuste: string | null } | null;
  alergias: { alergenio: string; severidade: string | null }[];
  conflitoAlergia: string | null;
  outras: { id: string; nome: string; dose: string; via: string; frequencia: string }[];
  interacoes: { med1: string; med2: string; severidade: string; descricao: string }[];
  duplicacoes: string[];
  doseMaxima: string | null;
}

const espera = (min: number) => (min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} d`);

/**
 * UX-08 — "Validar prescrições": a página do farmacêutico. Antes era o último separador de
 * "Farmácia", sem contexto nem antiguidade: validar era carimbar. Aqui: fila por prioridade
 * (antimicrobiano, alto risco, 1.ª dose) e antiguidade, e um painel com o que é preciso ver —
 * idade, peso, TFG, alergias, outras prescrições, interações, duplicações, dose máxima, indicação.
 * "Validar" só fica ativo depois de o painel daquela prescrição ter carregado. Atalhos: ↑/↓, V, R.
 */
export default function ValidarPrescricoesPage() {
  const t = useTranslations('validation');
  const toast = useToast();
  const qc = useQueryClient();
  const lista = useQuery<Pendente[]>({ queryKey: ['farmacia', 'validacao'], queryFn: () => api.get('/medicacao/pendentes-validacao').then((r) => r.data) });
  const pendentes = lista.data ?? [];
  const [selId, setSelId] = useState<string | null>(null);
  const ctx = useQuery<Contexto>({
    queryKey: ['farmacia', 'validacao', 'contexto', selId], enabled: !!selId,
    queryFn: () => api.get(`/medicacao/${selId}/contexto-validacao`).then((r) => r.data),
  });
  const contextoVisto = !!selId && ctx.isSuccess && !ctx.isFetching;

  const depois = (msg: string) => {
    toast.success(msg);
    const i = pendentes.findIndex((p) => p.id === selId);
    setSelId(pendentes[i + 1]?.id ?? pendentes[i - 1]?.id ?? null);
    void qc.invalidateQueries({ queryKey: ['farmacia'] });
  };
  const erro = (e: any) => toast.error(e?.response?.data?.message ?? t('error'));
  const validar = useMutation({
    mutationFn: ({ id, nota }: { id: string; nota?: string }) => api.patch(`/medicacao/${id}/validar`, nota ? { nota } : {}),
    onSuccess: () => depois(t('validated')), onError: erro,
  });
  const rejeitar = useMutation({
    mutationFn: ({ id, motivo }: { id: string; motivo: string }) => api.patch(`/medicacao/${id}/rejeitar`, { motivoRejeicao: motivo }),
    onSuccess: () => depois(t('rejected')), onError: erro,
  });
  const ocupado = validar.isPending || rejeitar.isPending;

  const comNota = async () => {
    if (!selId || !contextoVisto) return;
    const nota = await pedirTexto({ titulo: t('withNoteTitle'), descricao: t('withNoteBody'), rotulo: t('note'), botao: t('validate'), minimo: 3 });
    if (nota) validar.mutate({ id: selId, nota });
  };
  const comMotivo = async () => {
    if (!selId) return;
    const motivo = await pedirTexto({ titulo: t('rejectTitle'), descricao: t('rejectBody'), rotulo: t('reason'), botao: t('reject') });
    if (motivo) rejeitar.mutate({ id: selId, motivo });
  };

  // Atalhos: ↑/↓ mudam de linha, V valida (só com o contexto visto), R rejeita.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const i = pendentes.findIndex((p) => p.id === selId);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const j = e.key === 'ArrowDown' ? Math.min(pendentes.length - 1, i + 1) : Math.max(0, i - 1);
        if (pendentes[j]) setSelId(pendentes[j].id);
      } else if ((e.key === 'v' || e.key === 'V') && selId && contextoVisto && !ocupado) {
        validar.mutate({ id: selId });
      } else if ((e.key === 'r' || e.key === 'R') && selId && !ocupado) {
        void comMotivo();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  });

  return (
    <div className="px-4 md:px-8" style={{ paddingTop: '24px', paddingBottom: '40px', maxWidth: '1280px', margin: '0 auto' }}>
      <h1 className="text-2xl font-bold text-slate-900">{t('title', { n: pendentes.length })}</h1>
      <p className="text-sm text-slate-500" style={{ marginTop: '4px', marginBottom: '20px' }}>{t('subtitle')}</p>

      {lista.isLoading ? <p className="text-sm text-slate-500">{t('loading')}</p>
        : (lista.isError) ? <ErroCarregamento titulo={t('loadError')} descricao={t('loadErrorBody')} onTentarNovamente={() => void lista.refetch()} />
        : pendentes.length === 0 ? <EmptyState cartao icon="medication" title={t('emptyTitle')} description={t('emptyBody')} />
        : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <ul aria-label={t('queue')} className="flex flex-col gap-2">
              {pendentes.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setSelId(p.id)} aria-current={p.id === selId}
                    className={`w-full text-left rounded-xl border bg-white ${p.id === selId ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200 hover:border-slate-300'}`}
                    style={{ padding: '10px 14px' }}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{p.nome}</span>
                      {p.prioridade.antimicrobiano && <Badge tone="danger">{t('antimicrobial')}</Badge>}
                      {p.prioridade.altoRisco && <Badge tone="danger">{t('highRisk')}</Badge>}
                      {p.prioridade.primeiraDosePorDar && <Badge tone="warning">{t('firstDose')}</Badge>}
                      <span className={`ml-auto text-xs font-semibold tabular-nums ${p.esperaMin > 120 ? 'text-red-700' : 'text-slate-500'}`}>{t('waiting', { tempo: espera(p.esperaMin) })}</span>
                    </div>
                    <div className="text-xs text-slate-600">{p.dose} · {p.via} · {p.frequencia}</div>
                    <div className="text-xs text-slate-500">
                      {p.doente.nome}{p.doente.numeroProcesso ? ` · ${t('record', { n: p.doente.numeroProcesso })}` : ''}{p.doente.cama ? ` · ${t('bed', { cama: `${p.doente.cama.quarto}/${p.doente.cama.numero}` })}` : ''}
                      {p.prescritoPor ? ` · ${p.prescritoPor.nome}` : ''}
                    </div>
                  </button>
                </li>
              ))}
            </ul>

            <aside aria-label={t('context')} className="rounded-xl border border-slate-200 bg-white lg:sticky lg:top-[72px] self-start" style={{ padding: '16px' }}>
              {!selId ? <p className="text-sm text-slate-500">{t('pick')}</p>
                : (ctx.isLoading) ? <p className="text-sm text-slate-500">{t('loading')}</p>
                : ctx.isError || !ctx.data ? <ErroCarregamento titulo={t('contextError')} descricao={t('loadErrorBody')} onTentarNovamente={() => void ctx.refetch()} />
                : <PainelContexto c={ctx.data} t={t} />}
              {selId && (
                <div className="flex flex-wrap gap-2" style={{ marginTop: '16px' }}>
                  <Button variant="primary" disabled={!contextoVisto || ocupado} onClick={() => validar.mutate({ id: selId })} title={contextoVisto ? undefined : t('openFirst')}>{`${t('validate')} (V)`}</Button>
                  <Button variant="secondary" disabled={!contextoVisto || ocupado} onClick={() => void comNota()}>{t('validateWithNote')}</Button>
                  <Button variant="danger" disabled={ocupado} onClick={() => void comMotivo()}>{`${t('reject')} (R)`}</Button>
                </div>
              )}
            </aside>
          </div>
        )}
    </div>
  );
}

function PainelContexto({ c, t }: { c: Contexto; t: ReturnType<typeof useTranslations> }) {
  const alerta = (txt: string) => <li className="rounded-lg border border-red-300 bg-red-50 text-xs text-red-900" style={{ padding: '6px 10px' }}>{txt}</li>;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div>
        <div className="font-bold text-slate-900">{c.medicacao.nome}</div>
        <div className="text-xs text-slate-600">{c.medicacao.dose} · {c.medicacao.via} · {c.medicacao.frequencia}{c.medicacao.prescritoPor ? ` · ${c.medicacao.prescritoPor}` : ''}</div>
        <DetalheDose infusao={c.medicacao.infusao} condicoes={c.medicacao.condicoes} insulina={insulinaDe(c.medicacao)} />
        <div className="text-xs text-slate-600">
          {t('indication')}: <strong>{c.medicacao.indicacao ?? t('notStated')}</strong> · {t('duration')}: <strong>{c.medicacao.duracaoDias ? t('days', { n: c.medicacao.duracaoDias }) : t('notStated')}</strong>
        </div>
      </div>
      <div className="rounded-lg bg-slate-50 text-xs text-slate-700" style={{ padding: '8px 10px' }}>
        <Link href={`/doentes/${c.doente.id}`} className="font-semibold text-slate-900 hover:underline">{c.doente.nome}</Link>
        {' · '}{c.doente.idade != null ? t('age', { n: c.doente.idade }) : '—'}{c.doente.sexo ? ` · ${c.doente.sexo}` : ''}
        {' · '}{c.doente.pesoKg ? `${c.doente.pesoKg} kg` : t('noWeight')}
        {' · '}{c.renal ? t('gfr', { tfg: c.renal.tfg, estadio: c.renal.estadio }) : t('noCreatinine')}
        {c.renal?.ajuste && <div className="text-amber-800" style={{ marginTop: '4px' }}>{c.renal.ajuste}</div>}
      </div>
      <div className={`rounded-lg border text-xs ${c.alergias.length ? 'border-red-300 bg-red-50 text-red-900' : 'border-green-200 bg-green-50 text-green-800'}`} style={{ padding: '6px 10px' }}>
        {c.alergias.length ? t('allergies', { lista: c.alergias.map((a) => a.alergenio).join(', ') }) : t('noAllergies')}
      </div>
      <ul className="flex flex-col gap-1.5" aria-label={t('alerts')}>
        {c.conflitoAlergia && alerta(t('allergyConflict', { alergenio: c.conflitoAlergia }))}
        {c.doseMaxima && alerta(c.doseMaxima)}
        {c.duplicacoes.map((d) => <span key={d}>{alerta(t('duplicate', { nome: d }))}</span>)}
        {c.interacoes.map((i, k) => <span key={k}>{alerta(`${t('interaction', { med1: i.med1, med2: i.med2, severidade: i.severidade })}: ${i.descricao}`)}</span>)}
        {!c.conflitoAlergia && !c.doseMaxima && !c.duplicacoes.length && !c.interacoes.length && <li className="text-xs text-slate-500">{t('noAlerts')}</li>}
      </ul>
      <div>
        <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '4px' }}>{t('otherActive', { n: c.outras.length })}</div>
        <ul className="text-xs text-slate-700 flex flex-col gap-0.5">
          {c.outras.map((o) => <li key={o.id}>{o.nome} · {o.dose} · {o.via} · {o.frequencia}</li>)}
        </ul>
      </div>
    </div>
  );
}
