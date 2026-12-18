'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CamposDoseExtra, CamposSOS, useDoseExtra } from './prescricao-condicional';
import { DetalheDose } from '@/components/dose-condicional';
import { insulinaDe, type CondicaoDose, type InfusaoIntermitente } from '@org/shared';
import { CampoDoseEstruturada, CampoInsulina, CamposIndicacaoDuracao, IndicacaoEFim, doseVemDoEsquema, type CorpoInsulina } from './prescricao-campos';
import { useDialogoAcessivel } from '@/components/ui/use-dialogo-acessivel';
import { QRCode } from '@/components/qr-diferido';
import api from '@/lib/api';
import { useEtiquetaUnidose } from '@/lib/hooks';
import { useToast } from '@/components/toast';
import { FaixaAlergiasDoente } from '@/components/faixa-alergias';
import { ConfirmModal } from '@/components/confirm-modal';
import { pedirTexto } from '@/components/motivo-remocao';
import { Button } from '@/components/ui';

interface Medicacao {
  id: string;
  nome: string;
  dose: string;
  indicacao?: string | null; dataFimPrevista?: string | null; // UX-17
  condicoes?: CondicaoDose[] | null; infusao?: InfusaoIntermitente | null; regimeInsulina?: string | null; unidadesInsulina?: number | null; esquemaInsulina?: unknown; // CLI-06
  via: string;
  frequencia: string;
  iniciadoEm: string;
  terminadoEm?: string;
  ativo: boolean;
  prescritoPor?: { id: string; nome: string };
}

interface Props {
  doenteId: string;
  utilizador: { id: string; role: string } | null;
  medicacoes: Medicacao[];
  onRefresh: () => void;
}

function BtnAdd({ onClick, label = 'Adicionar' }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} aria-label={label}
      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center transition-colors"
      style={{ marginLeft: 'auto' }}>
      <svg aria-hidden="true" className="w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
      </svg>
    </button>
  );
}

function Modal({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement;
    const firstFocusable = ref.current?.querySelector<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    firstFocusable?.focus();
    return () => previousFocus?.focus();
  }, []);
  useEffect(() => {
    const trap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab') return;
      const focusable = ref.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => document.removeEventListener('keydown', trap);
  }, [onClose]);
  return (
    <div role="presentation" className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
         style={{ backdropFilter: 'blur(4px)' }}
         onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="modal-titulo"
           className="bg-white rounded-2xl shadow-2xl w-full"
           style={{ maxWidth: '480px', padding: '32px', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="flex items-center justify-between" style={{ marginBottom: '24px' }}>
          <h2 id="modal-titulo" className="text-xl font-bold text-slate-900">{titulo}</h2>
          <button onClick={onClose} aria-label="Fechar modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center transition-colors">
            <svg aria-hidden="true" className="w-4 h-4 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ModalFooter({ onCancel, onConfirm, loading, disabled, labelConfirm }: {
  onCancel: () => void; onConfirm: () => void; loading: boolean; disabled: boolean; labelConfirm: string;
}) {
  return (
    <div className="flex gap-3">
      <Button variant="secondary" className="flex-1" onClick={onCancel}
        style={{ padding: '11px' }}>Cancelar</Button>
      <Button variant="primary" className="flex-1" onClick={onConfirm} disabled={disabled || loading}
        style={{ padding: '11px' }}>
        {loading ? 'A guardar...' : labelConfirm}
      </Button>
    </div>
  );
}

function ErroBox({ texto }: { texto: string }) {
  return (
    <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl" style={{ padding: '12px 16px', marginBottom: '16px' }}>
      {texto}
    </div>
  );
}

export function MedicacaoPanel({ doenteId, utilizador, medicacoes, onRefresh }: Props) {
  const tA11y = useTranslations('a11y'); // UX-15: nomes acessíveis traduzidos
  const toast = useToast();
  const role = utilizador?.role ?? '';
  const podePrescreveMed = role === 'medico';
  const podeProporMed = role === 'enfermeiro';

  // QR 5 Certos
  const [qrMed, setQrMed] = useState<{ id: string; nome: string; dose: string; via: string } | null>(null);
  // UX-08: o QR da etiqueta é assinado pelo servidor; JSON feito no cliente qualquer um forjava.
  const etiquetaQr = useEtiquetaUnidose(qrMed?.id ?? null);
  const qrAssinado = etiquetaQr.data?.qrPayload ?? null;
  const qrErro = etiquetaQr.error ? ((etiquetaQr.error as any)?.response?.data?.message ?? 'Não foi possível gerar a etiqueta.') : null;

  // Prescrever medicação state
  const [modalMed, setModalMed] = useState(false);
  const [medNome, setMedNome] = useState('');
  const [medDose, setMedDose] = useState(''); const [medUnidade, setMedUnidade] = useState<string>('mg'); const [medIndicacao, setMedIndicacao] = useState(''); const [medDuracao, setMedDuracao] = useState(''); const [insulina, setInsulina] = useState<CorpoInsulina | null>(null); // UX-17, CLI-02
  const [medVia, setMedVia] = useState('');
  const [medFreq, setMedFreq] = useState('');
  const [erroModal, setErroModal] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [interacoes, setInteracoes] = useState<{ med1: string; med2: string; severidade: string; descricao: string }[]>([]);
  const [justificativaInteracao, setJustificativaInteracao] = useState('');
  // QA-08: SOS com intervalo mínimo (obrigatório) e máximo de tomas em 24 h.
  const [sosIntervalo, setSosIntervalo] = useState('4');
  const [sosMaxDia, setSosMaxDia] = useState('');
  const doseExtra = useDoseExtra(medVia === 'iv' && !insulina); // CLI-06: condições e perfusão curta
  // QA-07 / alergias / PROD-05: a API recusa (409) e pede justificação para prescrever mesmo
  // assim. Os overrides acumulam-se (dose, depois duplicação, depois interacção…) e vão todos
  // com a mesma justificação — antes só se guardava o último e o primeiro perdia-se.
  type Override = 'dose' | 'alergia' | 'duplicacao' | 'interacao' | 'fora_catalogo' | 'perfusao';
  const [overrides, setOverrides] = useState<Override[]>([]);
  const overridePedido = overrides.length > 0;
  const [justificacaoOverride, setJustificacaoOverride] = useState('');
  // Corrigir o rascunho retira o aviso; se ainda for preciso justificar, o servidor volta a pedir.
  useEffect(() => { setOverrides([]); setErroModal(''); }, [medNome, medDose, medUnidade, medVia, medFreq, doseExtra.form]);
  // PROD-05: catálogo nacional — autocomplete e item escolhido.
  const [catalogoOpcoes, setCatalogoOpcoes] = useState<{ id: string; dci: string; concentracao?: string | null; formaFarmaceutica: string; via?: string | null; codigoATC?: string | null }[]>([]);
  const [catalogoItem, setCatalogoItem] = useState<{ id: string; dci: string; codigoATC?: string | null } | null>(null);
  const rotuloCatalogo = (c: { dci: string; concentracao?: string | null; formaFarmaceutica: string; via?: string | null }) =>
    `${c.dci}${c.concentracao ? ` ${c.concentracao}` : ''} — ${c.formaFarmaceutica}${c.via ? `, ${c.via}` : ''}`;
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ajusteRenal, setAjusteRenal] = useState<any | null>(null);
  const [loadingAjusteRenal, setLoadingAjusteRenal] = useState(false);

  // Proposta state
  const [modalPropor, setModalPropor] = useState(false);
  const [propostaMedNome, setPropostaMedNome] = useState('');
  const [propostaMedDose, setPropostaMedDose] = useState('');
  const [propostaMedVia, setPropostaMedVia] = useState('');
  const [propostaMedFreq, setPropostaMedFreq] = useState('');
  const [propostaObs, setPropostaObs] = useState('');
  const [salvandoProposta, setSalvandoProposta] = useState('');

  // Rejeitar proposta
  const [modalRejeitarProposta, setModalRejeitarProposta] = useState<string | null>(null);
  const [motivoRejProposta, setMotivoRejProposta] = useState('');

  // Propostas pendentes
  const [propostasPendentes, setPropostasPendentes] = useState<any[]>([]);

  // Histórico
  const [modalHistoricoMed, setModalHistoricoMed] = useState(false);
  const [medHistorico, setMedHistorico] = useState<Medicacao[]>([]);
  const [loadingHistoricoMed, setLoadingHistoricoMed] = useState(false);

  const dlgPropor = useDialogoAcessivel({ aberto: modalPropor, onFechar: () => setModalPropor(false), titulo: 'Propor medicação' });
  const dlgRejeitarProposta = useDialogoAcessivel({ aberto: !!modalRejeitarProposta, onFechar: () => setModalRejeitarProposta(null), titulo: 'Rejeitar proposta' });
  const dlgHistoricoMed = useDialogoAcessivel({ aberto: modalHistoricoMed, onFechar: () => setModalHistoricoMed(false), titulo: 'Histórico de medicação' });
  const dlgQrMed = useDialogoAcessivel({ aberto: !!qrMed, onFechar: () => setQrMed(null), titulo: 'Etiqueta de unidose' });

  // Confirm modal
  const [confirmarAcao, setConfirmarAcao] = useState<{
    titulo: string; mensagem: string; variant: 'danger' | 'warning';
    onConfirmar: () => void;
  } | null>(null);

  // Stewardship antibiótico
  const [stewardship, setStewardship] = useState<any[]>([]);
  const [sugestaoExpandida, setSugestaoExpandida] = useState<string | null>(null);
  const [aprovandoStewardship, setAprovandoStewardship] = useState<string | null>(null);

  const carregarPropostas = useCallback(async () => {
    if (role !== 'medico') return; // QA-03: só o médico aprova propostas
    try {
      const { data } = await api.get(`/medicacao/pendentes-aprovacao-medico`);
      setPropostasPendentes((data ?? []).filter((p: any) => p.doenteId === doenteId));
    } catch { /* vazio */ }
  }, [doenteId, role]);

  useEffect(() => { carregarPropostas(); }, [carregarPropostas]);

  useEffect(() => {
    api.get(`/stewardship/${doenteId}`)
      .then(r => setStewardship(r.data ?? []))
      .catch(() => { /* vazio */ });
  }, [doenteId]);

  useEffect(() => {
    if (!modalMed || medNome.trim().length < 3) { setInteracoes([]); return; }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const { data } = await api.get(`/medicacao/interacoes?doenteId=${doenteId}&nome=${encodeURIComponent(medNome.trim())}`);
        setInteracoes(data ?? []);
      } catch {
        setInteracoes([]);
      }
    }, 500);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [medNome, modalMed, doenteId]);

  const temInteracaoGrave = interacoes.some(i => i.severidade === 'grave' || i.severidade === 'contraindicada');

  // PROD-05: sugestões do catálogo enquanto se escreve (DCI e marcas).
  useEffect(() => {
    if (!modalMed || medNome.trim().length < 3 || catalogoItem) { if (!catalogoItem) setCatalogoOpcoes([]); return; }
    const t = setTimeout(() => {
      api.get('/catalogo', { params: { search: medNome.trim().split(/\s+/)[0] } })
        .then((r) => setCatalogoOpcoes((r.data ?? []).slice(0, 15)))
        .catch(() => setCatalogoOpcoes([]));
    }, 300);
    return () => clearTimeout(t);
  }, [medNome, modalMed, catalogoItem]);

  const escolherDoNome = (texto: string) => {
    const item = catalogoOpcoes.find((c) => rotuloCatalogo(c) === texto);
    setMedNome(item ? `${item.dci}${item.concentracao ? ` ${item.concentracao}` : ''}` : texto);
    setCatalogoItem(item ? { id: item.id, dci: item.dci, codigoATC: item.codigoATC } : null);
    if (item?.via && !medVia) setMedVia(item.via);
    setAjusteRenal(null);
  };

  const submeterMed = async () => {
    if (!medNome.trim() || !(doseVemDoEsquema(insulina) || Number(medDose.replace(',', '.')) > 0) || !medVia.trim() || !medFreq.trim()) return;
    if (temInteracaoGrave && !justificativaInteracao.trim()) {
      setErroModal('Interação grave detetada — é obrigatório registar a justificação clínica.');
      return;
    }
    setSalvando(true); setErroModal('');
    try {
      const { data: criada } = await api.post('/medicacao/prescrever', {
        doenteId, nome: medNome, doseValor: Number(medDose.replace(',', '.')) || undefined, doseUnidade: medUnidade, via: medVia, frequencia: medFreq,
        ...(medIndicacao.trim() ? { indicacao: medIndicacao.trim() } : {}), ...(medDuracao ? { duracaoDias: Number(medDuracao) } : {}),
        ...(medFreq === 'SOS' ? { intervaloMinimoH: Number(sosIntervalo), ...(sosMaxDia ? { maxDosesDia: Number(sosMaxDia) } : {}) } : {}),
        ...doseExtra.corpo(overrides.includes('perfusao') ? justificacaoOverride : undefined),
        ...(catalogoItem ? { catalogoId: catalogoItem.id } : {}), ...insulina,
        // A justificação da interacção grave, escrita ao ver o aviso, vai no campo certo (antes ia no da alergia).
        ...(temInteracaoGrave && justificativaInteracao ? { forcarInteracao: true, justificativaInteracao } : {}),
        ...(overrides.includes('dose') ? { forcarDoseAcimaMaximo: true, justificativaDose: justificacaoOverride } : {}),
        ...(overrides.includes('alergia') ? { forcarApesarDeAlergia: true, justificativaOverride: justificacaoOverride } : {}),
        ...(overrides.includes('duplicacao') ? { forcarDuplicacao: true, justificativaDuplicacao: justificacaoOverride } : {}),
        ...(overrides.includes('interacao') ? { forcarInteracao: true, justificativaInteracao: justificacaoOverride } : {}),
        ...(overrides.includes('fora_catalogo') ? { justificacaoForaCatalogo: justificacaoOverride } : {}),
      });
      toast.success('Prescrição guardada');
      // QA-06 / PROD-04: nome não reconhecido pelo verificador de alergias, ou frequência sem horário.
      if (criada?.avisoNomeNaoReconhecido) toast.warning(criada.avisoNomeNaoReconhecido);
      if (criada?.avisoFrequencia) toast.warning(criada.avisoFrequencia);
      if (criada?.avisoForaCatalogo) toast.warning(criada.avisoForaCatalogo);
      if (criada?.avisoRenal) toast.warning(criada.avisoRenal);
      (criada?.avisosInfusao ?? []).forEach((a: string) => toast.warning(a));
      setModalMed(false); doseExtra.limpar(); setInsulina(null); setMedNome(''); setMedDose(''); setMedUnidade('mg'); setMedIndicacao(''); setMedDuracao(''); setMedVia(''); setMedFreq(''); setCatalogoItem(null);
      setInteracoes([]); setJustificativaInteracao(''); setOverrides([]); setJustificacaoOverride('');
      onRefresh();
    } catch (e: any) {
      const msg: string = e?.response?.data?.message ?? 'Erro ao prescrever medicação';
      // 409 com motivo clínico: mostra o motivo e pede a justificação para o override.
      const tipo: Override | null = e?.response?.status !== 409 ? null
        : /^DOSE:/.test(msg) ? 'dose' : /^ALERGIA:/.test(msg) ? 'alergia' : /^DUPLICACAO:/.test(msg) ? 'duplicacao'
          : /^INTERACAO:/.test(msg) ? 'interacao' : /^FORA_CATALOGO:/.test(msg) ? 'fora_catalogo' : /^LIMITE_PERFUSAO:/.test(msg) ? 'perfusao' : null;
      if (tipo) setOverrides((xs) => (xs.includes(tipo) ? xs : [...xs, tipo]));
      setErroModal(msg.replace(/^LIMITE_PERFUSAO: /, '').replace(/ Para prescrever mesmo assim, envie .*$/, ''));
    } finally { setSalvando(false); }
  };

  // QA-14: descontinuar é uma decisão terapêutica — fica o motivo e o autor (se não for o médico, o prescritor confirma).
  const concluirMedicacao = async (medId: string, nome: string, dose?: string) => { // UX-15: o diálogo nomeia o fármaco
    const motivo = await pedirTexto({ titulo: `Descontinuar ${nome}${dose ? ` ${dose}` : ''}`, rotulo: 'Motivo da descontinuação', botao: 'Descontinuar', minimo: 5,
      descricao: 'A prescrição deixa de estar ativa. Fica no processo com o seu nome, a hora e o motivo; se não for o médico, o prescritor recebe uma tarefa para confirmar.',
      placeholder: 'Ex.: fim do tratamento, reação adversa' });
    if (!motivo) return;
    try {
      await api.patch(`/medicacao/${medId}/descontinuar`, { motivo });
      toast.success('Medicação descontinuada');
      onRefresh();
    } catch (e: any) { toast.error(e?.response?.data?.message ?? 'Erro ao guardar'); }
  };

  const submeterProposta = async () => {
    if (!propostaMedNome.trim() || !propostaMedDose.trim() || !propostaMedVia.trim() || !propostaMedFreq.trim()) return;
    setSalvandoProposta('propor');
    try {
      await api.post('/medicacao/propor', {
        doenteId, nome: propostaMedNome, dose: propostaMedDose, via: propostaMedVia, frequencia: propostaMedFreq, observacoes: propostaObs || undefined,
        // QA-08: em SOS a API exige intervalo mínimo; o médico pode ajustá-lo ao aprovar.
        ...(propostaMedFreq === 'SOS' ? { intervaloMinimoH: 4 } : {}),
      });
      toast.success('Proposta de prescrição enviada ao médico');
      setModalPropor(false);
      setPropostaMedNome(''); setPropostaMedDose(''); setPropostaMedVia(''); setPropostaMedFreq(''); setPropostaObs('');
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Erro ao propor prescrição');
    } finally { setSalvandoProposta(''); }
  };

  const aprovarProposta = async (medicacaoId: string) => {
    setSalvandoProposta('aprovar');
    try {
      await api.patch(`/medicacao/${medicacaoId}/aprovar-medico`);
      toast.success('Prescrição aprovada — segue para validação da farmácia');
      onRefresh(); carregarPropostas();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Erro ao aprovar');
    } finally { setSalvandoProposta(''); }
  };

  const rejeitarProposta = async () => {
    if (!modalRejeitarProposta || !motivoRejProposta.trim()) return;
    setSalvandoProposta('rejeitar');
    try {
      await api.patch(`/medicacao/${modalRejeitarProposta}/rejeitar-medico`, { motivoRejeicao: motivoRejProposta });
      toast.success('Proposta rejeitada');
      setModalRejeitarProposta(null); setMotivoRejProposta('');
      carregarPropostas();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Erro ao rejeitar');
    } finally { setSalvandoProposta(''); }
  };

  const abrirHistoricoMed = async () => {
    setLoadingHistoricoMed(true);
    setModalHistoricoMed(true);
    try {
      const r = await api.get(`/medicacao/doente/${doenteId}`);
      setMedHistorico(r.data.filter((m: Medicacao) => !m.ativo));
    } catch { setMedHistorico([]); }
    finally { setLoadingHistoricoMed(false); }
  };

  const aprovarDeescalacao = async (stewardshipId: string) => {
    setAprovandoStewardship(stewardshipId);
    try {
      await api.patch(`/stewardship/${stewardshipId}/aprovar`);
      toast.success('De-escalação aprovada');
      setStewardship(prev => prev.map(s => s.id === stewardshipId ? { ...s, aprovadoPor: utilizador?.id } : s));
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? 'Erro ao aprovar de-escalação');
    } finally { setAprovandoStewardship(null); }
  };

  return (
    <>
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm" style={{ padding: '24px' }}>
        <div className="flex items-center gap-2" style={{ marginBottom: '20px' }}>
          <div className="w-7 h-7 rounded-lg bg-pink-50 flex items-center justify-center shrink-0">
            <svg className="w-4 h-4 text-pink-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3H5a2 2 0 00-2 2v4m6-6h10a2 2 0 012 2v4M9 3v18m0 0h10a2 2 0 002-2V9M9 21H5a2 2 0 01-2-2V9m0 0h18" />
            </svg>
          </div>
          <span className="text-sm font-semibold text-slate-700">Medicação Ativa</span>
          {medicacoes.length > 0 && (
            <span className="text-xs font-medium text-pink-600 bg-pink-50 badge-pad py-0.5 rounded-full" style={{ marginLeft: '4px' }}>
              {medicacoes.length}
            </span>
          )}
          <div className="flex items-center gap-1.5" style={{ marginLeft: 'auto' }}>
            <a
              href={`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333'}/v1/medicacao/doente/${doenteId}/mar/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Descarregar MAR PDF"
              title="Descarregar MAR do dia"
              className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center transition-colors">
              <svg className="w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </a>
            <button onClick={abrirHistoricoMed} aria-label="Histórico de medicação"
              className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center transition-colors">
              <svg className="w-3.5 h-3.5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </button>
            {podePrescreveMed && <BtnAdd label="Prescrever medicação" onClick={() => { setErroModal(''); setMedNome(''); setMedDose(''); setMedVia(''); setMedFreq(''); setInteracoes([]); setJustificativaInteracao(''); setOverrides([]); setCatalogoItem(null); setJustificacaoOverride(''); setSosIntervalo('4'); setSosMaxDia(''); doseExtra.limpar(); setModalMed(true); }} />}
            {podeProporMed && (
              <button onClick={() => { setPropostaMedNome(''); setPropostaMedDose(''); setPropostaMedVia(''); setPropostaMedFreq(''); setPropostaObs(''); setModalPropor(true); }}
                aria-label="Propor prescrição"
                className="w-7 h-7 rounded-lg bg-violet-100 hover:bg-violet-200 flex items-center justify-center transition-colors">
                <svg className="w-3.5 h-3.5 text-violet-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
              </button>
            )}
          </div>
        </div>
        {medicacoes.length === 0 ? (
          <p className="text-sm text-slate-500 text-center" style={{ padding: '24px 0' }}>
            {podePrescreveMed ? 'Sem medicação ativa — clique em + para prescrever' : 'Sem medicação ativa'}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {medicacoes.map((m) => {
              const sw = stewardship.find(s => s.medicacaoId === m.id);
              return (
                <div key={m.id} className="bg-slate-50 rounded-xl overflow-hidden">
                  <div className="flex items-start justify-between" style={{ padding: '12px 14px' }}>
                    <div>
                      <p className="text-sm font-semibold text-slate-800">{m.nome}</p>
                      <p className="text-sm font-medium text-slate-600" style={{ marginTop: '2px' }}>{m.dose} · {m.via} · {m.frequencia}</p>
                      <DetalheDose infusao={m.infusao} condicoes={m.condicoes} insulina={insulinaDe(m)} />
                      <IndicacaoEFim indicacao={m.indicacao} dataFimPrevista={m.dataFimPrevista} />
                      {m.prescritoPor && (
                        <p className="text-xs text-slate-500" style={{ marginTop: '2px' }}>Prescrito por {m.prescritoPor.nome}</p>
                      )}
                      {sw && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 bg-blue-100 rounded-full" style={{ padding: '2px 8px', marginTop: '6px' }}>
                          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          Dia {sw.diasTerapia} de antibioterapia
                        </span>
                      )}
                    </div>
                    {/* UX-15: alvos de 32 px e a ação destrutiva com texto, cor e afastada (antes: dois ícones de 24 px). */}
                    <div className="flex items-center gap-4 shrink-0" style={{ marginLeft: '8px' }}>
                      <button
                        onClick={() => setQrMed({ id: m.id, nome: m.nome, dose: m.dose, via: m.via })}
                        title="Etiqueta de unidose (QR assinado)" aria-label={`Etiqueta de unidose de ${m.nome}`}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-violet-50 hover:border-violet-300 flex items-center justify-center transition-colors">
                        <svg className="w-4 h-4 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
                        </svg>
                      </button>
                      {podePrescreveMed && (
                        <button onClick={() => concluirMedicacao(m.id, m.nome, m.dose)} aria-label={`Descontinuar ${m.nome}`}
                          className="h-8 rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50 text-xs font-semibold transition-colors"
                          style={{ padding: '0 10px' }}>{tA11y('discontinue')}</button>
                      )}
                    </div>
                  </div>
                  {sw?.alertaEmitido && !sw?.aprovadoPor && (
                    <div style={{ borderTop: '1px solid #fde68a', padding: '10px 14px' }} className="bg-amber-50">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-amber-800" style={{ marginBottom: '4px' }}>
                            Considerar de-escalação (Dia {sw.diasTerapia}+)
                          </p>
                          {sw.sugestaoIA && (
                            <button onClick={() => setSugestaoExpandida(sugestaoExpandida === sw.id ? null : sw.id)}
                              className="text-xs text-amber-700 underline hover:text-amber-900">
                              {sugestaoExpandida === sw.id ? 'Ocultar sugestão IA' : 'Ver sugestão IA'}
                            </button>
                          )}
                          {sugestaoExpandida === sw.id && sw.sugestaoIA && (
                            <p className="text-xs text-amber-700 bg-amber-100 rounded-lg" style={{ padding: '8px 10px', marginTop: '6px', lineHeight: '1.5' }}>
                              {sw.sugestaoIA}
                            </p>
                          )}
                        </div>
                        {podePrescreveMed && (
                          <button onClick={() => aprovarDeescalacao(sw.id)} disabled={aprovandoStewardship === sw.id}
                            className="text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg disabled:opacity-50 shrink-0"
                            style={{ padding: '5px 10px' }}>
                            {aprovandoStewardship === sw.id ? '...' : 'Aprovar'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Propostas pendentes de aprovação médica */}
        {podePrescreveMed && propostasPendentes.length > 0 && (
          <div style={{ marginTop: '16px', borderTop: '1px solid #f1f5f9', paddingTop: '16px' }}>
            <p className="text-xs font-semibold text-violet-600 uppercase tracking-wide" style={{ marginBottom: '10px' }}>
              Propostas de enfermagem aguardam aprovação ({propostasPendentes.length})
            </p>
            <div className="flex flex-col gap-2">
              {propostasPendentes.map((p) => (
                <div key={p.id} className="flex items-start justify-between bg-violet-50 border border-violet-100 rounded-xl" style={{ padding: '10px 12px' }}>
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{p.nome}</p>
                    <p className="text-xs text-slate-500">{p.dose} · {p.via} · {p.frequencia}</p>
                    {p.prescritoPor && <p className="text-xs text-violet-600" style={{ marginTop: '2px' }}>Proposto por {p.prescritoPor.nome}</p>}
                  </div>
                  <div className="flex gap-1.5 shrink-0" style={{ marginLeft: '8px' }}>
                    <button onClick={() => { setModalRejeitarProposta(p.id); setMotivoRejProposta(''); }}
                      className="text-xs font-semibold border border-red-200 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      style={{ padding: '5px 10px' }}>Rejeitar</button>
                    <button onClick={() => aprovarProposta(p.id)} disabled={salvandoProposta === 'aprovar'}
                      className="text-xs font-semibold bg-violet-600 hover:bg-violet-700 text-white rounded-lg transition-colors disabled:opacity-50"
                      style={{ padding: '5px 10px' }}>Aprovar</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Modal Prescrever */}
      {modalMed && (
        <Modal titulo="Prescrever Medicação" onClose={() => setModalMed(false)}>
          <div className="flex flex-col gap-4" style={{ marginBottom: '20px' }}>
            {/* UX-02: alergias à vista no momento de prescrever */}
            <FaixaAlergiasDoente doenteId={doenteId} compacta />
            <div>
              <label htmlFor="fmedicaca-0" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '8px' }}>Nome do medicamento *</label>
              <input id="fmedicaca-0" autoFocus type="text" value={medNome} list="catalogo-sugestoes"
                onChange={(e) => escolherDoNome(e.target.value)}
                placeholder="Ex: Paracetamol"
                className="w-full border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                style={{ padding: '10px 14px' }} />
              <datalist id="catalogo-sugestoes">
                {catalogoOpcoes.map((c) => <option key={c.id} value={rotuloCatalogo(c)} />)}
              </datalist>
              {medNome.trim().length >= 3 && (
                <p className={`text-xs ${catalogoItem ? 'text-green-700' : 'text-amber-700'}`} style={{ marginTop: '4px' }}>
                  {catalogoItem
                    ? `No catálogo: ${catalogoItem.dci}${catalogoItem.codigoATC ? ` · ATC ${catalogoItem.codigoATC}` : ''}`
                    : 'Escolha da lista do catálogo — texto livre fica sinalizado à farmácia.'}
                </p>
              )}
              {medNome.trim().length >= 3 && (
                <button type="button" onClick={async () => {
                  setLoadingAjusteRenal(true);
                  try {
                    const r = await api.get('/medicacao/ajuste-renal', { params: { doenteId, medicamento: medNome.trim() } });
                    setAjusteRenal(r.data);
                  } catch { setAjusteRenal(null); }
                  finally { setLoadingAjusteRenal(false); }
                }} disabled={loadingAjusteRenal}
                  className="text-xs text-blue-600 hover:text-blue-800 font-medium disabled:opacity-50"
                  style={{ marginTop: '4px' }}>
                  {loadingAjusteRenal ? '⌛ A calcular GFR...' : '💊 Verificar dose renal'}
                </button>
              )}
              {ajusteRenal && (
                <div className={`rounded-xl text-xs border mt-2 ${ajusteRenal.classificacao === 'normal' ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200'}`} style={{ padding: '8px 12px' }}>
                  <div className="font-semibold text-slate-800">
                    GFR: {ajusteRenal.gfr != null ? `${ajusteRenal.gfr} mL/min` : 'Indisponível'}
                    {ajusteRenal.classificacao && <span className="ml-2 capitalize text-slate-600">— {ajusteRenal.classificacao}</span>}
                  </div>
                  {ajusteRenal.aviso && <p className="text-amber-700 mt-0.5">{ajusteRenal.aviso}</p>}
                  {ajusteRenal.doseRecomendada && <p className="text-slate-700 mt-0.5"><strong>Dose:</strong> {ajusteRenal.doseRecomendada} · <strong>Intervalo:</strong> {ajusteRenal.intervalo}</p>}
                  {ajusteRenal.observacoes && <p className="text-slate-500 italic mt-0.5">{ajusteRenal.observacoes}</p>}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><CampoDoseEstruturada valor={medDose} onValor={setMedDose} unidade={medUnidade} onUnidade={setMedUnidade} /><CampoInsulina nome={medNome} onInsulina={setInsulina} onDefinir={(d) => { setMedVia(d.via); setMedUnidade(d.unidade); if (d.frequencia) setMedFreq(d.frequencia); }} /></div>
              <div>
                <label htmlFor="fmedicaca-2" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '8px' }}>Via *</label>
                <select id="fmedicaca-2" value={medVia} onChange={(e) => setMedVia(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                  style={{ padding: '10px 14px' }}>
                  <option value="">Selecionar...</option>
                  <option value="oral">Oral</option>
                  <option value="iv">Intravenosa</option>
                  <option value="im">Intramuscular</option>
                  <option value="sc">Subcutânea</option>
                  <option value="topica">Tópica</option>
                  <option value="inalacao">Inalatória</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="fmedicaca-3" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '8px' }}>Frequência *</label>
              <select id="fmedicaca-3" value={medFreq} onChange={(e) => setMedFreq(e.target.value)}
                className="w-full border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                style={{ padding: '10px 14px' }}>
                <option value="">Selecionar...</option>
                <option value="SOS">SOS (em SOS)</option>
                <option value="1x/dia">1x por dia</option>
                <option value="2x/dia">2x por dia</option>
                <option value="3x/dia">3x por dia</option>
                <option value="4x/dia">4x por dia</option>
                <option value="6x/dia">6x por dia (4/4h)</option>
                <option value="8x/dia">8x por dia (3/3h)</option><option value="às refeições">Às refeições (8, 13 e 19 h)</option><option value="ao deitar">Ao deitar (22 h)</option>
              </select>
            </div>
            <CamposIndicacaoDuracao indicacao={medIndicacao} onIndicacao={setMedIndicacao} duracao={medDuracao} onDuracao={setMedDuracao} />
          </div>
          {medFreq === 'SOS' && <CamposSOS intervalo={sosIntervalo} onIntervalo={setSosIntervalo} maxDia={sosMaxDia} onMaxDia={setSosMaxDia} />}
          <CamposDoseExtra extra={doseExtra} sos={medFreq === 'SOS'} />
          {interacoes.length > 0 && (
            <div style={{ marginBottom: '16px' }}>
              {interacoes.map((int, i) => {
                const isGrave = int.severidade === 'grave';
                return (
                  <div key={i} className={`flex items-start gap-2 rounded-xl text-sm ${isGrave ? 'bg-red-50 border border-red-200 text-red-800' : 'bg-amber-50 border border-amber-200 text-amber-800'}`} style={{ padding: '10px 14px', marginBottom: '8px' }}>
                    <span className="font-bold shrink-0">{isGrave ? '🔴' : '🟡'}</span>
                    <div>
                      <p className="font-semibold text-xs uppercase tracking-wide" style={{ marginBottom: '2px' }}>
                        {isGrave ? 'Major' : 'Moderada'} — {int.med2}
                      </p>
                      <p className="text-xs">{int.descricao}</p>
                    </div>
                  </div>
                );
              })}
              {temInteracaoGrave && (
                <div style={{ marginTop: '8px' }}>
                  <span className="block text-xs font-semibold text-red-700 uppercase tracking-wide" style={{ marginBottom: '4px' }}>
                    Justificação clínica obrigatória *
                  </span>
                  <textarea
                    rows={2}
                    value={justificativaInteracao}
                    onChange={(e) => setJustificativaInteracao(e.target.value)}
                    placeholder="Fundamente clinicamente a prescrição apesar da interação grave..."
                    className="w-full border border-red-300 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
                    style={{ padding: '8px 12px' }}
                  />
                </div>
              )}
            </div>
          )}
          {erroModal && <ErroBox texto={erroModal} />}
          {overridePedido && (
            <div style={{ marginBottom: '16px' }}>
              <label htmlFor="just-override" className="block text-xs font-semibold text-red-700 uppercase tracking-wide" style={{ marginBottom: '4px' }}>
                Justificação clínica para prescrever mesmo assim * (mín. 20 caracteres — fica registada)
                {overrides.length > 1 && <span className="block normal-case font-normal text-red-600">Aplica-se a: {overrides.join(', ').replace('fora_catalogo', 'fora do catálogo').replace('perfusao', 'velocidade ou diluição')}</span>}
              </label>
              <textarea id="just-override" rows={2} value={justificacaoOverride} onChange={(e) => setJustificacaoOverride(e.target.value)}
                className="w-full border border-red-300 rounded-xl text-sm text-slate-800 resize-none" style={{ padding: '8px 12px' }} />
            </div>
          )}
          <ModalFooter onCancel={() => setModalMed(false)} onConfirm={submeterMed}
            loading={salvando}
            disabled={!medNome.trim() || !(doseVemDoEsquema(insulina) || Number(medDose.replace(',', '.')) > 0) || !medVia || !medFreq || (temInteracaoGrave && !justificativaInteracao.trim())
              || (medFreq === 'SOS' && !(Number(sosIntervalo) >= 1)) || doseExtra.invalida
              || (overridePedido && justificacaoOverride.trim().length < 20)}
            labelConfirm={overridePedido ? 'Prescrever com justificação' : 'Prescrever'} />
        </Modal>
      )}

      {/* Modal Propor Prescrição (enfermeiro) */}
      {modalPropor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div {...dlgPropor.propsPainel} className="bg-white rounded-2xl shadow-2xl w-full overflow-y-auto" style={{ maxWidth: '440px', padding: '32px', margin: '0 16px', maxHeight: '90vh' }}>
            <div className="flex items-center justify-between" style={{ marginBottom: '24px' }}>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Propor Prescrição</h2>
                <p className="text-xs text-violet-600 font-medium" style={{ marginTop: '2px' }}>Aguardará aprovação do médico responsável</p>
              </div>
              <button aria-label={tA11y('close')} onClick={() => setModalPropor(false)} className="text-slate-500 hover:text-slate-600 text-xl font-bold">✕</button>
            </div>
            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="fmedicaca-4" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '6px' }}>Medicamento *</label>
              <input id="fmedicaca-4" autoFocus type="text" value={propostaMedNome} onChange={e => setPropostaMedNome(e.target.value)}
                className="w-full border border-slate-200 rounded-xl text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-violet-500"
                style={{ padding: '10px 14px' }} placeholder="Ex: Paracetamol 500mg" />
            </div>
            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="fmedicaca-5" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '6px' }}>Dose *</label>
              <input id="fmedicaca-5" type="text" value={propostaMedDose} onChange={e => setPropostaMedDose(e.target.value)}
                className="w-full border border-slate-200 rounded-xl text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-violet-500"
                style={{ padding: '10px 14px' }} placeholder="Ex: 500mg" />
            </div>
            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="fmedicaca-6" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '6px' }}>Via *</label>
              <select id="fmedicaca-6" value={propostaMedVia} onChange={e => setPropostaMedVia(e.target.value)}
                className="w-full border border-slate-200 rounded-xl text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-violet-500"
                style={{ padding: '10px 14px' }}>
                <option value="">Selecionar...</option>
                {['Oral','IV','IM','SC','Tópica','Inalatória','SL','Retal','Nasal'].map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="fmedicaca-7" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '6px' }}>Frequência *</label>
              <select id="fmedicaca-7" value={propostaMedFreq} onChange={e => setPropostaMedFreq(e.target.value)}
                className="w-full border border-slate-200 rounded-xl text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-violet-500"
                style={{ padding: '10px 14px' }}>
                <option value="">Selecionar...</option>
                {['SOS','1x/dia','2x/dia','3x/dia','4x/dia','6/6h','8/8h','12/12h','Contínuo'].map(f => <option key={f} value={f}>{f}</option>)}
              </select>
            </div>
            <div style={{ marginBottom: '24px' }}>
              <label htmlFor="fmedicaca-8" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '6px' }}>Observações clínicas</label>
              <textarea id="fmedicaca-8" value={propostaObs} onChange={e => setPropostaObs(e.target.value)} rows={2}
                className="w-full border border-slate-200 rounded-xl text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-violet-500 resize-none"
                style={{ padding: '10px 14px' }} placeholder="Justificação clínica, alergias conhecidas..." />
            </div>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setModalPropor(false)}  style={{ padding: '11px' }}>Cancelar</Button>
              <button onClick={submeterProposta} disabled={salvandoProposta === 'propor' || !propostaMedNome.trim() || !propostaMedDose.trim() || !propostaMedVia || !propostaMedFreq}
                className="flex-1 bg-violet-600 hover:bg-violet-700 text-white font-semibold rounded-xl disabled:opacity-50" style={{ padding: '11px' }}>
                {salvandoProposta === 'propor' ? 'A enviar...' : 'Propor ao Médico'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Rejeitar Proposta */}
      {modalRejeitarProposta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div {...dlgRejeitarProposta.propsPainel} className="bg-white rounded-2xl shadow-2xl w-full" style={{ maxWidth: '400px', padding: '32px', margin: '0 16px' }}>
            <div className="flex items-center justify-between" style={{ marginBottom: '20px' }}>
              <h2 className="text-lg font-bold text-slate-900">Rejeitar Proposta</h2>
              <button aria-label={tA11y('close')} onClick={() => setModalRejeitarProposta(null)} className="text-slate-500 hover:text-slate-600 text-xl font-bold">✕</button>
            </div>
            <div style={{ marginBottom: '20px' }}>
              <label htmlFor="fmedicaca-9" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide" style={{ marginBottom: '6px' }}>Motivo *</label>
              <textarea id="fmedicaca-9" value={motivoRejProposta} onChange={e => setMotivoRejProposta(e.target.value)} rows={3}
                className="w-full border border-slate-200 rounded-xl text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-red-500 resize-none"
                style={{ padding: '10px 14px' }} placeholder="Ex: Contra-indicação com medicação atual..." />
            </div>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setModalRejeitarProposta(null)}  style={{ padding: '11px' }}>Cancelar</Button>
              <Button variant="danger" className="flex-1" onClick={rejeitarProposta} disabled={!motivoRejProposta.trim() || salvandoProposta === 'rejeitar'}
                 style={{ padding: '11px' }}>Rejeitar</Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Histórico de Medicação */}
      {modalHistoricoMed && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" style={{ backdropFilter: 'blur(4px)' }}>
          <div {...dlgHistoricoMed.propsPainel} className="bg-white rounded-2xl shadow-2xl w-full" style={{ maxWidth: '520px', padding: '32px', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
            <div className="flex items-center justify-between" style={{ marginBottom: '24px' }}>
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <h2 className="text-xl font-bold text-slate-900">Histórico de Medicação</h2>
              </div>
              <button aria-label={tA11y('close')} onClick={() => setModalHistoricoMed(false)} className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center transition-colors">
                <svg className="w-4 h-4 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {loadingHistoricoMed ? (
                <div className="flex items-center justify-center gap-2 text-slate-500" style={{ padding: '40px 0' }}>
                  <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <span className="text-sm">A carregar...</span>
                </div>
              ) : medHistorico.length === 0 ? (
                <p className="text-sm text-slate-500 text-center" style={{ padding: '40px 0' }}>Sem medicações concluídas</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {medHistorico.map((m) => (
                    <div key={m.id} className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50" style={{ padding: '12px 14px' }}>
                      <svg className="w-4 h-4 text-slate-500 shrink-0" style={{ marginTop: '2px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                      </svg>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-700">{m.nome}</p>
                        <p className="text-sm font-medium text-slate-600" style={{ marginTop: '2px' }}>{m.dose} · {m.via} · {m.frequencia}</p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5" style={{ marginTop: '4px' }}>
                          <span className="text-xs text-slate-500">Início: {new Date(m.iniciadoEm).toLocaleDateString('pt-PT')}</span>
                          {m.terminadoEm && (
                            <>
                              <span className="text-slate-300 text-xs">·</span>
                              <span className="text-xs text-slate-500">Fim: {new Date(m.terminadoEm).toLocaleDateString('pt-PT')}</span>
                            </>
                          )}
                          {m.prescritoPor && (
                            <>
                              <span className="text-slate-300 text-xs">·</span>
                              <span className="text-xs text-slate-500">Por {m.prescritoPor.nome}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!confirmarAcao}
        titulo={confirmarAcao?.titulo ?? ''}
        mensagem={confirmarAcao?.mensagem ?? ''}
        variant={confirmarAcao?.variant ?? 'danger'}
        onConfirmar={confirmarAcao?.onConfirmar ?? (() => { /* vazio */ })}
        onCancelar={() => setConfirmarAcao(null)}
      />

      {/* Modal QR 5 Certos */}
      {qrMed && (
        <div role="presentation" className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
          style={{ backdropFilter: 'blur(4px)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setQrMed(null); }}>
          <div {...dlgQrMed.propsPainel} className="bg-white rounded-2xl shadow-2xl" style={{ padding: '32px', maxWidth: '320px', width: '90%' }}>
            <div className="flex items-center justify-between" style={{ marginBottom: '16px' }}>
              <h3 className="text-base font-bold text-slate-900">Etiqueta de unidose</h3>
              <button aria-label={tA11y('close')} onClick={() => setQrMed(null)} className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center">
                <svg className="w-4 h-4 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex items-center justify-center bg-white rounded-xl border border-slate-100" style={{ padding: '20px', marginBottom: '16px' }}>
              {qrAssinado ? <QRCode value={qrAssinado} size={200} />
                : qrErro ? <p role="alert" className="text-xs text-red-700">{qrErro}</p>
                : <p className="text-xs text-slate-500">A gerar…</p>}
            </div>
            <p className="text-sm font-semibold text-slate-800 text-center" style={{ marginBottom: '4px' }}>{qrMed.nome}</p>
            <p className="text-xs text-slate-500 text-center">{qrMed.dose} · {qrMed.via}</p>
            <p className="text-xs text-slate-500 text-center" style={{ marginTop: '12px' }}>
              Imprima e cole na unidose. À cabeceira, a leitura da etiqueta confirma que é desta prescrição, com esta dose e via.
            </p>
            <a href={`/medicacao/${qrMed.id}/etiqueta`} target="_blank" rel="noopener noreferrer"
              className="block text-center text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg" style={{ marginTop: '12px', padding: '8px 12px' }}>
              Imprimir etiqueta
            </a>
          </div>
        </div>
      )}
    </>
  );
}
