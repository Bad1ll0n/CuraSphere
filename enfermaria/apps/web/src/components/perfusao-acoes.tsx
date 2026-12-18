'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ResumoPerfusao } from '@org/shared';
import { Badge, Button } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/toast';
import { pedirTexto } from '@/components/motivo-remocao';
import { AdministrarMedicacaoDialog, type ConfirmacaoAdministracao, type DoenteAAdministrar } from '@/components/administrar-medicacao';
import { HoraDoAtoCampo } from '@/components/hora-do-ato';
import { HORA_DO_ATO_AGORA, estadoHoraDoAto, instanteDoAto, juntarNota, type HoraDoAto } from '@/lib/hora-do-ato';
import { enviarRegisto, useChaveAto } from '@/lib/envio-clinico';
import { useInvalidarPerfusoes } from '@/lib/hooks/use-perfusoes';
import { numeroPt, lerNumero } from '@/lib/perfusoes';

type Ato = 'iniciar' | 'mudar-saco' | 'verificar' | 'ritmo' | 'retomar' | 'terminar';
const ATOS_SACO: Ato[] = ['iniciar', 'mudar-saco'];
const hhmm = (d: string) => new Date(d).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
const msgErro = (e: unknown) => (e as { response?: { data?: { message?: string } } })?.response?.data?.message;

export interface MedicacaoPerfusao { id: string; nome: string; dose: string; frequencia?: string | null; estadoValidacao?: string | null }

/** O que se vê de relance: a correr/parada, a que ritmo, e o que falta fazer. */
export function EstadoPerfusaoBadges({ p }: { p: ResumoPerfusao }) {
  const t = useTranslations('infusion');
  const minutos = p.sacoAcabaEm ? Math.round((new Date(p.sacoAcabaEm).getTime() - Date.now()) / 60_000) : null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone={p.estado === 'a_correr' ? 'success' : p.estado === 'parada' ? 'danger' : p.estado === 'terminada' ? 'neutral' : 'warning'}>
        {t(`state.${p.estado}`)}{p.estado === 'a_correr' && p.ritmoAtualMlH ? ` · ${numeroPt(p.ritmoAtualMlH)} mL/h` : ''}
      </Badge>
      {p.ritmoPorAplicar && <Badge tone="danger">{t('rateToApply', { ritmo: numeroPt(p.ritmoPrescritoMlH) })}</Badge>}
      {p.verificacaoEmFalta && <Badge tone="warning">{t('checkDue')}</Badge>}
      {minutos != null && p.sacoAcabaEm && (
        <span className={`text-xs ${minutos <= 60 ? 'font-bold text-red-700' : 'text-slate-600'}`}>
          {minutos <= 0 ? t('bagEmpty') : t('bagEnds', { hora: hhmm(p.sacoAcabaEm) })}
        </span>
      )}
    </span>
  );
}

/**
 * CLI-06 — os registos de enfermagem de uma perfusão, iguais no MAR e na ficha. Começar e mudar de
 * saco usam o diálogo de administração (5 certos, leitura, alergias, dupla verificação); o resto é
 * um diálogo curto. A chave do ato e a fila de envio são as das administrações.
 */
export function PerfusaoAcoes({ p, medicacao, doente }: { p: ResumoPerfusao; medicacao: MedicacaoPerfusao; doente: DoenteAAdministrar }) {
  const t = useTranslations('infusion');
  const tFila = useTranslations('pendingRecords');
  const tm = useTranslations('mar');
  const toast = useToast();
  const invalidar = useInvalidarPerfusoes();
  const chave = useChaveAto();
  const [ato, setAto] = useState<Ato | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const [volume, setVolume] = useState('');
  const abrir = (a: Ato) => { setVolume(''); chave.esquecer(); setAto(a); };

  const enviar = async (a: Ato, corpo: Record<string, unknown>) => {
    setAGravar(true);
    try {
      const r = await enviarRegisto<{ avisos?: string[] }>(`/perfusoes/${p.id}/${a}`, corpo, {
        chave: chave.de(`${p.id}:${a}`), descricao: `${t(`act.${a}`)}: ${medicacao.nome} — ${doente.nome}`,
      });
      chave.esquecer();
      if (r.estado === 'enviado') {
        toast.success(t('recorded'));
        r.dados.avisos?.forEach((x) => toast.warning(x));
      } else toast.warning(tFila('queued'));
      setAto(null);
      invalidar();
    } catch (e) {
      const msg = msgErro(e);
      // QA-15: por validar pela farmácia — só o 1.º saco, urgente e justificado.
      if (/justificacaoNaoValidada/.test(msg ?? '') && !corpo.justificacaoNaoValidada) {
        const justificacao = await pedirTexto({
          titulo: tm('notValidatedTitle'), descricao: msg ?? '', rotulo: tm('notValidatedLabel'), botao: tm('notValidatedButton'), placeholder: tm('notValidatedPlaceholder'),
        });
        if (justificacao) { await enviar(a, { ...corpo, justificacaoNaoValidada: justificacao }); return; }
      } else toast.error(msg ?? t('error'));
    } finally { setAGravar(false); }
  };

  const volumeBomba = lerNumero(volume);
  const novoSaco = (c: ConfirmacaoAdministracao) =>
    void enviar(ato as Ato, { ...c, doenteId: doente.id, ...(ato === 'mudar-saco' && volumeBomba != null ? { volumeBombaMl: volumeBomba } : {}) });

  if (p.estado === 'terminada') return null;
  const rejeitada = medicacao.estadoValidacao === 'rejeitada';
  return (
    <div className="flex flex-wrap gap-1.5">
      {p.estado === 'prescrita' && <Button size="sm" disabled={rejeitada} onClick={() => abrir('iniciar')}>{t('act.iniciar')}</Button>}
      {p.estado === 'a_correr' && (
        <>
          <Button size="sm" variant={p.verificacaoEmFalta ? 'primary' : 'secondary'} onClick={() => abrir('verificar')}>{t('act.verificar')}</Button>
          {(p.ritmoPorAplicar || p.ritmoMinMlH != null) && (
            <Button size="sm" variant={p.ritmoPorAplicar ? 'primary' : 'secondary'} onClick={() => abrir('ritmo')}>{t('act.ritmo')}</Button>
          )}
        </>
      )}
      {p.estado === 'parada' && <Button size="sm" onClick={() => abrir('retomar')}>{t('act.retomar')}</Button>}
      {p.estado !== 'prescrita' && (
        <>
          <Button size="sm" variant="secondary" disabled={rejeitada} onClick={() => abrir('mudar-saco')}>{t('act.mudar-saco')}</Button>
          <Button size="sm" variant="danger" onClick={() => abrir('terminar')}>{t('act.terminar')}</Button>
        </>
      )}

      <AdministrarMedicacaoDialog
        aberto={!!ato && ATOS_SACO.includes(ato)}
        medicacao={{ medicacaoId: medicacao.id, nome: medicacao.nome, dose: medicacao.dose, via: 'iv', frequencia: medicacao.frequencia, altoRisco: p.altoRisco, porValidar: !medicacao.estadoValidacao }}
        doente={doente}
        aGravar={aGravar}
        onCancelar={() => setAto(null)}
        onConfirmar={novoSaco}
        extra={ato === 'mudar-saco' && p.estado === 'a_correr' ? <CampoVolume valor={volume} onChange={setVolume} /> : undefined}
      />
      {ato && !ATOS_SACO.includes(ato) && (
        <DialogoAto ato={ato} p={p} nome={medicacao.nome} doente={doente.nome} aGravar={aGravar} onCancelar={() => setAto(null)} onGravar={(c) => void enviar(ato, c)} />
      )}
    </div>
  );
}

function CampoVolume({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  const t = useTranslations('infusion');
  return (
    <label className="text-xs text-slate-700 flex flex-col gap-1">
      {t('pumpVolume')}
      <input value={valor} onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))} inputMode="decimal" placeholder={t('pumpVolumePlaceholder')}
        className="rounded border border-slate-200 text-sm" style={{ padding: '6px 8px' }} />
    </label>
  );
}

function DialogoAto({ ato, p, nome, doente, aGravar, onCancelar, onGravar }: {
  ato: Ato; p: ResumoPerfusao; nome: string; doente: string; aGravar: boolean; onCancelar: () => void; onGravar: (corpo: Record<string, unknown>) => void;
}) {
  const t = useTranslations('infusion');
  const ta = useTranslations('administer');
  const tc = useTranslations('common');
  const [hora, setHora] = useState<HoraDoAto>(HORA_DO_ATO_AGORA);
  const [volume, setVolume] = useState('');
  const [texto, setTexto] = useState('');
  const [corre, setCorre] = useState<boolean | null>(null);
  const [ritmo, setRitmo] = useState(numeroPt(p.ritmoPrescritoMlH));
  const [numero, setNumero] = useState('');
  const [codigo, setCodigo] = useState('');
  useEffect(() => { setCodigo(''); }, [aGravar]); // o código do autenticador só serve uma vez

  const titulavel = p.ritmoMinMlH != null && p.ritmoMaxMlH != null;
  const valorRitmo = lerNumero(ritmo);
  const ritmoOk = valorRitmo != null && (valorRitmo === p.ritmoPrescritoMlH || (titulavel && valorRitmo >= (p.ritmoMinMlH ?? 0) && valorRitmo <= (p.ritmoMaxMlH ?? 0)));
  const dupla = ato === 'ritmo' && p.altoRisco;
  const textoObrigatorio = ato === 'terminar' || (ato === 'verificar' && corre === false);
  const pode = !aGravar && estadoHoraDoAto(hora) === 'ok'
    && (!textoObrigatorio || texto.trim().length >= 3)
    && (ato !== 'verificar' || corre !== null)
    && (ato !== 'ritmo' || ritmoOk)
    && (!dupla || (numero.length >= 3 && /^\d{6}$/.test(codigo)));

  const gravar = () => {
    const agora = new Date();
    const v = lerNumero(volume);
    const notas = juntarNota(texto, hora, agora);
    onGravar({
      ocorridoEm: instanteDoAto(hora, agora),
      ...(v != null ? { volumeBombaMl: v } : {}),
      ...(notas ? { observacoes: notas } : {}),
      ...(ato === 'verificar' ? { corre } : {}),
      ...(ato === 'ritmo' ? { ritmoMlH: valorRitmo } : {}),
      ...(ato === 'terminar' ? { motivo: texto.trim() } : {}),
      ...(dupla ? { segundoVerificadorNumero: numero, segundoVerificadorTotp: codigo } : {}),
    });
  };

  return (
    <Modal isOpen onClose={onCancelar} titulo={t(`act.${ato}`)} maxWidth="460px" rodape={(
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onCancelar} style={{ minHeight: '44px' }}>{tc('cancel')}</Button>
        <Button variant={ato === 'terminar' ? 'danger' : 'primary'} className="flex-1" onClick={gravar} disabled={!pode} loading={aGravar} style={{ minHeight: '44px' }}>{t('record')}</Button>
      </div>
    )}>
      <div className="flex flex-col gap-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700" style={{ padding: '10px 12px' }}>
          <div className="text-sm font-bold text-slate-900">{doente}</div>
          {nome}{p.ritmoAtualMlH ? ` · ${numeroPt(p.ritmoAtualMlH)} mL/h` : ''}
        </div>

        {ato === 'verificar' && (
          <fieldset>
            <legend className="text-sm font-semibold text-slate-900" style={{ marginBottom: '6px' }}>{t('running')}</legend>
            <div className="flex gap-2">
              {[true, false].map((v) => (
                <button key={String(v)} type="button" aria-pressed={corre === v} onClick={() => setCorre(v)}
                  className={`flex-1 rounded-xl border text-sm font-semibold ${corre === v ? (v ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-red-600 text-white border-red-600') : 'bg-white text-slate-700 border-slate-200'}`}
                  style={{ minHeight: '44px' }}>{v ? t('runningYes') : t('runningNo')}</button>
              ))}
            </div>
          </fieldset>
        )}

        {ato === 'ritmo' && (
          <label className="text-xs text-slate-700 flex flex-col gap-1">
            {titulavel ? t('rateRange', { min: numeroPt(p.ritmoMinMlH ?? 0), max: numeroPt(p.ritmoMaxMlH ?? 0) }) : t('ratePrescribed', { ritmo: numeroPt(p.ritmoPrescritoMlH) })}
            <input value={ritmo} onChange={(e) => setRitmo(e.target.value.replace(/[^0-9.,]/g, ''))} inputMode="decimal" readOnly={!titulavel}
              className={`rounded border text-sm ${ritmoOk ? 'border-slate-200' : 'border-red-400'}`} style={{ padding: '6px 8px' }} />
          </label>
        )}
        {dupla && (
          <div className="rounded-lg border-2 border-red-400 bg-red-50 text-xs text-red-900 flex flex-col gap-2" style={{ padding: '10px 12px' }}>
            <span className="font-bold">{ta('highRisk')}</span>
            <div className="flex gap-2">
              <input value={numero} onChange={(e) => setNumero(e.target.value.replace(/\s/g, ''))} inputMode="numeric" placeholder={ta('checkerPlaceholder')} aria-label={ta('checkerLabel')}
                className="flex-1 rounded border border-red-200 bg-white" style={{ padding: '6px 8px' }} />
              <input value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
                placeholder={ta('checkerCodePlaceholder')} aria-label={ta('checkerCodeLabel')} className="rounded border border-red-200 bg-white" style={{ padding: '6px 8px', width: 120 }} />
            </div>
          </div>
        )}

        {p.estado === 'a_correr' && <CampoVolume valor={volume} onChange={setVolume} />}
        <label className="text-xs text-slate-700 flex flex-col gap-1">
          {ato === 'terminar' ? t('endReason') : textoObrigatorio ? t('notRunningReason') : ta('notes')}
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={300} className="rounded border border-slate-200 text-sm" style={{ padding: '6px 8px' }} />
        </label>
        <HoraDoAtoCampo valor={hora} onChange={setHora} />
      </div>
    </Modal>
  );
}
