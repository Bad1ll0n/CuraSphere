import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Alert, StyleSheet, Modal } from 'react-native';
import { CameraView, Camera } from 'expo-camera';
import { shared } from '../styles';
import { insulinaDe, type ResumoPerfusao } from '@org/shared';
import EmptyState from '../../../components/EmptyState';
import ErroCarregamento from '../../../components/ErroCarregamento';
import PerfusaoAcoes from '../../../components/PerfusaoAcoes';
import { registarFalhaSilenciosa } from '../../../lib/erros';
import api from '../../../lib/api';
import i18n from '../../../lib/i18n';
import { detalheDose } from '../../../lib/mar';
import { estilosTematicos, LETRA, useEsquema } from '../../../lib/tema';

type PerfusaoDoDoente = ResumoPerfusao & { medicacaoId: string };

interface Props {
  doenteId: string;
  doente: { nome: string; numeroProcesso?: string | null };
  papel: string;
  medicacoesAtivas: any[];
  podePrescreveMed: boolean;
  podeRegistarMed: boolean;
  onHistorico: () => void;
  onPrescrever: () => void;
  onRegistar: (id: string) => void;
  onConcluir: (id: string) => void;
  /** Uma perfusão mudou (terminar retira-a da medicação ativa). */
  onMudou: () => void;
}

export default function TabMedicacao({ doenteId, doente, papel, medicacoesAtivas, podePrescreveMed, podeRegistarMed, onHistorico, onPrescrever, onRegistar, onConcluir, onMudou }: Props) {
  useEsquema(); // UX-24: volta a desenhar quando o telemóvel muda de claro para escuro
  const [scanAtivo, setScanAtivo] = useState(false);
  const [scanFeito, setScanFeito] = useState(false);

  // O estado das perfusões (ritmo, saco, verificação) só interessa, e só se deixa ler, a quem as regista.
  const verPerfusoes = ['medico', 'enfermeiro'].includes(papel) && medicacoesAtivas.some((m: any) => m.perfusao);
  const [perfusoes, setPerfusoes] = useState<PerfusaoDoDoente[]>([]);
  const [erroPerfusoes, setErroPerfusoes] = useState(false);
  const carregarPerfusoes = useCallback(async () => {
    if (!verPerfusoes) return;
    try {
      const { data } = await api.get(`/perfusoes/doente/${doenteId}`);
      setPerfusoes(data ?? []);
      setErroPerfusoes(false);
    } catch (e) {
      registarFalhaSilenciosa('TabMedicacao.perfusoes', e);
      setErroPerfusoes(true);
    }
  }, [doenteId, verPerfusoes]);
  useEffect(() => { void carregarPerfusoes(); }, [carregarPerfusoes]);

  const abrirScanner = async () => {
    const { status } = await Camera.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permissão necessária', 'Ative o acesso à câmara para usar o scanner.');
      return;
    }
    setScanFeito(false);
    setScanAtivo(true);
  };

  const onScan = async ({ data }: { data: string }) => {
    if (scanFeito) return;
    setScanFeito(true);
    setScanAtivo(false);
    try {
      const res = await api.post('/medicacao/verificar-5-certos', {
        qrPayload: data,
        doenteIdEsperado: doenteId,
      });
      const r = res.data;
      if (r.valido) {
        Alert.alert(
          '✅ 5 Certos confirmados',
          `${r.medicacao?.nome ?? ''} ${r.medicacao?.dose ?? ''}\nVia: ${r.medicacao?.via ?? ''}\n\nSeguro administrar.`,
        );
      } else {
        const falhas = (r.falhas ?? []).map((f: any) => `• ${f.certo}: ${f.motivo}`).join('\n');
        Alert.alert('❌ Verificação falhou', falhas || 'Erro desconhecido.', [{ text: 'OK', style: 'destructive' }]);
      }
    } catch {
      Alert.alert('Erro', 'Não foi possível verificar o código.');
    }
  };

  return (
    <View style={s.secao}>
      <View style={shared.secaoHeader}>
        <Text style={shared.secaoTitulo}>Medicação Ativa</Text>
        <View style={shared.secaoAcoes}>
          {podeRegistarMed && (
            <TouchableOpacity accessibilityRole="button" onPress={abrirScanner} style={[shared.iconBotao, s.scanBotao]}>
              <Text style={s.scanTexto}>📷</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity accessibilityRole="button" onPress={onHistorico} style={shared.iconBotao}>
            <Text style={shared.iconBotaoTexto}>⏱</Text>
          </TouchableOpacity>
          {podePrescreveMed && (
            <TouchableOpacity accessibilityRole="button" onPress={onPrescrever} style={[shared.iconBotao, shared.iconBotaoAzul]}>
              <Text style={shared.iconBotaoTextoAzul}>+</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {erroPerfusoes && <ErroCarregamento texto={i18n.t('infusion.loadError')} onTentarNovamente={() => { void carregarPerfusoes(); }} />}

      {medicacoesAtivas.length === 0 ? <EmptyState text="Sem medicação ativa" /> : medicacoesAtivas.map((m: any) => (
        <View key={m.id} style={s.card}>
          <View style={s.info}>
            <Text style={s.nome}>{m.nome} {m.dose}</Text>
            <Text style={s.detalhe}>{m.via} · {m.frequencia}</Text>
            {detalheDose({ ...m, insulina: insulinaDe(m) }).map((l) => <Text key={l} style={s.detalhe}>{l}</Text>)}
            {m.altoRisco && !m.perfusao && <Text style={s.altoRisco}>{i18n.t('infusion.highRisk')}</Text>}
            {m.prescritoPor && <Text style={s.detalhe}>Prescrito por {m.prescritoPor.nome}</Text>}
            {!erroPerfusoes && perfusoes.filter((p) => p.medicacaoId === m.id).map((p) => (
              <PerfusaoAcoes key={p.id} p={p} medicacao={m} doente={{ id: doenteId, ...doente }} papel={papel} onRegistado={() => { void carregarPerfusoes(); onMudou(); }} />
            ))}
          </View>
          <View style={s.botoes}>
            {podeRegistarMed && !m.perfusao && (
              <TouchableOpacity accessibilityRole="button" style={s.administrarBotao} onPress={() => onRegistar(m.id)}>
                <Text style={s.administrarTexto}>Registar</Text>
              </TouchableOpacity>
            )}
            {podePrescreveMed && (
              <TouchableOpacity accessibilityRole="button" style={s.descontinuarBotao} accessibilityLabel={`Descontinuar ${m.nome}`} onPress={() => onConcluir(m.id)}>
                <Text style={s.descontinuarTexto}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ))}

      {/* Modal scanner de barcode */}
      <Modal visible={scanAtivo} animationType="slide" onRequestClose={() => setScanAtivo(false)}>
        <View style={s.scanContainer}>
          {/* UX-08: expo-camera (expo-barcode-scanner foi descontinuado). QR das etiquetas, DataMatrix GS1 das embalagens. */}
          <CameraView
            onBarcodeScanned={scanFeito ? undefined : onScan}
            barcodeScannerSettings={{ barcodeTypes: ['qr', 'datamatrix', 'code128', 'ean13'] }}
            style={StyleSheet.absoluteFill}
          />
          <View style={s.scanOverlay}>
            <View style={s.scanFrame} />
            <Text style={s.scanDica}>Aponte para o QR / código de barras do medicamento</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" style={s.fecharScan} onPress={() => setScanAtivo(false)}>
            <Text style={s.fecharScanTexto}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

const s = estilosTematicos((c) => ({
  secao: { padding: 16 },
  card: { backgroundColor: c.superficie, borderRadius: 12, padding: 14, marginBottom: 8, flexDirection: 'row', alignItems: 'center' },
  info: { flex: 1 },
  nome: { fontSize: 15, fontWeight: '600', color: c.texto },
  detalhe: { fontSize: 13, color: c.textoTenue, marginTop: 2 },
  altoRisco: { fontSize: 13, fontWeight: '700', color: c.perigo, marginTop: 2 },
  botoes: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  administrarBotao: { backgroundColor: '#dbeafe', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20 },
  administrarTexto: { color: '#1d4ed8', fontWeight: '600', fontSize: LETRA.corpo },
  descontinuarBotao: { backgroundColor: '#fee2e2', width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  descontinuarTexto: { color: '#dc2626', fontWeight: '700', fontSize: LETRA.corpo },
  scanBotao: { backgroundColor: '#f0fdf4' },
  scanTexto: { fontSize: 16 },
  scanContainer: { flex: 1, backgroundColor: '#000' },
  scanOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  scanFrame: { width: 240, height: 240, borderWidth: 2, borderColor: '#22c55e', borderRadius: 16 },
  scanDica: { color: '#fff', fontSize: 13, marginTop: 20, textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 },
  fecharScan: { position: 'absolute', bottom: 48, alignSelf: 'center', backgroundColor: '#1e293b', paddingHorizontal: 32, paddingVertical: 14, borderRadius: 24 },
  fecharScanTexto: { color: '#fff', fontWeight: '600', fontSize: 15 },
}));
