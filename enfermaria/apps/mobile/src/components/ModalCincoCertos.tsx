import React, { useEffect, useState } from 'react';
import { View, Text, Switch } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CINCO_CERTOS, todosConfirmados, type Certo } from '../lib/administracao';
import { HORA_DO_ATO_AGORA, estadoHoraDoAto, type HoraDoAto } from '@org/shared';
import HoraDoAtoCampo from './HoraDoAtoCampo';
import DoseInsulina from './DoseInsulina';
import FolhaModal from './FolhaModal';
import type { CorpoInsulina } from '../lib/insulina';
import { estilosTematicos } from '../lib/tema';

export interface MedicacaoAConfirmar {
  id: string;
  nome: string;
  dose: string;
  via: string;
  frequencia?: string;
  /** FE-03: a seguir, um colega confirma — sem rede não se regista. */
  altoRisco?: boolean;
  /** Preenchido na confirmação: a dose de insulina calculada pela glicemia. */
  doseInsulina?: CorpoInsulina;
}

interface Props {
  medicacao: MedicacaoAConfirmar | null;
  doente: { nome: string; numeroProcesso?: string | null };
  offline?: boolean;
  /** Campos próprios do ato (volume da bomba na mudança de saco) e se estão bem preenchidos. */
  extra?: React.ReactNode;
  valido?: boolean;
  onConfirmar: (medicacao: MedicacaoAConfirmar, hora: HoraDoAto) => void;
  onCancelar: () => void;
}

/**
 * PROD-16 — a lista dos 5 certos percorrida à cabeceira antes de registar uma administração sem
 * leitura de código. É uma ATESTAÇÃO (o enfermeiro confirma; o sistema não comparou nada) e fica
 * registada como tal. Igual online e offline: a via offline deixou de saltar a verificação.
 */
export default function ModalCincoCertos({ medicacao, doente, offline, extra, valido = true, onConfirmar, onCancelar }: Props) {
  const { t } = useTranslation();
  const [marcados, setMarcados] = useState<Partial<Record<Certo, boolean>>>({});
  const [insulina, setInsulina] = useState<CorpoInsulina | null | undefined>(undefined);
  const [hora, setHora] = useState<HoraDoAto>(HORA_DO_ATO_AGORA);
  useEffect(() => { setMarcados({}); setHora(HORA_DO_ATO_AGORA); setInsulina(undefined); }, [medicacao?.id]);
  if (!medicacao) return null;

  const detalhe: Record<Certo, string> = {
    doente: `${doente.nome}${doente.numeroProcesso ? ` · ${doente.numeroProcesso}` : ''}`,
    medicamento: medicacao.nome,
    dose: insulina?.dose ?? medicacao.dose,
    via: medicacao.via,
    hora: medicacao.frequencia ?? '',
  };
  const pronto = todosConfirmados(marcados) && estadoHoraDoAto(hora) === 'ok' && valido && insulina !== null && !(medicacao.altoRisco && offline);

  return (
    <FolhaModal titulo={t('administer.fiveRights.title')} botao={t('administer.fiveRights.confirm')} pronto={pronto}
      onCancelar={onCancelar} onConfirmar={() => onConfirmar(insulina ? { ...medicacao, doseInsulina: insulina } : medicacao, hora)}>
      <Text style={s.ajuda}>{t('administer.fiveRights.hint')}</Text>
      <DoseInsulina medicacaoId={medicacao.id} nome={medicacao.nome} onDose={setInsulina} />
      {CINCO_CERTOS.map((c) => (
        <View key={c} style={s.linha}>
          <View style={{ flex: 1 }}>
            <Text style={s.certo}>{t(`administer.fiveRights.${c}`)}</Text>
            <Text style={s.detalhe}>{detalhe[c]}</Text>
          </View>
          <Switch
            accessibilityLabel={t(`administer.fiveRights.${c}`)}
            value={marcados[c] === true}
            onValueChange={(v) => setMarcados((m) => ({ ...m, [c]: v }))}
          />
        </View>
      ))}
      <HoraDoAtoCampo valor={hora} onChange={setHora} />
      {extra}
      {medicacao.altoRisco && <Text style={s.altoRisco}>{t(offline ? 'doubleCheck.offline' : 'doubleCheck.next')}</Text>}
      {offline && !hora.em && !medicacao.altoRisco && <Text style={s.offline}>{t('administer.fiveRights.offline')}</Text>}
    </FolhaModal>
  );
}

const s = estilosTematicos((c) => ({
  ajuda: { fontSize: 13, color: c.textoSecundario },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.borda },
  certo: { fontSize: 14, fontWeight: '600', color: c.texto },
  detalhe: { fontSize: 13, color: c.textoSecundario },
  offline: { fontSize: 13, color: '#92400e', backgroundColor: '#fef3c7', padding: 8, borderRadius: 8 },
  altoRisco: { fontSize: 13, fontWeight: '600', color: c.perigo },
}));
