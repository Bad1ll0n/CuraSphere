'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { AvaliacaoCondicoes, CondicaoDose, InfusaoIntermitente } from '@org/shared';
import { DetalheDose } from '@/components/dose-condicional';
import { Modal } from '@/components/ui/modal';
import { FaixaAlergias, FaixaAlergiasDoente, type AlergiaResumo } from '@/components/faixa-alergias';
import { LeituraBcma, LEITURA_VAZIA, camposLeitura, leituraBloqueia, type EstadoLeitura } from '@/components/leitura-bcma';
import { Button } from '@/components/ui';
import { DoseEsquemaInsulina } from '@/components/dose-esquema-insulina';
import { HoraDoAtoCampo } from '@/components/hora-do-ato';
import { HORA_DO_ATO_AGORA, estadoHoraDoAto, instanteDoAto, juntarNota, type HoraDoAto } from '@/lib/hora-do-ato';

export interface MedicacaoAAdministrar {
  medicacaoId: string;
  nome: string;
  dose: string;
  via?: string | null;
  frequencia?: string | null;
  /** Hora planeada da toma (ISO), quando vem de uma grelha. */
  hora?: string | null;
  altoRisco?: boolean;
  /** UX-07: ainda não validada pela farmácia — o aviso e a justificação vêm ANTES dos certos. */
  porValidar?: boolean;
  /** CLI-06: diluição e tempo (o volume entra no balanço) e condições da dose. */
  infusao?: InfusaoIntermitente | null;
  condicoes?: CondicaoDose[] | null;
  avaliacaoCondicoes?: AvaliacaoCondicoes | null;
}

export interface DoenteAAdministrar {
  id: string;
  nome: string;
  numeroProcesso?: string | null;
  dataNascimento?: string | null;
  cama?: string | null;
  /** `undefined`: o diálogo carrega as alergias do doente (MAR). */
  alergias?: AlergiaResumo[] | null;
}

export interface ConfirmacaoAdministracao {
  atestadoPeloEnfermeiro: true;
  /** UX-09: hora a que a dose foi dada (pode ser antes do registo). */
  ocorridoEm: string;
  observacoes?: string;
  /** CLI-02: insulina por esquema — as unidades calculadas pela glicemia (o servidor confere). */
  dose?: string;
  /** Insulina prandial: o doente não vai comer, leva só a correção. */
  semRefeicao?: boolean;
  /** FE-03: alto risco — o segundo profissional autentica-se (o servidor confere o código). */
  segundoVerificadorNumero?: string;
  segundoVerificadorTotp?: string;
  /** QA-15/UX-07: 1.ª dose antes da validação farmacêutica (o servidor decide se é precisa). */
  justificacaoNaoValidada?: string;
  /** CLI-06: porque se dá sem a condição cumprida; e o volume, se não correu todo. */
  justificacaoCondicao?: string;
  volumeInfundidoMl?: number;
  // UX-08: o que o leitor leu (o servidor verifica de novo).
  leituraPulseira?: string;
  leituraMedicamento?: string;
  leituraExcecao?: string;
}

// UX-07: o texto vem de administer.right.<id>.
const CERTOS = [{ id: 'doente' }, { id: 'medicamento' }, { id: 'dose' }, { id: 'via' }, { id: 'hora' }] as const;

/**
 * UX-01 — o único diálogo para administrar medicação.
 *
 * A timeline do turno administrava com um clique e mostrava "QA" e "Amoxicil…": sem
 * identificação do doente, sem dose, sem alergias e sem os 5 certos que o MAR já pedia.
 * Aqui é igual em todo o lado: identificação dupla, fármaco/dose/via/hora completos,
 * alergias, os 5 certos marcados um a um e, para fármacos de alto risco, a confirmação da
 * dupla verificação por outro profissional (identificado nas observações do registo).
 */
export function AdministrarMedicacaoDialog({
  aberto,
  medicacao,
  doente,
  aGravar,
  onCancelar,
  onConfirmar,
  extra,
}: {
  aberto: boolean;
  medicacao: MedicacaoAAdministrar | null;
  doente: DoenteAAdministrar | null;
  aGravar: boolean;
  onCancelar: () => void;
  onConfirmar: (c: ConfirmacaoAdministracao) => void;
  /** CLI-06: campos próprios do ato (volume da bomba na mudança de saco). */
  extra?: ReactNode;
}) {
  const t = useTranslations('administer');
  const tc = useTranslations('common');
  const [marcados, setMarcados] = useState<Record<string, boolean>>({});
  const [duplaVerificacao, setDuplaVerificacao] = useState(false);
  const [segundoVerificador, setSegundoVerificador] = useState('');
  const [codigoVerificador, setCodigoVerificador] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [horaAto, setHoraAto] = useState<HoraDoAto>(HORA_DO_ATO_AGORA);
  const [justificacao, setJustificacao] = useState('');
  const [justCondicao, setJustCondicao] = useState('');
  const [volume, setVolume] = useState('');
  const [leitura, setLeitura] = useState<EstadoLeitura>(LEITURA_VAZIA);
  const [doseEsquema, setDoseEsquema] = useState<number | null | undefined>(undefined);
  const [semRefeicao, setSemRefeicao] = useState(false);
  const aoDose = useCallback((u: number | null | undefined, sem: boolean) => { setDoseEsquema(u); setSemRefeicao(sem); }, []);

  useEffect(() => {
    if (aberto) { setMarcados({}); setDuplaVerificacao(false); setSegundoVerificador(''); setCodigoVerificador(''); setObservacoes(''); setLeitura(LEITURA_VAZIA); setDoseEsquema(undefined); setHoraAto(HORA_DO_ATO_AGORA); setJustificacao(''); setJustCondicao(''); setVolume(''); }
  }, [aberto, medicacao?.medicacaoId]);

  // UX-08: uma leitura que confere dá o "certo" correspondente; uma que não confere tira-o.
  const mudarLeitura = (e: EstadoLeitura) => {
    setLeitura(e);
    setMarcados((m) => ({
      ...m,
      ...(e.pulseira ? { doente: e.pulseira.resultado.ok } : {}),
      ...(e.medicamento ? { medicamento: e.medicamento.resultado.ok } : {}),
    }));
  };

  if (!medicacao || !doente) return null;

  const todosCertos = CERTOS.every((c) => marcados[c.id]);
  // FE-03: a dupla verificação identifica e autentica o segundo profissional (n.º + código TOTP).
  const altoRiscoOk = !medicacao.altoRisco || (duplaVerificacao && segundoVerificador.trim().length >= 3 && /^\d{6}$/.test(codigoVerificador));
  // CLI-06: vazio = correu o volume todo; um volume maior do que o prescrito não existe.
  const volumeOk = !medicacao.infusao || volume === '' || (Number.isInteger(Number(volume)) && Number(volume) >= 0 && Number(volume) <= medicacao.infusao.volumeMl);
  const condicaoFalha = !!medicacao.avaliacaoCondicoes && !medicacao.avaliacaoCondicoes.podeDar;
  const pode = volumeOk && todosCertos && altoRiscoOk && !aGravar && !leituraBloqueia(leitura) && doseEsquema !== null && estadoHoraDoAto(horaAto) === 'ok';
  const nasc = doente.dataNascimento ? new Date(doente.dataNascimento).toLocaleDateString('pt-PT') : null;
  const hora = medicacao.hora
    ? new Date(medicacao.hora).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })
    : null;
  // UX-07: "Hora certa" compara a hora prevista com a do ato — antes era o relógio, sempre "certa".
  const momentoAto = horaAto.em ?? new Date();
  const desvioMin = medicacao.hora ? Math.round((momentoAto.getTime() - new Date(medicacao.hora).getTime()) / 60_000) : null;

  const confirmar = () => {
    if (!pode) return;
    const agora = new Date();
    const notas = juntarNota(observacoes, horaAto, agora);
    onConfirmar({
      atestadoPeloEnfermeiro: true,
      ocorridoEm: instanteDoAto(horaAto, agora),
      ...camposLeitura(leitura),
      ...(doseEsquema ? { dose: `${doseEsquema} UI`, ...(semRefeicao ? { semRefeicao } : {}) } : {}),
      ...(notas ? { observacoes: notas } : {}),
      ...(medicacao.porValidar && justificacao.trim() ? { justificacaoNaoValidada: justificacao.trim() } : {}),
      ...(condicaoFalha && justCondicao.trim() ? { justificacaoCondicao: justCondicao.trim() } : {}),
      ...(medicacao.infusao && volume !== '' ? { volumeInfundidoMl: Number(volume) } : {}),
      ...(medicacao.altoRisco ? { segundoVerificadorNumero: segundoVerificador.trim(), segundoVerificadorTotp: codigoVerificador } : {}),
    });
  };

  return (
    <Modal isOpen={aberto} onClose={onCancelar} titulo={t('title')} maxWidth="520px" rodape={(
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onCancelar} style={{ padding: '11px', minHeight: '44px' }}>
          {tc('cancel')}
        </Button>
        <Button variant="primary" className="flex-1" onClick={confirmar} disabled={!pode} loading={aGravar} style={{ padding: '11px', minHeight: '44px' }}>
          {aGravar ? t('recording') : t('record_')}
        </Button>
      </div>
    )}>
      <div className="flex flex-col gap-3">
        {/* Identificação dupla */}
        <div className="rounded-lg border border-slate-200 bg-slate-50" style={{ padding: '10px 12px' }}>
          <div className="text-sm font-bold text-slate-900">{doente.nome}</div>
          <div className="text-xs text-slate-600">
            {nasc && <>{t('born', { data: nasc })} · </>}
            {doente.numeroProcesso && <>{t('record', { n: doente.numeroProcesso })} · </>}
            {doente.cama ? t('bed', { cama: doente.cama }) : t('noBed')}
          </div>
        </div>

        {doente.alergias === undefined
          ? <FaixaAlergiasDoente doenteId={doente.id} compacta />
          : <FaixaAlergias alergias={doente.alergias} compacta />}
        <DoseEsquemaInsulina medicacaoId={medicacao.medicacaoId} nome={medicacao.nome} onDose={aoDose} />

        {/* UX-08: pulseira e embalagem lidas, verificadas no servidor. */}
        <LeituraBcma medicacaoId={medicacao.medicacaoId} doenteId={doente.id} estado={leitura} onChange={mudarLeitura} />

        {/* Fármaco completo */}
        <div className="rounded-lg border border-slate-200" style={{ padding: '10px 12px' }}>
          <div className="text-sm font-bold text-slate-900">{medicacao.nome}</div>
          <div className="text-xs text-slate-700">
            {t.rich('dose', { dose: medicacao.dose, b: (c) => <strong>{c}</strong> })}
            {medicacao.via && t.rich('route', { via: medicacao.via, b: (c) => <strong>{c}</strong> })}
            {medicacao.frequencia && <> · {medicacao.frequencia}</>}
            {hora && t.rich('dueAt', { hora, b: (c) => <strong>{c}</strong> })}
          </div>
          <DetalheDose infusao={medicacao.infusao} condicoes={medicacao.condicoes} avaliacao={medicacao.avaliacaoCondicoes} />
        </div>

        {medicacao.altoRisco && (
          <div role="alert" className="rounded-lg border-2 border-red-400 bg-red-50 text-xs text-red-900" style={{ padding: '10px 12px' }}>
            <div className="font-bold" style={{ marginBottom: '6px' }}>{t('highRisk')}</div>
            <label className="flex items-start gap-2" style={{ marginBottom: '6px' }}>
              <input type="checkbox" checked={duplaVerificacao} onChange={(e) => setDuplaVerificacao(e.target.checked)} />
              <span>{t('doubleCheck')}</span>
            </label>
            <div className="flex gap-2">
              <input
                value={segundoVerificador}
                onChange={(e) => setSegundoVerificador(e.target.value.replace(/\s/g, ''))}
                inputMode="numeric"
                placeholder={t('checkerPlaceholder')}
                aria-label={t('checkerLabel')}
                className="flex-1 rounded border border-red-200 bg-white text-xs"
                style={{ padding: '6px 8px' }}
              />
              <input
                value={codigoVerificador}
                onChange={(e) => setCodigoVerificador(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder={t('checkerCodePlaceholder')}
                aria-label={t('checkerCodeLabel')}
                className="rounded border border-red-200 bg-white text-xs"
                style={{ padding: '6px 8px', width: 120 }}
              />
            </div>
            <p style={{ marginTop: '4px' }}>{t('checkerHint')}</p>
          </div>
        )}

        {medicacao.porValidar && (
          <div role="alert" className="rounded-lg border-2 border-amber-400 bg-amber-50 text-xs text-amber-900" style={{ padding: '10px 12px' }}>
            <div className="font-bold" style={{ marginBottom: '4px' }}>{t('notValidatedWarning')}</div>
            <textarea value={justificacao} onChange={(e) => setJustificacao(e.target.value)} rows={2} maxLength={500}
              placeholder={t('notValidatedPlaceholder')} aria-label={t('notValidatedLabel')}
              className="w-full rounded border border-amber-300 bg-white text-xs" style={{ padding: '6px 8px' }} />
          </div>
        )}

        {condicaoFalha && (
          <div role="alert" className="rounded-lg border-2 border-amber-400 bg-amber-50 text-xs text-amber-900" style={{ padding: '10px 12px' }}>
            <div className="font-bold" style={{ marginBottom: '4px' }}>{t('conditionWarning')}</div>
            <textarea value={justCondicao} onChange={(e) => setJustCondicao(e.target.value)} rows={2} maxLength={500}
              placeholder={t('conditionPlaceholder')} aria-label={t('conditionLabel')}
              className="w-full rounded border border-amber-300 bg-white text-xs" style={{ padding: '6px 8px' }} />
          </div>
        )}

        {medicacao.infusao && (
          <label className="text-xs text-slate-600 flex flex-col gap-1">
            {t('infusedVolume')}
            <input type="number" min={0} max={medicacao.infusao.volumeMl} value={volume} onChange={(e) => setVolume(e.target.value)}
              placeholder={t('infusedVolumeAll', { ml: medicacao.infusao.volumeMl })} aria-invalid={!volumeOk}
              className={`rounded border text-sm ${volumeOk ? 'border-slate-200' : 'border-red-400'}`} style={{ padding: '6px 8px' }} />
          </label>
        )}

        {extra}

        {/* 5 certos */}
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '4px' }}>{t('fiveRights')}</legend>
          {CERTOS.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={!!marcados[c.id]}
                onChange={(e) => setMarcados((m) => ({ ...m, [c.id]: e.target.checked }))}
              />
              {t(`right.${c.id}`)}
              {c.id === 'hora' && hora && desvioMin != null && (
                <span className={`text-xs font-semibold ${Math.abs(desvioMin) > 60 ? 'text-red-700' : 'text-slate-500'}`}>
                  — {t('dueVsNow', { prevista: hora, agora: momentoAto.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }), desvio: `${desvioMin >= 0 ? '+' : '−'}${Math.abs(desvioMin)}` })}
                </span>
              )}
            </label>
          ))}
        </fieldset>

        {/* UX-09: dada antes de registar? A hora do ato, não a do clique. */}
        <HoraDoAtoCampo valor={horaAto} onChange={setHoraAto} />

        <label className="text-xs text-slate-600 flex flex-col gap-1">
          {t('notes')}
          <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} maxLength={500}
            className="rounded border border-slate-200 text-sm" style={{ padding: '6px 8px' }} />
        </label>
      </div>
    </Modal>
  );
}
