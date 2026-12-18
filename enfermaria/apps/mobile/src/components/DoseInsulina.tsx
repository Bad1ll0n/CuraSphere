import React, { useEffect, useState } from 'react';
import { Switch, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { eInsulina } from '@org/shared';
import api from '../lib/api';
import { lerDoseInsulina, type CorpoInsulina, type DoseCalculada } from '../lib/insulina';
import { estilosTematicos } from '../lib/tema';

interface Props {
  medicacaoId: string;
  nome: string;
  /** `undefined`: não é uma insulina com regime. `null`: ainda não há dose, não se pode registar. */
  onDose: (c: CorpoInsulina | null | undefined) => void;
}

/**
 * CLI-02 no telemóvel: a dose de uma insulina com regime vem do servidor, pela glicemia. Antes a
 * app não a enviava, e uma insulina por esquema era sempre recusada.
 */
export default function DoseInsulina({ medicacaoId, nome, onDose }: Props) {
  const { t } = useTranslation();
  const insulina = eInsulina(nome);
  const [semRefeicao, setSemRefeicao] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [dose, setDose] = useState<DoseCalculada | null>(null);

  useEffect(() => {
    if (!insulina) { onDose(undefined); return undefined; }
    let vivo = true;
    setDose(null);
    onDose(null);
    api.get(`/glicemias/dose-insulina/${medicacaoId}${semRefeicao ? '?semRefeicao=1' : ''}`)
      .then((r) => lerDoseInsulina({ dados: r.data }, semRefeicao), (erro) => lerDoseInsulina({ erro }, semRefeicao))
      .then((d) => { if (vivo) { setDose(d); onDose(d.corpo); } });
    return () => { vivo = false; };
  }, [medicacaoId, insulina, semRefeicao, tentativa]);

  if (!insulina || (dose && dose.corpo === undefined)) return null;
  const perguntaRefeicao = semRefeicao || dose?.regime === 'prandial';
  return (
    <View style={[s.caixa, dose && !dose.corpo && s.bloqueada]}>
      {!dose && <Text style={s.texto}>{t('insulin.calculating')}</Text>}
      {dose?.corpo && <Text style={s.dose}>{t('insulin.dose', { dose: dose.corpo.dose })}</Text>}
      {dose?.corpo && dose.glicemia && <Text style={s.texto}>{t('insulin.glucose', dose.glicemia)}</Text>}
      {dose?.partes && <Text style={s.texto}>{t('insulin.parts', dose.partes)}</Text>}
      {dose && !dose.corpo && <Text style={s.erro}>{dose.motivo ?? t(dose.chave ?? 'insulin.unavailable', dose.glicemia)}</Text>}
      {dose && !dose.corpo && (
        <TouchableOpacity accessibilityRole="button" style={s.botao} onPress={() => setTentativa((n) => n + 1)}>
          <Text style={s.dose}>{t('insulin.retry')}</Text>
        </TouchableOpacity>
      )}
      {perguntaRefeicao && (
        <View style={s.linha}>
          <Text style={[s.texto, { flex: 1 }]}>{t('insulin.noMeal')}</Text>
          <Switch accessibilityLabel={t('insulin.noMeal')} value={semRefeicao} onValueChange={setSemRefeicao} />
        </View>
      )}
    </View>
  );
}

const s = estilosTematicos((c) => ({
  caixa: { borderWidth: 1, borderColor: c.borda, borderRadius: 10, padding: 10, gap: 4 },
  bloqueada: { borderColor: c.perigo },
  dose: { fontSize: 15, fontWeight: '700', color: c.texto },
  texto: { fontSize: 13, color: c.textoSecundario },
  erro: { fontSize: 13, fontWeight: '600', color: c.perigo },
  botao: { minHeight: 44, justifyContent: 'center' },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
}));
