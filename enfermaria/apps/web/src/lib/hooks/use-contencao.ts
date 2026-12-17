import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TipoContencao } from '@org/shared';
import api from '../api';

/** CLI-08 — contenção física/química. */
export interface VigilanciaContencao {
  id: string;
  registadaEm: string;
  circulacaoOk: boolean;
  peleOk: boolean;
  hidratacaoOk: boolean;
  eliminacaoOk: boolean;
  observacoes: string | null;
  registadaPor: { nome: string } | null;
}

export interface Contencao {
  id: string;
  tipo: TipoContencao;
  dispositivo: string;
  motivo: string;
  iniciadaEm: string;
  validaAte: string;
  intervaloVigilanciaH: number;
  familiaInformada: boolean;
  notaFamilia: string | null;
  reavaliacoes: number;
  terminadaEm: string | null;
  motivoFim: string | null;
  prescritaPor: { nome: string } | null;
  terminadaPor: { nome: string } | null;
  vigilancias: VigilanciaContencao[];
  estado: 'ativa' | 'expirada' | 'terminada';
  proximaVigilancia: string | null;
  vigilanciaEmAtraso: boolean;
}

const chave = (doenteId: string) => ['contencoes', doenteId] as const;

export function useContencoes(doenteId: string) {
  return useQuery<Contencao[]>({
    queryKey: chave(doenteId),
    queryFn: () => api.get(`/contencoes/doente/${doenteId}`).then((r) => r.data),
  });
}

export function useAcoesContencao(doenteId: string) {
  const qc = useQueryClient();
  const reler = () => qc.invalidateQueries({ queryKey: chave(doenteId) });
  return {
    prescrever: useMutation({
      mutationFn: (corpo: { tipo: TipoContencao; dispositivo: string; motivo: string; duracaoHoras: number; intervaloVigilanciaH: number; familiaInformada: boolean; notaFamilia?: string }) =>
        api.post('/contencoes', { doenteId, ...corpo }),
      onSuccess: reler,
    }),
    vigilancia: useMutation({
      mutationFn: ({ id, ...corpo }: { id: string; circulacaoOk: boolean; peleOk: boolean; hidratacaoOk: boolean; eliminacaoOk: boolean; observacoes?: string }) =>
        api.post(`/contencoes/${id}/vigilancia`, corpo),
      onSuccess: reler,
    }),
    renovar: useMutation({
      mutationFn: ({ id, ...corpo }: { id: string; duracaoHoras: number; motivo: string }) => api.post(`/contencoes/${id}/renovar`, corpo),
      onSuccess: reler,
    }),
    terminar: useMutation({
      mutationFn: ({ id, motivo }: { id: string; motivo: string }) => api.post(`/contencoes/${id}/terminar`, { motivo }),
      onSuccess: reler,
    }),
  };
}
