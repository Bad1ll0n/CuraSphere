import React, { useState, useCallback } from 'react';
import { turnoDeEscalaEmCurso } from '@org/shared';
import {
  View, Text, ScrollView, TouchableOpacity,
  Alert, ActivityIndicator, RefreshControl, Image,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import { useFocusEffect } from '@react-navigation/native';
import api from '../lib/api';
import { Utilizador } from '../lib/auth';
import { useNetworkStatus } from '../lib/network';
import { enviarOuEnfileirar } from '../lib/mutation-queue';
import { OfflineBanner } from '../components/OfflineBanner';
import * as Haptics from 'expo-haptics';
import TabInfo from './doente-detalhe/tabs/TabInfo';
import TabTarefas from './doente-detalhe/tabs/TabTarefas';
import TabMedicacao from './doente-detalhe/tabs/TabMedicacao';
import TabNotas from './doente-detalhe/tabs/TabNotas';
import TabVitais from './doente-detalhe/tabs/TabVitais';
import TabEscalas from './doente-detalhe/tabs/TabEscalas';
import TabFeridas from './doente-detalhe/tabs/TabFeridas';
import TabIA from './doente-detalhe/tabs/TabIA';
import TabAlertas from './doente-detalhe/tabs/TabAlertas';
import ModalAlterarEstado from './doente-detalhe/modals/ModalAlterarEstado';
import ModalCriarTarefa from './doente-detalhe/modals/ModalCriarTarefa';
import ModalPrescreverMedicacao from './doente-detalhe/modals/ModalPrescreverMedicacao';
import ModalHistoricoTarefas from './doente-detalhe/modals/ModalHistoricoTarefas';
import ModalHistoricoMedicacao from './doente-detalhe/modals/ModalHistoricoMedicacao';
import ModalRegistarAlergia from './doente-detalhe/modals/ModalRegistarAlergia';
import ModalContactoEmergencia from './doente-detalhe/modals/ModalContactoEmergencia';
import ModalRegistarVitais from './doente-detalhe/modals/ModalRegistarVitais';
import ModalAltaEstruturada from './doente-detalhe/modals/ModalAltaEstruturada';
import ModalAvaliacaoEscala from './doente-detalhe/modals/ModalAvaliacaoEscala';
import ModalEditarDoente from './doente-detalhe/modals/ModalEditarDoente';
import ModalMotivo from './doente-detalhe/modals/ModalMotivo';

import { registarFalhaSilenciosa } from '../lib/erros';
import { justificacaoPedida, type CampoJustificacao } from '../lib/mar';
import i18n from '../lib/i18n';
import type { HoraDoAto } from '@org/shared';
import ModalCincoCertos, { type MedicacaoAConfirmar } from '../components/ModalCincoCertos';
import { corpoAdministracao } from '../lib/administracao';
import { estilosTematicos, LETRA, useEsquema } from '../lib/tema';
const estadoCor: Record<string, string> = {
  estavel: '#22c55e', grave: '#f97316', critico: '#ef4444', alta_prevista: '#3b82f6',
};
const estadoLabel: Record<string, string> = {
  estavel: 'Estável', grave: 'Grave', critico: 'Crítico', alta_prevista: 'Alta Prevista',
};

interface Props {
  doenteId: string;
  utilizador: Utilizador;
  onVoltar: () => void;
}

type Aba = 'info' | 'tarefas' | 'medicacao' | 'notas' | 'vitais' | 'escalas' | 'feridas' | 'ia' | 'alertas';

export default function DoenteDetalheScreen({ doenteId, utilizador, onVoltar }: Props) {
  useEsquema(); // UX-24: volta a desenhar quando o telemóvel muda de claro para escuro
  const [doente, setDoente] = useState<any>(null);
  // QA-14 (motivo de descontinuação) e QA-15 (justificação da 1.ª dose por validar).
  const [pedidoMotivo, setPedidoMotivo] = useState<null | { tipo: 'descontinuar' | CampoJustificacao; id: string; corpo?: object; motivo?: string }>(null);
  const [loading, setLoading] = useState(true);
  const [alergias, setAlergias] = useState<any[]>([]);
  // Falha ao carregar ≠ sem alergias: mantém-se o que havia e diz-se que não foi possível carregar.
  const [erroAlergias, setErroAlergias] = useState(false);
  const [contactos, setContactos] = useState<any[]>([]);
  const [alertas, setAlertas] = useState<any[]>([]);
  const [escalas, setEscalas] = useState<{ braden: any; morse: any }>({ braden: null, morse: null });
  const [sinaisVitais, setSinaisVitais] = useState<any[]>([]);
  const [loadingVitais, setLoadingVitais] = useState(false);
  const [emTurno, setEmTurno] = useState(false);
  const [nota, setNota] = useState('');
  const [gravandoNota, setGravandoNota] = useState(false);
  const [abaAtiva, setAbaAtiva] = useState<Aba>('info');
  const [alterandoEstado, setAlterandoEstado] = useState(false);
  const [modalTarefa, setModalTarefa] = useState(false);
  const [modalMed, setModalMed] = useState(false);
  const [modalHistorico, setModalHistorico] = useState(false);
  const [modalHistoricoMed, setModalHistoricoMed] = useState(false);
  const [modalAlergia, setModalAlergia] = useState(false);
  const [modalContacto, setModalContacto] = useState(false);
  const [modalVitais, setModalVitais] = useState(false);
  // PROD-16: a administração (online ou offline) passa pela lista dos 5 certos.
  const [medAConfirmar, setMedAConfirmar] = useState<MedicacaoAConfirmar | null>(null);
  const [modalAltaEstruturada, setModalAltaEstruturada] = useState(false);
  const [modalEscala, setModalEscala] = useState<'braden' | 'morse' | null>(null);
  const [modalEditarDoente, setModalEditarDoente] = useState(false);
  const [tarefasHistorico, setTarefasHistorico] = useState<any[]>([]);
  const [loadingHistorico, setLoadingHistorico] = useState(false);
  const [medHistorico, setMedHistorico] = useState<any[]>([]);
  const [loadingHistoricoMed, setLoadingHistoricoMed] = useState(false);

  const isOnline = useNetworkStatus();
  const prevAlertIdsRef = React.useRef<Set<string>>(new Set());

  const role = utilizador.role;
  const meuGrupoChave = role === 'medico' ? 'medico' : role === 'auxiliar' ? 'auxiliar' : 'enfermeiro';
  const podePrescreveMed = role === 'medico';
  const podeRegistarMed = ['enfermeiro', 'auxiliar'].includes(role);
  const podeAlterarEstado = ['enfermeiro', 'medico'].includes(role);
  const podeCriarTarefa = emTurno && ['enfermeiro', 'medico'].includes(role);
  const podeCriarNota = emTurno && ['enfermeiro', 'medico', 'auxiliar'].includes(role);
  const podeRegistarVitais = ['enfermeiro', 'auxiliar', 'medico'].includes(role);
  const podeDarAlta = role === 'medico';
  const podeEditarDoente = ['medico', 'enfermeiro', 'administrativo'].includes(role);
  const gruposDisponiveis = role === 'medico' ? ['medico', 'enfermeiro'] : role === 'auxiliar' ? ['auxiliar'] : ['enfermeiro', 'auxiliar'];

  const carregar = async () => {
    try { const { data } = await api.get(`/doentes/${doenteId}`); setDoente(data); }
    finally { setLoading(false); }
  };

  const carregarVitais = async () => {
    setLoadingVitais(true);
    try { const r = await api.get(`/sinais-vitais/${doenteId}`); setSinaisVitais(r.data); }
    catch { setSinaisVitais([]); } finally { setLoadingVitais(false); }
  };

  const carregarAlergias = async () => {
    try { const r = await api.get(`/alergias/${doenteId}`); setAlergias(r.data); setErroAlergias(false); } catch { setErroAlergias(true); }
  };

  const carregarContactos = async () => {
    try { const r = await api.get(`/contactos/${doenteId}`); setContactos(r.data); } catch { setContactos([]); }
  };

  const carregarAlertas = async () => {
    try {
      const r = await api.get(`/alertas/${doenteId}`);
      const novosAlertas: any[] = r.data;
      const TIPOS_CRITICOS = ['ia_watchdog', 'escalacao_automatica', 'news2_critico', 'sepsis', 'sos'];
      const temNovoCritico = novosAlertas.some(
        (a: any) => !a.lido && TIPOS_CRITICOS.includes(a.tipo) && !prevAlertIdsRef.current.has(a.id)
      );
      if (temNovoCritico) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      }
      prevAlertIdsRef.current = new Set(novosAlertas.map((a: any) => a.id));
      setAlertas(novosAlertas);
    } catch { setAlertas([]); }
  };

  const carregarEscalas = async () => {
    try { const r = await api.get(`/escalas/${doenteId}`); setEscalas(r.data); } catch (e) { registarFalhaSilenciosa('DoenteDetalheScreen', e); }
  };

  const verificarTurnoAtivo = async () => {
    // UX-12: a definição única dos turnos (libs/shared) — o turno em curso ou, nos 30 min de
    // passagem, o que está a sair (a mesma regra da api).
    const agora = new Date();
    const { emCurso, emPassagem } = turnoDeEscalaEmCurso(agora.getHours() * 60 + agora.getMinutes());
    const janelas = [emCurso, ...(emPassagem ? [emPassagem] : [])].map((t) => {
      const d = new Date(agora); d.setDate(d.getDate() - t.diasAtras);
      return { tipo: t.tipo, dia: d.toDateString(), mes: d.getMonth() + 1, ano: d.getFullYear() };
    });
    try {
      const r = await api.get(`/horarios/meu?mes=${janelas[0].mes}&ano=${janelas[0].ano}`);
      setEmTurno(r.data.some((h: any) => janelas.some((j) => h.horarioTurno.tipo === j.tipo && new Date(h.horarioTurno.data).toDateString() === j.dia)));
    } catch { setEmTurno(false); }
  };

  useFocusEffect(useCallback(() => {
    carregar(); verificarTurnoAtivo(); carregarVitais();
    carregarAlergias(); carregarContactos(); carregarAlertas(); carregarEscalas();
  }, [doenteId]));

  const gravarNota = async () => {
    if (!nota.trim()) return;
    setGravandoNota(true);
    try {
      await api.post(`/doentes/${doenteId}/nota`, { texto: nota });
      setNota(''); await carregar();
      Alert.alert('Sucesso', 'Nota guardada');
    } catch {
      Alert.alert('Erro', 'Não foi possível guardar a nota. Certifica-te que estás em turno.');
    } finally { setGravandoNota(false); }
  };

  const concluirTarefa = async (id: string) => {
    try {
      // Ponto 4: com chave de idempotência; com a API em baixo fica na fila em vez de se perder.
      if (await enviarOuEnfileirar({ method: 'PATCH', url: `/tarefas/${id}/estado`, body: { estado: 'concluida' } }, isOnline) === 'em-fila') {
        Alert.alert('Guardado localmente', 'Será enviado quando o servidor responder.');
        return;
      }
      await carregar();
    } catch { Alert.alert('Erro', 'Não foi possível concluir a tarefa'); }
  };

  const concluirMedicacao = (id: string) => setPedidoMotivo({ tipo: 'descontinuar', id });

  const justificar = !!pedidoMotivo && pedidoMotivo.tipo !== 'descontinuar';
  const porValidar = pedidoMotivo?.tipo === 'justificacaoNaoValidada';

  const confirmarMotivo = async (texto: string) => {
    const pedido = pedidoMotivo;
    setPedidoMotivo(null);
    if (!pedido) return;
    try {
      if (pedido.tipo === 'descontinuar') {
        await api.patch(`/medicacao/${pedido.id}/descontinuar`, { motivo: texto });
        await carregar();
      } else {
        // FE-04: também pela fila com Idempotency-Key — a repetição não grava duas vezes.
        const r = await enviarOuEnfileirar({ method: 'POST', url: `/medicacao/${pedido.id}/administrar`, body: { ...pedido.corpo, [pedido.tipo]: texto } }, isOnline);
        if (r === 'em-fila') Alert.alert('Guardado localmente', 'Será enviado quando o servidor responder.');
        else Alert.alert('Registado', 'Administração registada com sucesso');
      }
    } catch (e: any) {
      // Uma 1.ª dose pode também ter uma condição por cumprir: pede-se a justificação seguinte.
      const outra = pedido.tipo === 'descontinuar' ? null : justificacaoPedida(e);
      if (outra && outra.campo !== pedido.tipo) {
        setPedidoMotivo({ tipo: outra.campo, id: pedido.id, corpo: { ...pedido.corpo, [pedido.tipo]: texto }, motivo: outra.motivo });
        return;
      }
      registarFalhaSilenciosa('DoenteDetalheScreen.confirmarMotivo', e);
      Alert.alert('Não registado', e?.response?.data?.message ?? 'Não foi possível registar.');
    }
  };

  const registarMedicacao = (id: string) => {
    const med = (doente?.medicacoes ?? []).find((m: any) => m.id === id);
    if (med) setMedAConfirmar({ id: med.id, nome: med.nome, dose: med.dose, via: med.via, frequencia: med.frequencia });
  };

  const administrarConfirmada = async ({ id }: MedicacaoAConfirmar, hora: HoraDoAto) => {
    setMedAConfirmar(null);
    // `doenteId` é obrigatório no servidor (um 400 tiraria a operação da fila em silêncio).
    // PROD-16: a hora do ATO é capturada agora, na confirmação — não quando a fila for enviada —
    // e segue a atestação dos 5 certos, sem a qual o servidor recusa um registo diferido.
    const corpo = corpoAdministracao(doenteId, { atestado: true }, new Date(), hora);
    try {
      // Ponto 4: com chave de idempotência; com a API em baixo fica na fila em vez de se perder.
      if (await enviarOuEnfileirar({ method: 'POST', url: `/medicacao/${id}/administrar`, body: corpo }, isOnline) === 'em-fila') {
        Alert.alert('Guardado localmente', 'Será enviado quando o servidor responder.');
        return;
      }
      Alert.alert('Registado', 'Administração registada com sucesso');
    } catch (e: any) {
      // Por validar (QA-15), SOS fora dos limites (QA-08) ou condição por cumprir (CLI-06): pede-se a justificação e repete-se.
      const pedida = justificacaoPedida(e);
      if (pedida) {
        setPedidoMotivo({ tipo: pedida.campo, id, corpo, motivo: pedida.motivo });
        return;
      }
      registarFalhaSilenciosa('DoenteDetalheScreen.registarMedicacao', e);
      const motivo = e?.response?.data?.message ?? 'Não foi possível registar.';
      Alert.alert('Administração NÃO registada', motivo);
    }
  };

  const alterarEstado = async (novoEstado: string) => {
    try { await api.patch(`/doentes/${doenteId}/estado`, { estado: novoEstado }); setAlterandoEstado(false); await carregar(); }
    catch { Alert.alert('Erro', 'Não foi possível alterar o estado'); }
  };

  const abrirHistorico = async () => {
    setLoadingHistorico(true); setModalHistorico(true);
    try { const r = await api.get(`/tarefas/doente/${doenteId}`); setTarefasHistorico(r.data.filter((t: any) => t.estado === 'concluida')); }
    catch { setTarefasHistorico([]); } finally { setLoadingHistorico(false); }
  };

  const abrirHistoricoMed = async () => {
    setLoadingHistoricoMed(true); setModalHistoricoMed(true);
    try { const r = await api.get(`/medicacao/doente/${doenteId}`); setMedHistorico(r.data.filter((m: any) => !m.ativo)); }
    catch { setMedHistorico([]); } finally { setLoadingHistoricoMed(false); }
  };

  // Remover uma alergia exige o motivo e é uma decisão médica (QA-02); faz-se na aplicação web.
  const removerAlergia = (_id: string) => {
    Alert.alert('Remover alergia', 'Por segurança, uma alergia só pode ser removida por um médico na aplicação web, indicando o motivo.');
  };

  const removerContacto = async (id: string) => {
    try { await api.delete(`/contactos/${id}`); await carregarContactos(); }
    catch { Alert.alert('Erro', 'Não foi possível remover o contacto'); }
  };

  const uploadFoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') { Alert.alert('Permissão necessária', 'Ative o acesso à câmara nas definições.'); return; }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7, allowsEditing: true, aspect: [1, 1] });
    if (result.canceled) return;
    const formData = new FormData();
    formData.append('foto', { uri: result.assets[0].uri, type: 'image/jpeg', name: 'foto.jpg' } as any);
    try {
      const r = await api.patch(`/doentes/${doenteId}/foto`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      setDoente((d: any) => ({ ...d, fotoUrl: r.data.fotoUrl }));
    } catch { Alert.alert('Erro', 'Não foi possível guardar a foto'); }
  };

  if (loading) return <View style={s.centro}><ActivityIndicator size="large" color="#2563eb" /></View>;
  if (!doente) return null;

  const tarefas = (doente.tarefas ?? []).filter((t: any) => t.estado !== 'concluida' && t.estado !== 'cancelada');
  const medicacoesAtivas = (doente.medicacoes ?? []).filter((m: any) => m.ativo);

  const abas: { key: Aba; label: string }[] = [
    { key: 'info', label: 'Info' },
    { key: 'tarefas', label: `Tarefas (${tarefas.length})` },
    { key: 'medicacao', label: `Med. (${medicacoesAtivas.length})` },
    { key: 'notas', label: 'Notas' },
    { key: 'vitais', label: 'Vitais' },
    { key: 'escalas', label: 'Escalas' },
    { key: 'feridas', label: 'Feridas' },
    { key: 'ia', label: '🧠 IA' },
    { key: 'alertas', label: `🔔 Alertas${alertas.filter((a: any) => !a.lido).length > 0 ? ` (${alertas.filter((a: any) => !a.lido).length})` : ''}` },
  ];

  return (
    <View style={s.container}>
      <OfflineBanner />
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" onPress={onVoltar} style={s.voltarBotao}>
          <Text style={s.voltarTexto}>‹  Voltar</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" onPress={['medico', 'enfermeiro', 'chefe_enfermeiros'].includes(role) ? uploadFoto : undefined} activeOpacity={0.8} style={s.avatarContainer}>
          {doente.fotoUrl
            ? <Image source={{ uri: doente.fotoUrl }} style={s.avatar} />
            : <View style={[s.avatar, s.avatarPlaceholder]}><Text style={s.avatarInicial}>{doente.nome?.[0] ?? '?'}</Text></View>
          }
          {['medico', 'enfermeiro', 'chefe_enfermeiros'].includes(role) && <Text style={s.avatarCamIcon}>📷</Text>}
        </TouchableOpacity>
        <View style={s.headerInfo}>
          <Text style={s.headerNome}>{doente.nome}</Text>
          <TouchableOpacity accessibilityRole="button"
            style={[s.estadoBadge, { backgroundColor: estadoCor[doente.estado] + '30' }]}
            onPress={() => podeAlterarEstado && setAlterandoEstado(true)}
            disabled={!podeAlterarEstado}
          >
            <Text style={[s.estadoTexto, { color: estadoCor[doente.estado] }]}>
              {estadoLabel[doente.estado]}{podeAlterarEstado ? ' ▾' : ''}
            </Text>
          </TouchableOpacity>
        </View>
        <Text style={s.headerSub}>Cama {doente.cama?.quarto}/{doente.cama?.numero} · Proc. {doente.numeroProcesso}</Text>
      </View>

      {erroAlergias && (
        <View style={s.bannerAlergia} accessibilityRole="alert">
          <Text style={s.bannerAlergiaTexto}>⚠ Não foi possível carregar as alergias — confirme-as antes de administrar.</Text>
        </View>
      )}
      {alergias.length > 0 && (
        <View style={s.bannerAlergia}>
          <Text style={s.bannerAlergiaTexto}>⚠ ALERGIA: {alergias.map((a: any) => `${a.alergenio} (${a.severidade})`).join(', ')}</Text>
        </View>
      )}

      {alertas.length > 0 && (
        <TouchableOpacity accessibilityRole="button" style={s.bannerAlerta} onPress={async () => { await api.patch(`/alertas/${doenteId}/ler-todos`); setAlertas([]); }}>
          <Text style={s.bannerAlertaTexto}>🚨 {alertas[0].mensagem}{alertas.length > 1 ? ` (+${alertas.length - 1})` : ''} — Toque para dispensar</Text>
        </TouchableOpacity>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.abas} contentContainerStyle={{ flexDirection: 'row' }}>
        {abas.map((a) => (
          <TouchableOpacity accessibilityRole="button" key={a.key} style={[s.aba, abaAtiva === a.key && s.abaAtiva]} onPress={() => setAbaAtiva(a.key)}>
            <Text style={[s.abaTexto, abaAtiva === a.key && s.abaTextoAtivo]}>{a.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView style={s.conteudo} refreshControl={<RefreshControl refreshing={false} onRefresh={carregar} />}>
        {abaAtiva === 'info' && (
          <TabInfo
            doente={doente} alergias={alergias} erroAlergias={erroAlergias} contactos={contactos}
            podeEditarDoente={podeEditarDoente} podeRegistarVitais={podeRegistarVitais} podeDarAlta={podeDarAlta}
            onEditarDoente={() => setModalEditarDoente(true)}
            onAdicionarAlergia={() => setModalAlergia(true)}
            onRemoverAlergia={removerAlergia}
            onAdicionarContacto={() => setModalContacto(true)}
            onRemoverContacto={removerContacto}
            onDarAlta={() => setModalAltaEstruturada(true)}
          />
        )}
        {abaAtiva === 'tarefas' && (
          <TabTarefas
            tarefas={tarefas} emTurno={emTurno}
            utilizadorId={utilizador.id} meuGrupoChave={meuGrupoChave}
            podeCriarTarefa={podeCriarTarefa}
            onHistorico={abrirHistorico}
            onCriarTarefa={() => setModalTarefa(true)}
            onConcluirTarefa={concluirTarefa}
          />
        )}
        {abaAtiva === 'medicacao' && (
          <TabMedicacao
            doenteId={doenteId}
            medicacoesAtivas={medicacoesAtivas}
            podePrescreveMed={podePrescreveMed} podeRegistarMed={podeRegistarMed}
            onHistorico={abrirHistoricoMed}
            onPrescrever={() => setModalMed(true)}
            onRegistar={registarMedicacao}
            onConcluir={concluirMedicacao}
          />
        )}
        {abaAtiva === 'notas' && (
          <TabNotas
            notas={doente.notasTurno ?? []}
            nota={nota} setNota={setNota}
            gravandoNota={gravandoNota} onGravar={gravarNota}
            podeCriarNota={podeCriarNota}
          />
        )}
        {abaAtiva === 'vitais' && (
          <TabVitais
            sinaisVitais={sinaisVitais} loadingVitais={loadingVitais}
            podeRegistarVitais={podeRegistarVitais}
            onRegistar={() => setModalVitais(true)}
          />
        )}
        {abaAtiva === 'escalas' && (
          <TabEscalas escalas={escalas} onAvaliar={setModalEscala} />
        )}
        {abaAtiva === 'feridas' && (
          <TabFeridas doenteId={doenteId} podeRegistar={['medico', 'enfermeiro', 'tecnico_saude'].includes(role)} />
        )}
        {abaAtiva === 'ia' && (
          <TabIA doenteId={doenteId} />
        )}
        {abaAtiva === 'alertas' && (
          <TabAlertas
            alertas={alertas}
            onMarcarLido={async (id: string) => {
              try {
                await api.patch(`/alertas/${id}/ler`);
                setAlertas((prev: any[]) => prev.map((a) => a.id === id ? { ...a, lido: true } : a));
              } catch { /* ignore */ }
            }}
          />
        )}
      </ScrollView>

      <ModalAlterarEstado visible={alterandoEstado} estadoAtual={doente.estado} onClose={() => setAlterandoEstado(false)} onSelect={alterarEstado} />
      <ModalCriarTarefa visible={modalTarefa} doenteId={doenteId} gruposDisponiveis={gruposDisponiveis} onClose={() => setModalTarefa(false)} onSaved={carregar} />
      <ModalPrescreverMedicacao visible={modalMed} doenteId={doenteId} onClose={() => setModalMed(false)} onSaved={carregar} />
      <ModalHistoricoTarefas visible={modalHistorico} tarefas={tarefasHistorico} loading={loadingHistorico} onClose={() => setModalHistorico(false)} />
      <ModalHistoricoMedicacao visible={modalHistoricoMed} medicacao={medHistorico} loading={loadingHistoricoMed} onClose={() => setModalHistoricoMed(false)} />
      <ModalRegistarAlergia visible={modalAlergia} doenteId={doenteId} onClose={() => setModalAlergia(false)} onSaved={carregarAlergias} />
      <ModalContactoEmergencia visible={modalContacto} doenteId={doenteId} onClose={() => setModalContacto(false)} onSaved={carregarContactos} />
      <ModalCincoCertos medicacao={medAConfirmar} doente={{ nome: doente.nome, numeroProcesso: doente.numeroProcesso }} offline={!isOnline}
        onConfirmar={administrarConfirmada} onCancelar={() => setMedAConfirmar(null)} />
      <ModalMotivo
        visible={!!pedidoMotivo}
        titulo={justificar ? i18n.t(porValidar ? 'mar.firstDoseTitle' : 'mar.justifyTitle') : 'Descontinuar medicação'}
        descricao={justificar
          ? (porValidar ? i18n.t('mar.firstDoseBody') : pedidoMotivo?.motivo ?? '')
          : 'Fica no processo com o seu nome, a hora e o motivo. Se não for o médico, o prescritor recebe uma tarefa para confirmar.'}
        rotulo={justificar ? i18n.t(porValidar ? 'mar.firstDoseLabel' : 'mar.justifyLabel') : 'Motivo da descontinuação'}
        botao={justificar ? i18n.t(porValidar ? 'mar.firstDoseButton' : 'mar.justifyButton') : 'Descontinuar'}
        minimo={justificar ? 10 : 5}
        onCancelar={() => setPedidoMotivo(null)}
        onConfirmar={confirmarMotivo}
      />
      <ModalRegistarVitais visible={modalVitais} doenteId={doenteId} onClose={() => setModalVitais(false)} onSaved={carregarVitais} />
      <ModalAltaEstruturada visible={modalAltaEstruturada} doenteId={doenteId} onClose={() => setModalAltaEstruturada(false)} onDone={onVoltar} />
      <ModalAvaliacaoEscala visible={modalEscala !== null} tipo={modalEscala} doenteId={doenteId} onClose={() => setModalEscala(null)} onSaved={carregarEscalas} />
      <ModalEditarDoente
        visible={modalEditarDoente} doenteId={doenteId}
        diagnosticoInicial={doente?.diagnosticoPrincipal ?? ''}
        altaPrevistaInicial={doente?.dataAltaPrevista ? doente.dataAltaPrevista.split('T')[0] : ''}
        onClose={() => setModalEditarDoente(false)} onSaved={carregar}
      />
    </View>
  );
}

const s = estilosTematicos((c) => ({
  container: { flex: 1, backgroundColor: c.fundo },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { backgroundColor: '#1e293b', padding: 20, paddingTop: 16 },
  voltarBotao: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, marginBottom: 10 },
  avatarContainer: { position: 'absolute', top: 16, right: 20, alignItems: 'center' },
  avatar: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)' },
  avatarPlaceholder: { backgroundColor: '#3b82f6', alignItems: 'center', justifyContent: 'center' },
  avatarInicial: { fontSize: 20, fontWeight: '700', color: '#fff' },
  avatarCamIcon: { fontSize: 13, marginTop: 2 },
  voltarTexto: { color: '#fff', fontSize: LETRA.corpo, fontWeight: '600' },
  headerInfo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  headerNome: { fontSize: 20, fontWeight: '700', color: '#fff', flex: 1, marginRight: 12 },
  estadoBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  estadoTexto: { fontSize: LETRA.corpo, fontWeight: '600' },
  headerSub: { fontSize: 13, color: c.textoTenue },
  abas: { backgroundColor: c.superficie, borderBottomWidth: 1, borderBottomColor: c.borda, maxHeight: 44 },
  aba: { paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center' },
  abaAtiva: { borderBottomWidth: 2, borderBottomColor: '#2563eb' },
  abaTexto: { fontSize: LETRA.corpo, color: c.textoTenue, fontWeight: '500' },
  abaTextoAtivo: { color: '#2563eb', fontWeight: '700' },
  conteudo: { flex: 1 },
  bannerAlergia: { backgroundColor: '#fef2f2', borderBottomWidth: 1, borderBottomColor: '#fecaca', paddingHorizontal: 16, paddingVertical: 8 },
  bannerAlergiaTexto: { fontSize: LETRA.corpo, fontWeight: '700', color: '#dc2626' },
  bannerAlerta: { backgroundColor: '#fef9c3', borderBottomWidth: 1, borderBottomColor: '#fde047', paddingHorizontal: 16, paddingVertical: 8 },
  bannerAlertaTexto: { fontSize: LETRA.corpo, fontWeight: '700', color: '#92400e' },
}));
