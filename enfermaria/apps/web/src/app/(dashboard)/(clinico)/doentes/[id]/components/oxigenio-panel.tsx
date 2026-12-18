'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ALVOS_SPO2, DISPOSITIVOS_OXIGENIO, type AlvoSpO2, type DispositivoOxigenio } from '@org/shared';
import { Badge, Button } from '@/components/ui';
import { useToast } from '@/components/toast';
import { pedirTexto } from '@/components/motivo-remocao';
import { useAcoesOxigenio, useOxigenio } from '@/lib/hooks/use-oxigenio';

interface Props { doenteId: string; utilizador: { id: string; role: string } | null }

const quando = (d: string) => new Date(d).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const msgErro = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

/**
 * CLI-06 — oxigenoterapia com alvo de SpO₂ (BTS 2017). O médico prescreve dispositivo, débito e
 * alvo; o alvo 88–92 % põe o NEWS2 na escala 2 (BE-22) para os registos seguintes. Médico ou
 * enfermeiro podem suspender (desmame), com motivo.
 */
export function OxigenioPanel({ doenteId, utilizador }: Props) {
  const t = useTranslations('oxygen');
  const toast = useToast();
  const { data: lista = [], isLoading, isError } = useOxigenio(doenteId);
  const acoes = useAcoesOxigenio(doenteId);
  const papel = utilizador?.role ?? '';
  const eMedico = papel === 'medico';
  const ativa = lista.find((p) => !p.terminadaEm);
  const [aEditar, setAEditar] = useState(false);
  const [dispositivo, setDispositivo] = useState<DispositivoOxigenio>('oculos_nasais');
  const [debito, setDebito] = useState('');
  const [alvo, setAlvo] = useState<AlvoSpO2>('alvo_94_98');

  if (isLoading) return null;
  if (isError) return <p role="alert" className="text-sm text-red-700" style={{ marginBottom: '12px' }}>{t('loadError')}</p>;

  const prescrever = async () => {
    try {
      await acoes.prescrever.mutateAsync({ dispositivo, debito: debito.trim(), alvo });
      toast.success(t('prescribed'));
      setAEditar(false); setDebito('');
    } catch (e) { toast.error(msgErro(e) ?? t('error')); }
  };
  const suspender = async () => {
    if (!ativa) return;
    const motivo = await pedirTexto({ titulo: t('stopTitle'), descricao: t('stopBody'), rotulo: t('reason'), botao: t('stop'), minimo: 3 });
    if (!motivo) return;
    try { await acoes.terminar.mutateAsync({ id: ativa.id, motivo }); toast.success(t('stopped')); } catch (e) { toast.error(msgErro(e) ?? t('error')); }
  };
  const campo = 'rounded-lg border border-slate-200 text-sm';

  return (
    <section aria-label={t('title')} className="bg-white rounded-2xl border border-slate-100 shadow-sm flex flex-col gap-2" style={{ padding: '14px 20px', marginBottom: '16px' }}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-bold text-slate-900">{t('title')}</span>
        {ativa ? (
          <>
            <span className="text-slate-800">{t(`device.${ativa.dispositivo}`)} · {ativa.debito} · {t(`target.${ativa.alvo}`)}</span>
            {ativa.alvo === 'alvo_88_92' && <Badge tone="accent">{t('scale2')}</Badge>}
            <span className="text-xs text-slate-500">{t('since', { quando: quando(ativa.iniciadaEm), nome: ativa.prescritaPor?.nome ?? '—' })}</span>
          </>
        ) : <span className="text-slate-500">{t('none')}</span>}
        <span className="flex-1" />
        {eMedico && !aEditar && <Button variant="secondary" onClick={() => setAEditar(true)}>{ativa ? t('change') : t('prescribe')}</Button>}
        {ativa && ['medico', 'enfermeiro'].includes(papel) && <Button variant="danger" onClick={() => void suspender()}>{t('stop')}</Button>}
      </div>
      {aEditar && (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-slate-500">{t('hint')}</p>
          <div className="flex flex-wrap gap-2">
            <select value={dispositivo} onChange={(e) => setDispositivo(e.target.value as DispositivoOxigenio)} aria-label={t('deviceLabel')} className={campo} style={{ padding: '7px 10px' }}>
              {DISPOSITIVOS_OXIGENIO.map((d) => <option key={d} value={d}>{t(`device.${d}`)}</option>)}
            </select>
            <input value={debito} onChange={(e) => setDebito(e.target.value)} maxLength={40} placeholder={t('flowPlaceholder')} aria-label={t('flow')}
              className={`${campo} flex-1 min-w-[160px]`} style={{ padding: '7px 10px' }} />
            <select value={alvo} onChange={(e) => setAlvo(e.target.value as AlvoSpO2)} aria-label={t('targetLabel')} className={campo} style={{ padding: '7px 10px' }}>
              {ALVOS_SPO2.map((a) => <option key={a} value={a}>{t(`target.${a}`)}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" disabled={!debito.trim() || acoes.prescrever.isPending} onClick={() => void prescrever()}>{t('prescribe')}</Button>
            <Button variant="ghost" onClick={() => setAEditar(false)}>{t('cancel')}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
