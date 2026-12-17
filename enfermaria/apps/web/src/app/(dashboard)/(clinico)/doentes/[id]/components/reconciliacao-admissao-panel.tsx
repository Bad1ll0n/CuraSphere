'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { DECISOES_MEDICACAO_HABITUAL, FONTES_MEDICACAO_HABITUAL, type DecisaoMedicacaoHabitual, type FonteMedicacaoHabitual } from '@org/shared';
import { Badge, Button } from '@/components/ui';
import { useToast } from '@/components/toast';
import { useAcoesReconciliacao, useReconciliacaoAdmissao, type LinhaMedicacaoHabitual } from '@/lib/hooks/use-reconciliacao';

interface Props {
  doenteId: string;
  utilizador: { id: string; role: string } | null;
  /** Prescrições do internamento (para ligar a decisão a uma delas). */
  medicacoes?: { id: string; nome: string; dose?: string; ativo?: boolean }[];
}

const quando = (d: string) => new Date(d).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const msgErro = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

/**
 * CLI-07 (revisão da equipa, 14/12) — reconciliação terapêutica à admissão, na ficha e por
 * medicamento. Quem colhe (enfermeiro, farmacêutico, médico) regista cada medicamento habitual e a
 * fonte; o médico decide cada um — manter / alterar / substituir ligado à prescrição do
 * internamento, ou suspender com motivo. Estado e prazo de 24 h à vista. Antes: texto livre num
 * ecrã da farmácia, com o UUID do doente escrito à mão.
 */
export function ReconciliacaoAdmissaoPanel({ doenteId, utilizador, medicacoes = [] }: Props) {
  const t = useTranslations('reconciliation');
  const toast = useToast();
  const { data: r, isLoading, isError } = useReconciliacaoAdmissao(doenteId);
  const acoes = useAcoesReconciliacao(doenteId);
  const [nome, setNome] = useState('');
  const [dose, setDose] = useState('');
  const [frequencia, setFrequencia] = useState('');
  const [fonte, setFonte] = useState<FonteMedicacaoHabitual>('doente');
  const papel = utilizador?.role ?? '';
  const podeColher = ['enfermeiro', 'farmaceutico', 'medico'].includes(papel);
  const podeDecidir = papel === 'medico';
  const ativas = medicacoes.filter((m) => m.ativo !== false);

  const correr = async (p: Promise<unknown>, ok: string) => {
    try { await p; toast.success(ok); return true; } catch (e) { toast.error(msgErro(e) ?? t('error')); return false; }
  };
  const adicionar = async () => {
    if (nome.trim().length < 2) return;
    if (await correr(acoes.registar.mutateAsync({ nome: nome.trim(), dose: dose.trim() || undefined, frequencia: frequencia.trim() || undefined, fonte }), t('added'))) {
      setNome(''); setDose(''); setFrequencia('');
    }
  };

  if (isLoading) return <div className="rounded-2xl bg-slate-100 animate-pulse" style={{ height: '80px', marginBottom: '20px' }} aria-busy="true" />;
  if (isError || !r) return <p role="alert" className="text-sm text-red-700" style={{ marginBottom: '20px' }}>{t('loadError')}</p>;

  const tom = r.estado === 'reconciliada' ? 'success' : 'warning';
  return (
    <section aria-labelledby="titulo-reconciliacao" className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '20px', marginBottom: '20px' }}>
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: '12px' }}>
        <h2 id="titulo-reconciliacao" className="text-base font-bold text-slate-900">{t('title')}</h2>
        <Badge tone={tom}>{r.estado === 'por_decidir' ? t('state.por_decidir', { n: r.porDecidir }) : t(`state.${r.estado}`)}</Badge>
        <span className={`text-xs ${r.emAtraso ? 'font-bold text-red-700' : 'text-slate-500'}`}>
          {r.reconciliadaEm ? t('doneAt', { quando: quando(r.reconciliadaEm) }) : t('deadline', { quando: quando(r.prazo) })}
          {r.emAtraso ? ` · ${t('late')}` : ''}
        </span>
      </div>

      {r.linhas.length === 0 && r.semMedicacaoHabitualEm && <p className="text-sm text-slate-600">{t('noneConfirmed', { quando: quando(r.semMedicacaoHabitualEm) })}</p>}

      {r.linhas.length > 0 && (
        <ul className="flex flex-col divide-y divide-slate-100" style={{ marginBottom: '12px' }}>
          {r.linhas.map((l) => (
            <Linha key={l.id} l={l} podeDecidir={podeDecidir} podeRemover={podeColher} ativas={ativas} t={t}
              onDecidir={(c) => correr(acoes.decidir.mutateAsync({ linhaId: l.id, ...c }), t('decided'))}
              onRemover={() => void correr(acoes.remover.mutateAsync(l.id), t('removed'))} />
          ))}
        </ul>
      )}

      {podeColher && (
        <div className="flex flex-wrap items-end gap-2">
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t('namePlaceholder')} aria-label={t('name')} maxLength={200}
            className="flex-1 min-w-[180px] rounded-lg border border-slate-200 text-sm" style={{ padding: '7px 10px' }} />
          <input value={dose} onChange={(e) => setDose(e.target.value)} placeholder={t('dosePlaceholder')} aria-label={t('dose')} maxLength={100}
            className="w-28 rounded-lg border border-slate-200 text-sm" style={{ padding: '7px 10px' }} />
          <input value={frequencia} onChange={(e) => setFrequencia(e.target.value)} placeholder={t('frequencyPlaceholder')} aria-label={t('frequency')} maxLength={60}
            className="w-28 rounded-lg border border-slate-200 text-sm" style={{ padding: '7px 10px' }} />
          <select value={fonte} onChange={(e) => setFonte(e.target.value as FonteMedicacaoHabitual)} aria-label={t('source')}
            className="rounded-lg border border-slate-200 text-sm" style={{ padding: '7px 10px' }}>
            {FONTES_MEDICACAO_HABITUAL.map((f) => <option key={f} value={f}>{t(`sourceOpt.${f}`)}</option>)}
          </select>
          <Button variant="primary" onClick={() => void adicionar()} disabled={nome.trim().length < 2 || acoes.registar.isPending}>{t('add')}</Button>
          {r.linhas.length === 0 && !r.semMedicacaoHabitualEm && (
            <Button variant="secondary" onClick={() => void correr(acoes.semMedicacao.mutateAsync(), t('noneRecorded'))}>{t('none')}</Button>
          )}
        </div>
      )}
    </section>
  );
}

function Linha({ l, podeDecidir, podeRemover, ativas, t, onDecidir, onRemover }: {
  l: LinhaMedicacaoHabitual;
  podeDecidir: boolean;
  podeRemover: boolean;
  ativas: { id: string; nome: string; dose?: string }[];
  t: ReturnType<typeof useTranslations>;
  onDecidir: (c: { decisao: DecisaoMedicacaoHabitual; medicacaoId?: string; nota?: string }) => Promise<boolean>;
  onRemover: () => void;
}) {
  const [decisao, setDecisao] = useState<DecisaoMedicacaoHabitual>('manter');
  const [medicacaoId, setMedicacaoId] = useState('');
  const [nota, setNota] = useState('');
  const suspender = decisao === 'suspender';
  const pronto = suspender ? nota.trim().length >= 3 : !!medicacaoId;

  return (
    <li className="flex flex-col gap-1.5" style={{ padding: '10px 0' }}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-slate-900">{l.nome}</span>
        {(l.dose || l.frequencia) && <span className="text-slate-600">{[l.dose, l.via, l.frequencia].filter(Boolean).join(' · ')}</span>}
        <span className="text-xs text-slate-500">{t('collected', { fonte: t(`sourceOpt.${l.fonte}`), nome: l.colhidaPor?.nome ?? '—' })}</span>
        {l.decisao && (
          <Badge tone={l.decisao === 'suspender' ? 'danger' : 'success'}>
            {t(`decision.${l.decisao}`)}{l.medicacao ? ` → ${l.medicacao.nome}` : ''}
          </Badge>
        )}
        {!l.decisao && podeRemover && (
          <button type="button" onClick={onRemover} className="ml-auto text-xs text-slate-500 hover:text-red-700 underline">{t('remove')}</button>
        )}
      </div>
      {l.decisao && (l.decisaoNota || l.decididaPor) && (
        <p className="text-xs text-slate-600">{[l.decisaoNota, l.decididaPor ? t('decidedBy', { nome: l.decididaPor.nome }) : null].filter(Boolean).join(' · ')}</p>
      )}
      {!l.decisao && podeDecidir && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={decisao} onChange={(e) => setDecisao(e.target.value as DecisaoMedicacaoHabitual)} aria-label={t('decisionLabel')}
            className="rounded-lg border border-slate-200 text-xs" style={{ padding: '5px 8px' }}>
            {DECISOES_MEDICACAO_HABITUAL.map((d) => <option key={d} value={d}>{t(`decision.${d}`)}</option>)}
          </select>
          {!suspender && (
            <select value={medicacaoId} onChange={(e) => setMedicacaoId(e.target.value)} aria-label={t('linkLabel')}
              className="rounded-lg border border-slate-200 text-xs" style={{ padding: '5px 8px' }}>
              <option value="">{ativas.length ? t('linkPick') : t('linkNone')}</option>
              {ativas.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.dose ? ` ${m.dose}` : ''}</option>)}
            </select>
          )}
          <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} aria-label={t('noteLabel')}
            placeholder={suspender ? t('reasonPlaceholder') : t('notePlaceholder')}
            className="flex-1 min-w-[160px] rounded-lg border border-slate-200 text-xs" style={{ padding: '5px 8px' }} />
          <Button variant="primary" disabled={!pronto} onClick={() => void onDecidir({ decisao, ...(suspender ? {} : { medicacaoId }), ...(nota.trim() ? { nota: nota.trim() } : {}) })}>
            {t('decide')}
          </Button>
        </div>
      )}
    </li>
  );
}
