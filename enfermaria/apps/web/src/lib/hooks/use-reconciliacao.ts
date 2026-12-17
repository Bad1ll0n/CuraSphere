import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DecisaoMedicacaoHabitual, FonteMedicacaoHabitual } from '@org/shared';
import api from '../api';

/** CLI-07 — reconciliação terapêutica à admissão, por medicamento habitual. */
export interface LinhaMedicacaoHabitual {
  id: string;
  nome: string;
  dose: string | null;
  via: string | null;
  frequencia: string | null;
  fonte: FonteMedicacaoHabitual;
  colhidaEm: string;
  colhidaPor: { nome: string; role: string } | null;
  decisao: DecisaoMedicacaoHabitual | null;
  decisaoNota: string | null;
  decididaEm: string | null;
  decididaPor: { nome: string } | null;
  medicacao: { id: string; nome: string; dose: string; via: string; frequencia: string; ativo: boolean } | null;
}

export interface ReconciliacaoAdmissao {
  estado: 'por_colher' | 'por_decidir' | 'reconciliada';
  prazo: string;
  emAtraso: boolean;
  reconciliadaEm: string | null;
  porDecidir: number;
  dataAdmissao: string;
  semMedicacaoHabitualEm: string | null;
  linhas: LinhaMedicacaoHabitual[];
}

const chave = (doenteId: string) => ['reconciliacao-admissao', doenteId] as const;

export function useReconciliacaoAdmissao(doenteId: string) {
  return useQuery<ReconciliacaoAdmissao>({
    queryKey: chave(doenteId),
    queryFn: () => api.get(`/reconciliacao-medicacao/admissao/${doenteId}`).then((r) => r.data),
  });
}

export function useAcoesReconciliacao(doenteId: string) {
  const qc = useQueryClient();
  const reler = () => qc.invalidateQueries({ queryKey: chave(doenteId) });
  return {
    registar: useMutation({
      mutationFn: (corpo: { nome: string; dose?: string; via?: string; frequencia?: string; fonte: FonteMedicacaoHabitual }) =>
        api.post(`/reconciliacao-medicacao/admissao/${doenteId}/linhas`, corpo),
      onSuccess: reler,
    }),
    semMedicacao: useMutation({
      mutationFn: () => api.post(`/reconciliacao-medicacao/admissao/${doenteId}/sem-medicacao`),
      onSuccess: reler,
    }),
    decidir: useMutation({
      mutationFn: ({ linhaId, ...corpo }: { linhaId: string; decisao: DecisaoMedicacaoHabitual; medicacaoId?: string; nota?: string }) =>
        api.patch(`/reconciliacao-medicacao/admissao/linhas/${linhaId}/decisao`, corpo),
      onSuccess: reler,
    }),
    remover: useMutation({
      mutationFn: (linhaId: string) => api.delete(`/reconciliacao-medicacao/admissao/linhas/${linhaId}`),
      onSuccess: reler,
    }),
  };
}
