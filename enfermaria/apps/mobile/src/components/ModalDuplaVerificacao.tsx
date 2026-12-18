import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { AvisoCodigo, CodigoColega } from '../lib/registo-clinico';
import { estilosTematicos, LETRA } from '../lib/tema';
import CampoTexto from './CampoTexto';
import FolhaModal from './FolhaModal';

interface Props { pedido: { nome: string; aviso?: AvisoCodigo }; numeroInicial?: string; onConfirmar: (c: CodigoColega) => void; onCancelar: () => void }

/** FE-03 no telemóvel: o colega escreve o número dele e o código do autenticador dele. O código serve uma vez. */
export default function ModalDuplaVerificacao({ pedido, numeroInicial = '', onConfirmar, onCancelar }: Props) {
  const { t } = useTranslation();
  const [numero, setNumero] = useState(numeroInicial);
  const [codigo, setCodigo] = useState('');
  useEffect(() => { setCodigo(''); }, [pedido]);
  const { aviso } = pedido;
  const texto = aviso && (aviso.tipo === 'recusado' ? aviso.texto : t(aviso.tipo === 'codigo-usado' ? 'doubleCheck.newCode' : 'doubleCheck.noAnswer'));
  return (
    <FolhaModal titulo={t('doubleCheck.title')} botao={t('doubleCheck.confirm')} pronto={numero.length >= 3 && codigo.length === 6}
      onCancelar={onCancelar} onConfirmar={() => onConfirmar({ segundoVerificadorNumero: numero, segundoVerificadorTotp: codigo })}>
      <Text style={s.texto}>{t('doubleCheck.body', { nome: pedido.nome })}</Text>
      {!!texto && <Text style={s.aviso} accessibilityRole="alert">{texto}</Text>}
      <CampoTexto rotulo={t('doubleCheck.number')} valor={numero} onChange={(v) => setNumero(v.replace(/\s/g, ''))} keyboardType="number-pad" maxLength={20} autoComplete="off" />
      <CampoTexto rotulo={t('doubleCheck.code')} valor={codigo} onChange={(v) => setCodigo(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} autoComplete="off" />
    </FolhaModal>
  );
}

const s = estilosTematicos((c) => ({
  texto: { fontSize: LETRA.corpo, color: c.textoSecundario },
  aviso: { fontSize: LETRA.corpo, fontWeight: '600', color: c.perigo },
}));
