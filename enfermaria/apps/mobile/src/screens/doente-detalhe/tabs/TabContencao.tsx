import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { HORA_DO_ATO_AGORA, PONTOS_VIGILANCIA_CONTENCAO, VALIDADE_MAXIMA_CONTENCAO_H, estadoHoraDoAto, instanteDoAto, type HoraDoAto } from '@org/shared';
import CampoTexto from '../../../components/CampoTexto';
import ErroCarregamento from '../../../components/ErroCarregamento';
import FolhaModal from '../../../components/FolhaModal';
import HoraDoAtoCampo from '../../../components/HoraDoAtoCampo';
import { useRegistoClinico } from '../../../components/useRegistoClinico';
import api from '../../../lib/api';
import { corpoVigilancia, pontosAlterados, vigilanciaPronta, type Contencao, type Pontos } from '../../../lib/contencao';
import { registarFalhaSilenciosa } from '../../../lib/erros';
import { estilosTematicos, LETRA, useEsquema } from '../../../lib/tema';
import ModalMotivo from '../modals/ModalMotivo';
import { shared } from '../styles';

interface Props { doenteId: string; papel: string }

const quando = (d: string) => new Date(d).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/**
 * CLI-08 no telemóvel: a contenção em curso e a vigilância à cabeceira (circulação, pele,
 * hidratação, eliminação). Prescrever continua a fazer-se no computador.
 */
export default function TabContencao({ doenteId, papel }: Props) {
  useEsquema();
  const { t } = useTranslation();
  const { registar, perguntas, ocupado } = useRegistoClinico();
  const [lista, setLista] = useState<Contencao[] | null>(null);
  const [erroCarga, setErroCarga] = useState(false);
  const [folha, setFolha] = useState<null | 'vigiar' | 'renovar' | 'terminar'>(null);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get(`/contencoes/doente/${doenteId}`);
      setLista(data ?? []);
      setErroCarga(false);
    } catch (e) {
      registarFalhaSilenciosa('TabContencao.carregar', e);
      setErroCarga(true);
    }
  }, [doenteId]);
  useEffect(() => { void carregar(); }, [carregar]);

  if (erroCarga) return <ErroCarregamento texto={t('restraint.loadError')} onTentarNovamente={() => { void carregar(); }} />;
  if (!lista) return <ActivityIndicator style={s.espera} />;

  const c = lista.find((x) => x.estado !== 'terminada');
  const anteriores = lista.filter((x) => x.estado === 'terminada').slice(0, 5);
  const podeVigiar = ['enfermeiro', 'medico'].includes(papel);
  const ultima = c?.vigilancias[0];

  const enviar = async (acao: 'vigilancia' | 'renovar' | 'terminar', corpo: object) => {
    setFolha(null);
    if (c && await registar({ url: `/contencoes/${c.id}/${acao}`, corpo, exigeRede: acao === 'renovar' })) await carregar();
  };
  const botao = (acao: 'vigiar' | 'renovar' | 'terminar', texto: string, destaque = false) => (
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: ocupado }} disabled={ocupado} style={[s.botao, destaque && s.botaoForte]} onPress={() => setFolha(acao)}>
      <Text style={[s.botaoTexto, destaque && s.botaoForteTexto]}>{texto}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={s.secao}>
      <Text style={shared.secaoTitulo}>{t('restraint.title')}</Text>
      {!c ? <Text style={s.detalhe}>{t('restraint.none')}</Text> : (
        <View style={s.cartao}>
          <Text style={s.nome}>{t(`restraint.type.${c.tipo}`)} · {c.dispositivo}</Text>
          <Text style={c.estado === 'expirada' ? s.alerta : s.bem}>{t(c.estado === 'expirada' ? 'restraint.expired' : 'restraint.active')} · {t('restraint.validUntil', { quando: quando(c.validaAte) })}</Text>
          <Text style={s.detalhe}>{c.motivo}</Text>
          {c.prescritaPor && <Text style={s.detalhe}>{t('restraint.prescribedBy', { nome: c.prescritaPor.nome, quando: quando(c.iniciadaEm) })}</Text>}
          {!c.familiaInformada && <Text style={s.alerta}>{t('restraint.familyNotInformed')}</Text>}
          <Text style={s.detalhe}>{ultima ? t('restraint.lastCheck', { quando: quando(ultima.registadaEm), nome: ultima.registadaPor?.nome ?? '' }) : t('restraint.noChecks')}</Text>
          {ultima && (
            <Text style={pontosAlterados(ultima).length ? s.alerta : s.detalhe}>
              {pontosAlterados(ultima).length ? t('restraint.altered', { pontos: pontosAlterados(ultima).map((p) => t(`restraint.point.${p}`)).join(', ') }) : t('restraint.allOk')}
              {ultima.observacoes ? ` — ${ultima.observacoes}` : ''}
            </Text>
          )}
          {c.proximaVigilancia && (
            <Text style={c.vigilanciaEmAtraso ? s.alerta : s.detalhe}>{c.vigilanciaEmAtraso ? `${t('restraint.overdue')} · ` : ''}{t('restraint.nextCheck', { quando: quando(c.proximaVigilancia) })}</Text>
          )}
          <View style={s.botoes}>
            {podeVigiar && botao('vigiar', t('restraint.recordCheck'), true)}
            {papel === 'medico' && botao('renovar', t('restraint.renew'))}
            {podeVigiar && botao('terminar', t('restraint.end'))}
          </View>
        </View>
      )}
      {anteriores.length > 0 && (
        <View style={s.anteriores}>
          <Text style={s.nome}>{t('restraint.previous')}</Text>
          {anteriores.map((a) => (
            <Text key={a.id} style={s.detalhe}>{t('restraint.past', { tipo: t(`restraint.type.${a.tipo}`), dispositivo: a.dispositivo, inicio: quando(a.iniciadaEm), fim: a.terminadaEm ? quando(a.terminadaEm) : '' })}</Text>
          ))}
        </View>
      )}

      {folha === 'vigiar' && <FolhaVigilancia onCancelar={() => setFolha(null)} onGravar={(corpo) => void enviar('vigilancia', corpo)} />}
      <ModalMotivo visible={folha === 'renovar'} titulo={t('restraint.renewTitle')} descricao={t('restraint.renewBody', { h: VALIDADE_MAXIMA_CONTENCAO_H })}
        rotulo={t('restraint.reassessment')} botao={t('restraint.renew')} minimo={10} onCancelar={() => setFolha(null)}
        onConfirmar={(motivo) => void enviar('renovar', { duracaoHoras: VALIDADE_MAXIMA_CONTENCAO_H, motivo })} />
      {folha === 'terminar' && <FolhaRetirar onCancelar={() => setFolha(null)} onGravar={(corpo) => void enviar('terminar', corpo)} />}
      {perguntas}
    </View>
  );
}

function FolhaVigilancia({ onCancelar, onGravar }: { onCancelar: () => void; onGravar: (corpo: object) => void }) {
  const { t } = useTranslation();
  const [pontos, setPontos] = useState<Pontos>({});
  const [texto, setTexto] = useState('');
  const [hora, setHora] = useState<HoraDoAto>(HORA_DO_ATO_AGORA);
  const tudoBem = PONTOS_VIGILANCIA_CONTENCAO.every((p) => pontos[p]);
  return (
    <FolhaModal titulo={t('restraint.recordCheck')} botao={t('restraint.recordCheck')} pronto={vigilanciaPronta(pontos, texto, hora)}
      onCancelar={onCancelar} onConfirmar={() => onGravar(corpoVigilancia(pontos, texto, hora))}>
      <Text style={s.detalhe}>{t('restraint.checkTitle')}</Text>
      {PONTOS_VIGILANCIA_CONTENCAO.map((p) => (
        <View key={p} style={s.ponto}>
          <Text style={s.nome}>{t(`restraint.point.${p}`)}</Text>
          <Switch accessibilityLabel={t(`restraint.point.${p}`)} value={pontos[p] === true} onValueChange={(v) => setPontos((a) => ({ ...a, [p]: v }))} />
        </View>
      ))}
      <CampoTexto multiline maxLength={300} rotulo={t(tudoBem ? 'restraint.notesOptional' : 'restraint.notesRequired')} valor={texto} onChange={setTexto} />
      <HoraDoAtoCampo valor={hora} onChange={setHora} />
    </FolhaModal>
  );
}

function FolhaRetirar({ onCancelar, onGravar }: { onCancelar: () => void; onGravar: (corpo: object) => void }) {
  const { t } = useTranslation();
  const [motivo, setMotivo] = useState('');
  const [hora, setHora] = useState<HoraDoAto>(HORA_DO_ATO_AGORA);
  return (
    <FolhaModal perigo titulo={t('restraint.endTitle')} botao={t('restraint.end')} pronto={motivo.trim().length >= 3 && estadoHoraDoAto(hora) === 'ok'}
      onCancelar={onCancelar} onConfirmar={() => onGravar({ motivo: motivo.trim(), ocorridoEm: instanteDoAto(hora) })}>
      <Text style={s.detalhe}>{t('restraint.endBody')}</Text>
      <CampoTexto multiline maxLength={200} rotulo={t('restraint.reason')} valor={motivo} onChange={setMotivo} />
      <HoraDoAtoCampo valor={hora} onChange={setHora} />
    </FolhaModal>
  );
}

const s = estilosTematicos((c) => ({
  secao: { padding: 16, gap: 12 },
  espera: { marginTop: 40 },
  cartao: { backgroundColor: c.superficie, borderRadius: 12, padding: 14, gap: 6 },
  nome: { fontSize: LETRA.corpo, fontWeight: '600', color: c.texto, flexShrink: 1 },
  detalhe: { fontSize: 14, color: c.textoSecundario },
  bem: { fontSize: 14, fontWeight: '600', color: c.sucesso },
  alerta: { fontSize: 14, fontWeight: '700', color: c.perigo },
  botoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  botao: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: c.borda, borderRadius: 10, paddingHorizontal: 14 },
  botaoForte: { backgroundColor: c.acento, borderColor: c.acento },
  botaoTexto: { fontSize: LETRA.corpo, fontWeight: '600', color: c.texto },
  botaoForteTexto: { color: c.sobreAcento },
  anteriores: { gap: 4 },
  ponto: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.borda },
}));
