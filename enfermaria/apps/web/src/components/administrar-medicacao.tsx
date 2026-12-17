'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/modal';
import { FaixaAlergias, type AlergiaResumo } from '@/components/faixa-alergias';
import { LeituraBcma, LEITURA_VAZIA, camposLeitura, leituraBloqueia, type EstadoLeitura } from '@/components/leitura-bcma';
import { Button } from '@/components/ui';
import { DoseEsquemaInsulina } from '@/components/dose-esquema-insulina';

export interface MedicacaoAAdministrar {
  medicacaoId: string;
  nome: string;
  dose: string;
  via?: string | null;
  frequencia?: string | null;
  /** Hora planeada da toma (ISO), quando vem de uma grelha. */
  hora?: string | null;
  altoRisco?: boolean;
}

export interface DoenteAAdministrar {
  id: string;
  nome: string;
  numeroProcesso?: string | null;
  dataNascimento?: string | null;
  cama?: string | null;
  alergias?: AlergiaResumo[] | null;
}

export interface ConfirmacaoAdministracao {
  atestadoPeloEnfermeiro: true;
  observacoes?: string;
  /** CLI-02: insulina por esquema — as unidades calculadas pela glicemia (o servidor confere). */
  dose?: string;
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
}: {
  aberto: boolean;
  medicacao: MedicacaoAAdministrar | null;
  doente: DoenteAAdministrar | null;
  aGravar: boolean;
  onCancelar: () => void;
  onConfirmar: (c: ConfirmacaoAdministracao) => void;
}) {
  const t = useTranslations('administer');
  const tc = useTranslations('common');
  const [marcados, setMarcados] = useState<Record<string, boolean>>({});
  const [duplaVerificacao, setDuplaVerificacao] = useState(false);
  const [segundoVerificador, setSegundoVerificador] = useState('');
  const [leitura, setLeitura] = useState<EstadoLeitura>(LEITURA_VAZIA);
  const [doseEsquema, setDoseEsquema] = useState<number | null | undefined>(undefined);
  const aoDose = useCallback((u: number | null | undefined) => setDoseEsquema(u), []);

  useEffect(() => {
    if (aberto) { setMarcados({}); setDuplaVerificacao(false); setSegundoVerificador(''); setLeitura(LEITURA_VAZIA); setDoseEsquema(undefined); }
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
  const altoRiscoOk = !medicacao.altoRisco || (duplaVerificacao && segundoVerificador.trim().length >= 3);
  const pode = todosCertos && altoRiscoOk && !aGravar && !leituraBloqueia(leitura) && doseEsquema !== null;
  const nasc = doente.dataNascimento ? new Date(doente.dataNascimento).toLocaleDateString('pt-PT') : null;
  const hora = medicacao.hora
    ? new Date(medicacao.hora).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })
    : null;

  const confirmar = () => {
    if (!pode) return;
    onConfirmar({
      atestadoPeloEnfermeiro: true,
      ...camposLeitura(leitura),
      ...(doseEsquema ? { dose: `${doseEsquema} UI` } : {}),
      ...(medicacao.altoRisco
        ? { observacoes: `Alto risco — dupla verificação com ${segundoVerificador.trim()}` }
        : {}),
    });
  };

  return (
    <Modal isOpen={aberto} onClose={onCancelar} titulo={t('title')} maxWidth="520px">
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

        <FaixaAlergias alergias={doente.alergias ?? null} compacta />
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
        </div>

        {medicacao.altoRisco && (
          <div role="alert" className="rounded-lg border-2 border-red-400 bg-red-50 text-xs text-red-900" style={{ padding: '10px 12px' }}>
            <div className="font-bold" style={{ marginBottom: '6px' }}>{t('highRisk')}</div>
            <label className="flex items-start gap-2" style={{ marginBottom: '6px' }}>
              <input type="checkbox" checked={duplaVerificacao} onChange={(e) => setDuplaVerificacao(e.target.checked)} />
              <span>{t('doubleCheck')}</span>
            </label>
            <input
              value={segundoVerificador}
              onChange={(e) => setSegundoVerificador(e.target.value)}
              placeholder={t('checkerPlaceholder')}
              aria-label={t('checkerLabel')}
              className="w-full rounded border border-red-200 bg-white text-xs"
              style={{ padding: '6px 8px' }}
            />
          </div>
        )}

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
            </label>
          ))}
        </fieldset>

        <div className="flex gap-3" style={{ marginTop: '4px' }}>
          <Button variant="secondary" className="flex-1"
            onClick={onCancelar}
            style={{ padding: '11px', minHeight: '44px' }}>
            {tc('cancel')}
          </Button>
          <button
            onClick={confirmar}
            disabled={!pode}
            className="flex-1 bg-emerald-600 text-white text-sm font-semibold rounded-xl hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ padding: '11px', minHeight: '44px' }}>
            {aGravar ? t('recording') : t('record_')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
