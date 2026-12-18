import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ATRASO_COM_MOTIVO_MIN, MAX_ATRASO_ATO_MIN, estadoHoraDoAto, horaParaInstante, minutosAtras, type HoraDoAto } from '@org/shared';
import { estilosTematicos, useEsquema } from '../lib/tema';

const OPCOES = [null, 15, 30, 60] as const;

/**
 * UX-09 no telemóvel — o ato fica com a hora em que foi feito, não com a do toque no botão. Por
 * omissão é "agora"; há 15/30/60 min num toque, ou a hora escrita; acima de 1 h pede o motivo e
 * acima de 4 h não deixa (a mesma regra da web, em libs/shared).
 */
export default function HoraDoAtoCampo({ valor, onChange }: { valor: HoraDoAto; onChange: (h: HoraDoAto) => void }) {
  useEsquema();
  const { t } = useTranslation();
  const [minutos, setMinutos] = useState<number | null>(null);
  const [texto, setTexto] = useState('');

  const escolher = (m: number | null) => {
    setMinutos(m); setTexto('');
    onChange({ em: m === null ? null : new Date(Date.now() - m * 60_000), motivo: valor.motivo });
  };
  const escrever = (v: string) => {
    const limpo = v.replace(/[^0-9:]/g, '').slice(0, 5);
    setTexto(limpo);
    setMinutos(null);
    // Hora incompleta: data inválida, que bloqueia o registo em vez de o gravar como "agora".
    onChange({ em: limpo ? horaParaInstante(limpo) ?? new Date(NaN) : null, motivo: valor.motivo });
  };

  const ilegivel = !!valor.em && Number.isNaN(valor.em.getTime());
  const estado = estadoHoraDoAto(valor);
  const min = ilegivel ? 0 : minutosAtras(valor);
  return (
    <View style={s.caixa}>
      <Text style={s.rotulo}>
        {t('actTime.label')}
        {valor.em && !ilegivel ? ` · ${t('actTime.at', { hora: valor.em.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }), min })}` : ''}
      </Text>
      <View style={s.opcoes}>
        {OPCOES.map((m) => {
          const ativa = m === null ? !valor.em : minutos === m && !!valor.em;
          return (
            <TouchableOpacity key={String(m)} accessibilityRole="button" accessibilityState={{ selected: ativa }} style={[s.opcao, ativa && s.ativa]} onPress={() => escolher(m)}>
              <Text style={[s.opcaoTexto, ativa && s.ativaTexto]}>{m === null ? t('actTime.now') : t('actTime.ago', { min: m })}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <TextInput style={s.campo} value={valor.em ? texto : ''} onChangeText={escrever} keyboardType="numbers-and-punctuation" maxLength={5}
        placeholder={t('actTime.other')} accessibilityLabel={t('actTime.other')} />
      {ilegivel && <Text style={s.erro}>{t('actTime.invalid')}</Text>}
      {!ilegivel && estado === 'antiga' && <Text style={s.erro}>{t('actTime.tooOld', { h: MAX_ATRASO_ATO_MIN / 60 })}</Text>}
      {min > ATRASO_COM_MOTIVO_MIN && estado !== 'antiga' && (
        <TextInput style={s.campo} value={valor.motivo} onChangeText={(motivo) => onChange({ ...valor, motivo })} maxLength={200}
          placeholder={t('actTime.reason')} accessibilityLabel={t('actTime.reason')} />
      )}
    </View>
  );
}

const s = estilosTematicos((c) => ({
  caixa: { gap: 8, marginTop: 8 },
  rotulo: { fontSize: 14, fontWeight: '600', color: c.texto },
  opcoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  opcao: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: c.borda, borderRadius: 10, paddingHorizontal: 12 },
  ativa: { backgroundColor: c.acento, borderColor: c.acento },
  opcaoTexto: { fontSize: 14, color: c.textoSecundario, fontWeight: '600' },
  ativaTexto: { color: c.sobreAcento },
  campo: { minHeight: 44, borderWidth: 1, borderColor: c.borda, borderRadius: 10, paddingHorizontal: 12, fontSize: 14, color: c.texto },
  erro: { fontSize: 13, color: c.perigo },
}));
