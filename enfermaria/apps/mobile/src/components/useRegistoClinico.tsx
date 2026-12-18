import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { registarFalhaSilenciosa } from '../lib/erros';
import type { CampoJustificacao } from '../lib/mar';
import { useNetworkStatus } from '../lib/network';
import { registarAto, type AtoClinico, type AvisoCodigo, type CodigoColega } from '../lib/registo-clinico';
import ModalMotivo from '../screens/doente-detalhe/modals/ModalMotivo';
import ModalDuplaVerificacao from './ModalDuplaVerificacao';

/** O iOS não mostra uma folha enquanto a anterior (os 5 certos) ainda está a fechar. */
const ESPERA_FOLHA_MS = Platform.OS === 'ios' ? 500 : 0;

type Pergunta =
  | { tipo: 'codigo'; nome: string; aviso?: AvisoCodigo; responder: (c: CodigoColega | null) => void }
  | { tipo: 'justificacao'; campo: CampoJustificacao; motivo: string; responder: (t: string | null) => void };

/**
 * O mesmo registo em todos os ecrãs (MAR, ficha, leitor, perfusões, contenção): envia ou põe em
 * fila, pede o colega e as justificações que o servidor exigir, e diz o que aconteceu quando não
 * ficou registado. Devolve `enviado`, `em-fila` ou `null` (não ficou). O ecrã desenha `perguntas`.
 */
export function useRegistoClinico() {
  const { t } = useTranslation();
  const isOnline = useNetworkStatus();
  const online = useRef(isOnline);
  useEffect(() => { online.current = isOnline; }, [isOnline]);
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const aCorrer = useRef(false);
  const colega = useRef(''); // se for preciso outro código, o número do colega já lá está

  const registar = useCallback(async (ato: AtoClinico): Promise<'enviado' | 'em-fila' | null> => {
    if (aCorrer.current) return null; // um ato de cada vez: dois toques não são duas administrações
    aCorrer.current = true;
    colega.current = '';
    setOcupado(true);
    const perguntar = <T,>(criar: (responder: (r: T | null) => void) => Pergunta) =>
      new Promise<T | null>((resolve) => {
        setTimeout(() => setPergunta(criar((r) => { setPergunta(null); resolve(r); })), ESPERA_FOLHA_MS);
      });
    try {
      const r = await registarAto(ato, {
        online: () => online.current,
        pedirCodigo: (p) => perguntar<CodigoColega>((responder) => ({ tipo: 'codigo', ...p, responder })),
        pedirJustificacao: (p) => perguntar<string>((responder) => ({ tipo: 'justificacao', ...p, responder })),
      });
      if (r.estado === 'em-fila') { Alert.alert(t('mar.queuedTitle'), t('mar.queuedBody')); return 'em-fila'; }
      if (r.estado === 'enviado') {
        const avisos = (r.dados as { avisos?: string[] } | null | undefined)?.avisos;
        if (avisos?.length) Alert.alert(t('infusion.noticeTitle'), avisos.join('\n\n'));
        return 'enviado';
      }
      if (r.estado === 'erro') {
        registarFalhaSilenciosa('registo-clinico', r.erro);
        const msg = (r.erro as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
        const motivo = r.incerto ? t('doubleCheck.uncertain') : Array.isArray(msg) ? msg.join('\n') : msg ?? t('administer.notRecordedFallback');
        Alert.alert(t('administer.notRecordedTitle'), motivo);
      } else if (r.incerto) Alert.alert(t('administer.notRecordedTitle'), t('doubleCheck.uncertain'));
      else if (r.estado === 'sem-ligacao') Alert.alert(t('doubleCheck.offlineTitle'), t(ato.exigeRede ? 'doubleCheck.needsNetwork' : 'doubleCheck.offline'));
      return null;
    } catch (e) {
      // A fila recusou guardar (cheia, sem sessão): o registo não ficou em lado nenhum.
      registarFalhaSilenciosa('registo-clinico', e);
      Alert.alert(t('administer.notRecordedTitle'), (e as Error)?.message || t('administer.notRecordedFallback'));
      return null;
    } finally {
      aCorrer.current = false;
      setOcupado(false);
    }
  }, [t]);

  const porValidar = pergunta?.tipo === 'justificacao' && pergunta.campo === 'justificacaoNaoValidada';
  const perguntas = pergunta?.tipo === 'codigo'
    ? <ModalDuplaVerificacao pedido={pergunta} numeroInicial={colega.current} onCancelar={() => pergunta.responder(null)}
        onConfirmar={(c) => { colega.current = c.segundoVerificadorNumero; pergunta.responder(c); }} />
    : pergunta?.tipo === 'justificacao' ? (
      <ModalMotivo visible minimo={10}
        titulo={t(porValidar ? 'mar.firstDoseTitle' : 'mar.justifyTitle')}
        descricao={porValidar ? t('mar.firstDoseBody') : pergunta.motivo}
        rotulo={t(porValidar ? 'mar.firstDoseLabel' : 'mar.justifyLabel')}
        botao={t(porValidar ? 'mar.firstDoseButton' : 'mar.justifyButton')}
        onCancelar={() => pergunta.responder(null)} onConfirmar={pergunta.responder} />
    ) : null;

  return { registar, perguntas, ocupado, isOnline };
}
