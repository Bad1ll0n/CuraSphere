import React from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';
import { estilosTematicos, LETRA, useCores } from '../lib/tema';

interface Props extends Omit<TextInputProps, 'style' | 'onChange' | 'onChangeText' | 'value'> { rotulo: string; valor: string; onChange: (v: string) => void; erro?: string | null }

/** Campo de texto com o rótulo por cima (o leitor de ecrã lê o rótulo) e o erro por baixo. */
export default function CampoTexto({ rotulo, valor, onChange, erro, multiline, ...resto }: Props) {
  const c = useCores();
  return (
    <View style={s.caixa}>
      <Text style={s.rotulo}>{rotulo}</Text>
      <TextInput {...resto} value={valor} onChangeText={onChange} multiline={multiline} accessibilityLabel={rotulo} placeholderTextColor={c.textoTenue}
        style={[s.campo, multiline && s.varias, !!erro && s.comErro]} />
      {!!erro && <Text style={s.erro}>{erro}</Text>}
    </View>
  );
}

const s = estilosTematicos((c) => ({
  caixa: { gap: 4 },
  rotulo: { fontSize: 14, fontWeight: '600', color: c.texto },
  campo: { minHeight: 44, borderWidth: 1, borderColor: c.borda, borderRadius: 10, paddingHorizontal: 12, fontSize: LETRA.corpo, color: c.texto },
  varias: { minHeight: 72, paddingVertical: 10, textAlignVertical: 'top' },
  comErro: { borderColor: c.perigo },
  erro: { fontSize: 13, color: c.perigo },
}));
