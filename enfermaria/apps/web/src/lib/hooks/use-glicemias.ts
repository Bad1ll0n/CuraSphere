import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FaixaInsulina, RegimeInsulina } from '@org/shared';
import api from '../api';

/** CLI-02 — glicemia capilar e dose de insulina por esquema. */
export interface Glicemia {
  id: string;
  valor: number;
  momento: string;
  cetonemia: number | null;
  medidoEm: string;
  observacoes: string | null;
  registadoPor?: { nome: string } | null;
}

export interface RespostaGlicemia {
  glicemia: Glicemia;
  alerta?: { id: string | null; tipo: 'hipoglicemia' | 'hiperglicemia'; grave: boolean };
  protocolo?: string[];
}

export interface DoseInsulina {
  /** `null` só na basal, que não espera por uma medição. */
  glicemia: { id: string; valor: number; medidoEm: string } | null;
  regime: RegimeInsulina;
  fixa: number;
  correcao: number | null;
  faixa: FaixaInsulina | null;
  unidades: number | null;
}

export function useGlicemias(doenteId: string | undefined, dias = 7) {
  return useQuery<Glicemia[]>({
    queryKey: ['glicemias', doenteId, dias],
    queryFn: () => api.get(`/glicemias/doente/${doenteId}?dias=${dias}`).then((r) => r.data),
    enabled: !!doenteId,
    staleTime: 15_000,
  });
}

export function useRegistarGlicemia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (corpo: { doenteId: string; valor: number; momento: string; cetonemia?: number; observacoes?: string }) =>
      api.post<RespostaGlicemia>('/glicemias', corpo).then((r) => r.data),
    onSuccess: (_r, v) => {
      qc.invalidateQueries({ queryKey: ['glicemias', v.doenteId] });
      qc.invalidateQueries({ queryKey: ['dose-insulina'] });
    },
  });
}

/** A dose pelo esquema; um 409 (sem glicemia recente, sem esquema) vem como `erro`. */
export function useDoseInsulina(medicacaoId: string | undefined, ativo: boolean, semRefeicao = false) {
  return useQuery<DoseInsulina, { response?: { status?: number; data?: { message?: string } } }>({
    queryKey: ['dose-insulina', medicacaoId, semRefeicao],
    queryFn: () => api.get(`/glicemias/dose-insulina/${medicacaoId}${semRefeicao ? '?semRefeicao=1' : ''}`).then((r) => r.data),
    enabled: !!medicacaoId && ativo,
    retry: false,
    staleTime: 0,
  });
}
