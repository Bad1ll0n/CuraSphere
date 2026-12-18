import React from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { estilosTematicos, LETRA, useEsquema } from '../lib/tema';

interface Props {
  titulo: string;
  botao: string;
  pronto: boolean;
  perigo?: boolean;
  onCancelar: () => void;
  onConfirmar: () => void;
  children: React.ReactNode;
}

/** Folha que sobe do fundo, com o conteúdo a rolar e os botões sempre à vista (letra grande, teclado aberto). */
export default function FolhaModal({ titulo, botao, pronto, perigo, onCancelar, onConfirmar, children }: Props) {
  useEsquema();
  const { t } = useTranslation();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancelar}>
      <KeyboardAvoidingView style={s.fundo} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.folha} accessibilityViewIsModal>
          <Text style={s.titulo} accessibilityRole="header">{titulo}</Text>
          <ScrollView style={s.rolo} contentContainerStyle={s.conteudo} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          <View style={s.botoes}>
            <TouchableOpacity accessibilityRole="button" style={s.cancelar} onPress={onCancelar}>
              <Text style={s.cancelarTexto}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: !pronto }} disabled={!pronto}
              style={[s.confirmar, perigo && s.perigo, !pronto && s.desativado]} onPress={onConfirmar}>
              <Text style={s.confirmarTexto}>{botao}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = estilosTematicos((c) => ({
  fundo: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  folha: { backgroundColor: c.superficie, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 10, maxHeight: '90%' },
  titulo: { fontSize: LETRA.titulo, fontWeight: '700', color: c.texto },
  rolo: { flexGrow: 0, flexShrink: 1 },
  conteudo: { gap: 10 },
  botoes: { flexDirection: 'row', gap: 10, marginTop: 6 },
  cancelar: { flex: 1, minHeight: 48, justifyContent: 'center', borderWidth: 1, borderColor: c.borda, borderRadius: 10, alignItems: 'center' },
  cancelarTexto: { color: c.textoSecundario, fontWeight: '600', fontSize: LETRA.corpo },
  confirmar: { flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 8, backgroundColor: c.acento, borderRadius: 10, alignItems: 'center' },
  perigo: { backgroundColor: c.perigo },
  confirmarTexto: { color: c.sobreAcento, fontWeight: '700', fontSize: LETRA.corpo, textAlign: 'center' },
  desativado: { opacity: 0.45 },
}));
