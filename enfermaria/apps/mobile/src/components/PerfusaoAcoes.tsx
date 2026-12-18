import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { HORA_DO_ATO_AGORA, horaOuDia, numeroPt, type HoraDoAto, type ResumoPerfusao } from '@org/shared';
import { corpoAdministracao } from '../lib/administracao';
import { atosPossiveis, corpoDoAto, eAtoDeSaco, pedeDupla, podeGravar, ritmoAceite, textoObrigatorio, titulavel, umaCasaDecimal, type AtoPerfusao, type FormularioAto } from '../lib/perfusoes';
import { estilosTematicos, LETRA, useEsquema } from '../lib/tema';
import CampoTexto from './CampoTexto';
import FolhaModal from './FolhaModal';
import HoraDoAtoCampo from './HoraDoAtoCampo';
import ModalCincoCertos from './ModalCincoCertos';
import { useRegistoClinico } from './useRegistoClinico';

interface Props {
  p: ResumoPerfusao;
  medicacao: { id: string; nome: string; dose: string; frequencia?: string; estadoValidacao?: string | null };
  doente: { id: string; nome: string; numeroProcesso?: string | null };
  papel: string;
  /** Depois de um registo (enviado ou em fila). */
  onRegistado: () => void;
}

/**
 * CLI-06 no telemóvel: o estado de uma perfusão e os registos de enfermagem à cabeceira. Começar e
 * mudar de saco passam pelos 5 certos; em alto risco, um colega confirma (também ao mudar o ritmo).
 */
export default function PerfusaoAcoes({ p, medicacao, doente, papel, onRegistado }: Props) {
  useEsquema();
  const { t } = useTranslation();
  const { registar, perguntas, ocupado, isOnline } = useRegistoClinico();
  const [ato, setAto] = useState<AtoPerfusao | null>(null);
  const [volume, setVolume] = useState('');
  const rejeitada = medicacao.estadoValidacao === 'rejeitada';
  const minutos = p.sacoAcabaEm ? Math.round((new Date(p.sacoAcabaEm).getTime() - Date.now()) / 60_000) : null;

  const enviar = async (a: AtoPerfusao, corpo: object) => {
    setAto(null);
    if (await registar({ url: `/perfusoes/${p.id}/${a}`, corpo, nome: medicacao.nome, altoRisco: pedeDupla(a, p) })) onRegistado();
  };
  const porSaco = (hora: HoraDoAto) => {
    if (!ato) return;
    const v = ato === 'mudar-saco' && p.estado === 'a_correr' && volume.trim() ? Number(volume.trim().replace(',', '.')) : null;
    void enviar(ato, { ...corpoAdministracao(doente.id, { atestado: true }, new Date(), hora), ...(v != null ? { volumeBombaMl: v } : {}) });
  };

  return (
    <View style={s.caixa}>
      <View style={s.etiquetas}>
        <Text style={[s.etiqueta, p.estado === 'a_correr' ? s.bem : p.estado === 'parada' ? s.mal : s.atencao]}>
          {t(`infusion.state.${p.estado}`)}{p.estado === 'a_correr' && p.ritmoAtualMlH ? ` · ${numeroPt(p.ritmoAtualMlH)} mL/h` : ''}
        </Text>
        {p.altoRisco && <Text style={[s.etiqueta, s.mal]}>{t('infusion.highRisk')}</Text>}
        {rejeitada && <Text style={[s.etiqueta, s.mal]}>{t('infusion.rejected')}</Text>}
        {p.ritmoPorAplicar && <Text style={[s.etiqueta, s.mal]}>{t('infusion.rateToApply', { ritmo: numeroPt(p.ritmoPrescritoMlH) })}</Text>}
        {p.verificacaoEmFalta && <Text style={[s.etiqueta, s.atencao]}>{t('infusion.checkDue')}</Text>}
        {minutos != null && p.sacoAcabaEm && (
          <Text style={[s.etiqueta, minutos <= 60 ? s.mal : s.neutro]}>
            {minutos <= 0 ? t('infusion.bagEmpty') : t('infusion.bagEnds', { hora: horaOuDia(p.sacoAcabaEm) })}
          </Text>
        )}
      </View>
      <View style={s.botoes}>
        {atosPossiveis(p, papel, rejeitada).map((b) => {
          const desativado = b.desativado || ocupado;
          return (
            <TouchableOpacity key={b.ato} accessibilityRole="button" accessibilityState={{ disabled: desativado }} disabled={desativado}
              accessibilityLabel={`${t(`infusion.act.${b.ato}`)}: ${medicacao.nome}`}
              style={[s.botao, b.destaque && s.botaoForte, desativado && s.desativado]} onPress={() => { setVolume(''); setAto(b.ato); }}>
              <Text style={[s.botaoTexto, b.destaque && s.botaoForteTexto, b.ato === 'terminar' && s.terminarTexto]}>{t(`infusion.act.${b.ato}`)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ModalCincoCertos
        medicacao={ato && eAtoDeSaco(ato) ? { ...medicacao, via: 'IV', altoRisco: p.altoRisco } : null}
        doente={doente} offline={!isOnline} valido={umaCasaDecimal(volume)}
        extra={ato === 'mudar-saco' && p.estado === 'a_correr' ? <CampoVolume valor={volume} onChange={setVolume} /> : undefined}
        onConfirmar={(_, hora) => porSaco(hora)} onCancelar={() => setAto(null)} />
      {ato && !eAtoDeSaco(ato) && (
        <FolhaDoAto ato={ato} p={p} nome={medicacao.nome} doente={doente.nome} offline={!isOnline} onCancelar={() => setAto(null)} onGravar={(c) => void enviar(ato, c)} />
      )}
      {perguntas}
    </View>
  );
}

function CampoVolume({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return <CampoTexto rotulo={t('infusion.pumpVolume')} placeholder={t('infusion.pumpVolumePlaceholder')} valor={valor} onChange={(v) => onChange(v.replace(/[^0-9.,]/g, ''))}
    keyboardType="decimal-pad" maxLength={7} erro={umaCasaDecimal(valor) ? null : t('infusion.oneDecimal')} />;
}

function FolhaDoAto({ ato, p, nome, doente, offline, onCancelar, onGravar }: {
  ato: AtoPerfusao; p: ResumoPerfusao; nome: string; doente: string; offline: boolean; onCancelar: () => void; onGravar: (corpo: object) => void;
}) {
  const { t } = useTranslation();
  const [f, setF] = useState<FormularioAto>({ corre: null, ritmo: numeroPt(p.ritmoPrescritoMlH), volume: '', texto: '', hora: HORA_DO_ATO_AGORA });
  const mudar = (x: Partial<FormularioAto>) => setF((a) => ({ ...a, ...x }));
  const obrigatorio = textoObrigatorio(ato, f);
  const dupla = pedeDupla(ato, p);
  return (
    <FolhaModal titulo={t(`infusion.act.${ato}`)} botao={t('infusion.record')} perigo={ato === 'terminar'}
      pronto={podeGravar(ato, p, f) && !(dupla && offline)} onCancelar={onCancelar} onConfirmar={() => onGravar(corpoDoAto(ato, p, f))}>
      <Text style={s.doente}>{doente}</Text>
      <Text style={s.detalhe}>{nome}{p.ritmoAtualMlH ? ` · ${numeroPt(p.ritmoAtualMlH)} mL/h` : ''}</Text>

      {ato === 'verificar' && (
        <>
          <Text style={s.pergunta}>{t('infusion.running')}</Text>
          <View style={s.botoes}>
            {[true, false].map((v) => (
              <TouchableOpacity key={String(v)} accessibilityRole="radio" accessibilityState={{ checked: f.corre === v }}
                style={[s.opcao, f.corre === v && (v ? s.opcaoSim : s.opcaoNao)]} onPress={() => mudar({ corre: v })}>
                <Text style={[s.opcaoTexto, f.corre === v && s.opcaoEscolhida]}>{t(v ? 'infusion.runningYes' : 'infusion.runningNo')}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}
      {ato === 'ritmo' && (titulavel(p)
        ? <CampoTexto rotulo={t('infusion.rateRange', { min: numeroPt(p.ritmoMinMlH ?? 0), max: numeroPt(p.ritmoMaxMlH ?? 0) })} valor={f.ritmo}
            onChange={(v) => mudar({ ritmo: v.replace(/[^0-9.,]/g, '') })} keyboardType="decimal-pad" maxLength={6}
            erro={ritmoAceite(f.ritmo, p) ? null : umaCasaDecimal(f.ritmo) ? t('infusion.rateRange', { min: numeroPt(p.ritmoMinMlH ?? 0), max: numeroPt(p.ritmoMaxMlH ?? 0) }) : t('infusion.oneDecimal')} />
        : <Text style={s.pergunta}>{t('infusion.ratePrescribed', { ritmo: numeroPt(p.ritmoPrescritoMlH) })}</Text>)}
      {dupla && <Text style={s.alerta}>{t(offline ? 'doubleCheck.offline' : 'doubleCheck.next')}</Text>}

      {p.estado === 'a_correr' && <CampoVolume valor={f.volume} onChange={(volume) => mudar({ volume })} />}
      <CampoTexto multiline maxLength={300} valor={f.texto} onChange={(texto) => mudar({ texto })}
        rotulo={ato === 'terminar' ? t('infusion.endReason') : obrigatorio ? t('infusion.notRunningReason') : t('infusion.notes')} />
      <HoraDoAtoCampo valor={f.hora} onChange={(hora) => mudar({ hora })} />
    </FolhaModal>
  );
}

const s = estilosTematicos((c) => ({
  caixa: { marginTop: 8, gap: 8 },
  etiquetas: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  etiqueta: { fontSize: 13, fontWeight: '600', borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  bem: { color: c.sucesso, borderColor: c.sucesso },
  mal: { color: c.perigo, borderColor: c.perigo },
  atencao: { color: c.aviso, borderColor: c.aviso },
  neutro: { color: c.textoSecundario, borderColor: c.borda },
  botoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  botao: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: c.borda, borderRadius: 10, paddingHorizontal: 14 },
  botaoForte: { backgroundColor: c.acento, borderColor: c.acento },
  botaoTexto: { fontSize: LETRA.corpo, fontWeight: '600', color: c.texto },
  botaoForteTexto: { color: c.sobreAcento },
  terminarTexto: { color: c.perigo },
  desativado: { opacity: 0.45 },
  doente: { fontSize: LETRA.corpo, fontWeight: '700', color: c.texto },
  detalhe: { fontSize: 13, color: c.textoSecundario },
  pergunta: { fontSize: LETRA.corpo, fontWeight: '600', color: c.texto },
  alerta: { fontSize: 13, fontWeight: '600', color: c.perigo },
  opcao: { flex: 1, minHeight: 48, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: c.borda, borderRadius: 10 },
  opcaoSim: { backgroundColor: c.sucesso, borderColor: c.sucesso },
  opcaoNao: { backgroundColor: c.perigo, borderColor: c.perigo },
  opcaoTexto: { fontSize: LETRA.corpo, fontWeight: '600', color: c.texto },
  opcaoEscolhida: { color: c.sobreAcento },
}));
