import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AlvoSpO2, DispositivoOxigenio } from '@org/shared';
import api from '../api';

/** CLI-06 — oxigenoterapia prescrita com alvo de SpO₂. */
export interface PrescricaoOxigenio {
  id: string;
  dispositivo: DispositivoOxigenio;
  debito: string;
  alvo: AlvoSpO2;
  iniciadaEm: string;
  terminadaEm: string | null;
  motivoFim: string | null;
  prescritaPor: { nome: string } | null;
}

const chave = (doenteId: string) => ['oxigenio', doenteId] as const;

export function useOxigenio(doenteId: string) {
  return useQuery<PrescricaoOxigenio[]>({
    queryKey: chave(doenteId),
    queryFn: () => api.get(`/oxigenio/doente/${doenteId}`).then((r) => r.data),
  });
}

export function useAcoesOxigenio(doenteId: string) {
  const qc = useQueryClient();
  const reler = () => qc.invalidateQueries({ queryKey: chave(doenteId) });
  return {
    prescrever: useMutation({
      mutationFn: (corpo: { dispositivo: DispositivoOxigenio; debito: string; alvo: AlvoSpO2 }) => api.post('/oxigenio', { doenteId, ...corpo }),
      onSuccess: reler,
    }),
    terminar: useMutation({
      mutationFn: ({ id, motivo }: { id: string; motivo: string }) => api.post(`/oxigenio/${id}/terminar`, { motivo }),
      onSuccess: reler,
    }),
  };
}
