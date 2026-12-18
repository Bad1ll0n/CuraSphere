import React, { useState, useCallback } from 'react';
import {
  View, Text, FlatList, TouchableOpacity,
  ActivityIndicator, RefreshControl, Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import api from '../lib/api';
import { Utilizador } from '../lib/auth';

import { registarFalhaSilenciosa } from '../lib/erros';
import ErroCarregamento from '../components/ErroCarregamento';
import type { HoraDoAto, LinhaMar } from '@org/shared';
import { administradaHoje, detalheDose, justificacaoPedida, type CampoJustificacao } from '../lib/mar';
import ModalCincoCertos, { type MedicacaoAConfirmar } from '../components/ModalCincoCertos';
import { corpoAdministracao } from '../lib/administracao';
import { enviarOuEnfileirar } from '../lib/mutation-queue';
import { useNetworkStatus } from '../lib/network';
import ModalMotivo from './doente-detalhe/modals/ModalMotivo';
import i18n from '../lib/i18n';
import { estilosTematicos, LETRA, useEsquema } from '../lib/tema';

/**
 * ARQ-12: a forma vem do contrato partilhado com a api. Antes este ecrã lia
 * `medicamentoNome`, `horarios` e `administradoHoje`, que a api nunca devolveu: o nome do
 * medicamento aparecia em branco e nada aparecia como administrado.
 */
type MedicacaoMAR = LinhaMar & { administradoHoje: boolean };

interface Props { utilizador: Utilizador; onVoltar: () => void }

const viaCor: Record<string, string> = {
  oral: '#3b82f6', ev: '#8b5cf6', im: '#f97316', sc: '#06b6d4',
  sl: '#ec4899', topico: '#22c55e', inalacao: '#64748b',
};

export default function MARScreen({ utilizador, onVoltar }: Props) {
  useEsquema(); // UX-24: volta a desenhar quando o telemóvel muda de claro para escuro
  const { t } = useTranslation();
  const [medicacoes, setMedicacoes] = useState<MedicacaoMAR[]>([]);
  const [loading, setLoading] = useState(true);
  const [aConfirmar, setAConfirmar] = useState<MedicacaoMAR | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filtro, setFiltro] = useState<'pendentes' | 'todas'>('pendentes');
  const [erroCarga, setErroCarga] = useState(false);
  const isOnline = useNetworkStatus();
  // O servidor pede uma justificação (409): por validar, SOS fora dos limites ou condição por cumprir.
  const [porJustificar, setPorJustificar] = useState<null | { id: string; corpo: object; campo: CampoJustificacao; motivo: string }>(null);

  // A6: o `catch` vazio fazia uma falha de rede terminar em "Todas as medicações
  // administradas", com um visto verde — o pior falso negativo possível num MAR.
  const carregar = async () => {
    try {
      setErroCarga(false);
      const { data } = await api.get('/medicacao/mar');
      const linhas: LinhaMar[] = data?.data ?? data ?? [];
      setMedicacoes(linhas.map((m) => ({ ...m, administradoHoje: administradaHoje(m) })));
    } catch (e) {
      registarFalhaSilenciosa('MARScreen.carregar', e);
      setErroCarga(true);
    } finally { setLoading(false); setRefreshing(false); }
  };

  useFocusEffect(useCallback(() => { carregar(); }, []));

  // PROD-16: administrar passa pela lista dos 5 certos (atestação), com a hora do ato.
  // FE-04 (revisão da equipa, 14/12): o MAR do telemóvel fazia `api.post` directo — sem
  // Idempotency-Key nem fila: com a API em baixo ou a rede a cair a meio, a administração
  // perdia-se, ou repetir gravava-a duas vezes. Agora segue o caminho dos outros ecrãs.
  const enviarAdministracao = async (id: string, corpo: object) => {
    try {
      if (await enviarOuEnfileirar({ method: 'POST', url: `/medicacao/${id}/administrar`, body: corpo }, isOnline) === 'em-fila') {
        Alert.alert(t('mar.queuedTitle'), t('mar.queuedBody'));
      }
      await carregar();
    } catch (e: any) {
      const pedida = justificacaoPedida(e);
      if (pedida) {
        setPorJustificar({ id, corpo, ...pedida });
        return;
      }
      registarFalhaSilenciosa('MARScreen.administrar', e);
      const motivo = e?.response?.data?.message ?? t('mar.recordFallback');
      Alert.alert(t('administer.notRecordedTitle'), `${motivo}\n\n${t('administer.checkRecord')}`);
    }
  };

  const administrar = async ({ id }: MedicacaoAConfirmar, hora: HoraDoAto) => {
    const linha = aConfirmar;
    setAConfirmar(null);
    if (!linha) return;
    // A hora do ATO é capturada aqui, na confirmação — não quando a fila for enviada.
    await enviarAdministracao(id, corpoAdministracao(linha.doente.id, { atestado: true }, new Date(), hora));
  };

  if (loading) return <View style={s.centro}><ActivityIndicator size="large" color="#2563eb" /></View>;

  const filtradas = filtro === 'pendentes'
    ? medicacoes.filter(m => !m.administradoHoje)
    : medicacoes;

  const pendentes = filtradas.filter(m => !m.administradoHoje).length;

  return (
    <View style={s.container}>
      <ModalCincoCertos medicacao={aConfirmar} doente={{ nome: aConfirmar?.doente.nome ?? '' }} offline={!isOnline}
        onConfirmar={administrar} onCancelar={() => setAConfirmar(null)} />
      <ModalMotivo
        visible={!!porJustificar}
        titulo={t(porJustificar?.campo === 'justificacaoNaoValidada' ? 'mar.firstDoseTitle' : 'mar.justifyTitle')}
        descricao={porJustificar?.campo === 'justificacaoNaoValidada' ? t('mar.firstDoseBody') : porJustificar?.motivo ?? ''}
        rotulo={t(porJustificar?.campo === 'justificacaoNaoValidada' ? 'mar.firstDoseLabel' : 'mar.justifyLabel')}
        botao={t(porJustificar?.campo === 'justificacaoNaoValidada' ? 'mar.firstDoseButton' : 'mar.justifyButton')}
        minimo={10}
        onCancelar={() => setPorJustificar(null)}
        onConfirmar={(texto) => {
          const p = porJustificar;
          setPorJustificar(null);
          if (p) void enviarAdministracao(p.id, { ...p.corpo, [p.campo]: texto });
        }}
      />
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={i18n.t('a11y.back')} onPress={onVoltar} style={s.voltarBtn}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitulo}>{t('mar.title')}</Text>
          <Text style={s.headerSub}>{erroCarga ? t('mar.notLoaded') : t('mar.pending', { count: pendentes })}</Text>
        </View>
      </View>

      <View style={s.filtros}>
        {([
          { key: 'pendentes', label: t('mar.filterPending') },
          { key: 'todas', label: t('mar.filterAll') },
        ] as const).map(f => (
          <TouchableOpacity accessibilityRole="button" key={f.key} style={[s.filtro, filtro === f.key && s.filtroAtivo]} onPress={() => setFiltro(f.key)}>
            <Text style={[s.filtroTexto, filtro === f.key && s.filtroTextoAtivo]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList // PERF-17: virtualizada (antes ScrollView + map montava todas as linhas)
        data={erroCarga ? [] : filtradas}
        keyExtractor={(m) => m.id}
        initialNumToRender={8}
        windowSize={7}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); carregar(); }} />}
        ListEmptyComponent={erroCarga ? (
          <ErroCarregamento
              texto={t('mar.loadError')}
              onTentarNovamente={() => { setLoading(true); carregar(); }}
            />
        ) : (
            <View style={s.vazio}>
              <Ionicons name="checkmark-circle-outline" size={48} color="#22c55e" />
              <Text style={s.vazioTexto}>{t('mar.allGiven')}</Text>
            </View>
        )}
        ListFooterComponent={<View style={{ height: 32 }} />}
        renderItem={({ item: m }) => {
            const corVia = viaCor[m.via] ?? '#64748b';
            return (
              <View key={m.id} style={[s.cartao, m.administradoHoje && s.cartaoAdministrado]}>
                <View style={s.cartaoTopo}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.medicamentoNome}>{m.nome}</Text>
                    <Text style={s.doenteNome}>{m.doente.nome}</Text>
                    {m.doente.cama && (
                      <Text style={s.cama}>{t('mar.bed', { cama: `${m.doente.cama.quarto}/${m.doente.cama.numero}` })}</Text>
                    )}
                  </View>
                  {m.administradoHoje
                    ? <Ionicons name="checkmark-circle" size={24} color="#22c55e" />
                    : <Ionicons name="time-outline" size={22} color="#f59e0b" />
                  }
                </View>

                <View style={s.tags}>
                  <View style={[s.tag, { backgroundColor: corVia + '22' }]}>
                    <Text style={[s.tagTexto, { color: corVia }]}>{m.via.toUpperCase()}</Text>
                  </View>
                  <View style={[s.tag, { backgroundColor: '#f1f5f9' }]}>
                    <Text style={s.tagTexto}>{m.dose}</Text>
                  </View>
                  <View style={[s.tag, { backgroundColor: '#f1f5f9' }]}>
                    <Text style={s.tagTexto}>{m.frequencia}</Text>
                  </View>
                </View>


                {detalheDose(m).map((l) => <Text key={l} style={s.doenteNome}>{l}</Text>)}
                {/* CLI-06: uma perfusão inicia-se e vigia-se no computador (ritmo, saco, balanço), não com uma dose. */}
                {!m.administradoHoje && m.perfusao && <Text style={s.perfusao}>{t('mar.infusion')}</Text>}
                {!m.administradoHoje && !m.perfusao && (
                  <TouchableOpacity accessibilityRole="button"
                    style={s.btnAdministrar}
                    onPress={() => setAConfirmar(m)}
                  >
                    <Ionicons name="medical-outline" size={15} color="#1d4ed8" />
                    <Text style={s.btnAdministrarTexto}>{t('mar.administer')}</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
        }}
      />
    </View>
  );
}

const s = estilosTematicos((c) => ({
  container: { flex: 1, backgroundColor: c.fundo },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { backgroundColor: '#2563eb', paddingTop: 52, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  voltarBtn: { padding: 4 },
  headerTitulo: { fontSize: 20, fontWeight: '700', color: '#fff' },
  headerSub: { fontSize: 13, color: '#bfdbfe', marginTop: 2 },
  filtros: { flexDirection: 'row', padding: 12, gap: 8, backgroundColor: c.superficie, borderBottomWidth: 1, borderBottomColor: c.borda },
  filtro: { flex: 1, paddingVertical: 7, borderRadius: 20, backgroundColor: c.fundo, alignItems: 'center' },
  filtroAtivo: { backgroundColor: '#2563eb' },
  filtroTexto: { fontSize: LETRA.corpo, fontWeight: '600', color: c.textoTenue },
  filtroTextoAtivo: { color: '#fff' },
  vazio: { padding: 60, alignItems: 'center', gap: 12 },
  vazioTexto: { color: c.textoTenue, fontSize: 15 },
  cartao: { backgroundColor: c.superficie, marginHorizontal: 16, marginTop: 12, borderRadius: 14, padding: 14, shadowColor: '#000', shadowOpacity: 0.05, shadowOffset: { width: 0, height: 2 }, shadowRadius: 6, elevation: 2 },
  cartaoAdministrado: { opacity: 0.65 },
  cartaoTopo: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  medicamentoNome: { fontSize: 15, fontWeight: '700', color: c.texto },
  doenteNome: { fontSize: LETRA.corpo, color: c.textoSecundario, marginTop: 2 },
  cama: { fontSize: 13, color: c.textoTenue, marginTop: 1 },
  tags: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 4 },
  tag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20 },
  tagTexto: { fontSize: LETRA.corpo, fontWeight: '600', color: c.textoSecundario },
  perfusao: { fontSize: 13, color: c.textoSecundario, marginTop: 8 },
  horarios: { fontSize: 13, color: c.textoTenue, marginTop: 4 },
  btnAdministrar: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#dbeafe', paddingVertical: 8, borderRadius: 10, justifyContent: 'center', marginTop: 10 },
  btnAdministrarTexto: { color: '#1d4ed8', fontWeight: '700', fontSize: LETRA.corpo },
}));
