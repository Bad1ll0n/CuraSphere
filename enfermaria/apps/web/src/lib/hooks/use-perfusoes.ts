import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AcessoPerfusao, ResumoPerfusao, TipoEventoPerfusao, TipoPerfusao, UnidadeFarmacoPerfusao, UnidadeRitmoPerfusao } from '@org/shared';
import api from '../api';
import { useInvalidarTurno } from './use-resumo-clinico';

/** CLI-06 — perfusões e fluidoterapia. */
export interface EventoPerfusao {
  id: string;
  tipo: TipoEventoPerfusao;
  ocorridoEm: string;
  ritmoMlH: number | null;
  volumeMl: number;
  origemVolume: 'estimado' | 'bomba';
  observacoes: string | null;
  registadoPor: { nome: string } | null;
  segundoVerificador: { nome: string } | null;
}

export interface Perfusao extends ResumoPerfusao {
  tipo: TipoPerfusao;
  solucao: string;
  acesso: AcessoPerfusao;
  farmacoQuantidade: number | null;
  farmacoUnidade: string | null;
  pesoKg: number | null;
  doseRitmoUnidade: UnidadeRitmoPerfusao;
  doseAtual: number | null;
  alvoTitulacao: string | null;
  duracaoH: number | null;
  justificacaoLimite: string | null;
  totalInfundidoMl: number;
  concentracao: { valor: number; base: 'mg' | 'UI' } | null;
  medicacao: {
    id: string; nome: string; dose: string; indicacao: string | null; estadoValidacao: string | null;
    motivoDescontinuacao: string | null; prescritoPor: { nome: string } | null;
  };
  eventos: EventoPerfusao[];
}

export interface CorpoPerfusao {
  tipo: TipoPerfusao;
  nome?: string;
  solucao: string;
  volumeMl: number;
  farmacoQuantidade?: number;
  farmacoUnidade?: UnidadeFarmacoPerfusao;
  potassioMmol?: number;
  acesso: AcessoPerfusao;
  pesoKg?: number;
  ritmo: number;
  ritmoUnidade: UnidadeRitmoPerfusao;
  ritmoMin?: number;
  ritmoMax?: number;
  alvoTitulacao?: string;
  duracaoH?: number;
  indicacao?: string;
  justificacaoLimite?: string;
  justificacaoForaCatalogo?: string;
  forcarApesarDeAlergia?: boolean;
  justificativaOverride?: string;
  forcarDuplicacao?: boolean;
  justificativaDuplicacao?: string;
  forcarInteracao?: boolean;
  justificativaInteracao?: string;
}

const chave = (doenteId: string) => ['perfusoes', doenteId] as const;

export function usePerfusoes(doenteId: string) {
  return useQuery<Perfusao[]>({
    queryKey: chave(doenteId),
    queryFn: () => api.get(`/perfusoes/doente/${doenteId}`).then((r) => r.data),
  });
}

/** Um registo muda a perfusão, o MAR e o turno. */
export function useInvalidarPerfusoes() {
  const qc = useQueryClient();
  const invalidarTurno = useInvalidarTurno();
  return () => {
    void qc.invalidateQueries({ queryKey: ['perfusoes'] });
    invalidarTurno();
  };
}

export function useAcoesPerfusao(doenteId: string) {
  const reler = useInvalidarPerfusoes();
  return {
    prescrever: useMutation({
      mutationFn: (corpo: CorpoPerfusao) => api.post<{ ritmoMlH: number; avisos: string[] }>('/perfusoes', { doenteId, ...corpo }).then((r) => r.data),
      onSuccess: reler,
    }),
    ritmoPrescrito: useMutation({
      mutationFn: ({ id, ...corpo }: { id: string; ritmo: number; justificacaoLimite?: string }) =>
        api.post<{ ritmoMlH: number; avisos: string[] }>(`/perfusoes/${id}/ritmo-prescrito`, corpo).then((r) => r.data),
      onSuccess: reler,
    }),
  };
}
