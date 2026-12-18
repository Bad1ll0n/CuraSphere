import { useQuery } from '@tanstack/react-query';
import api from '../api';

/** Prescrições à espera de validação. A chave começa por 'farmacia': validar ou rejeitar atualiza o número. */
export function usePorValidarCount(ativo: boolean) {
  return useQuery<{ count: number }>({
    queryKey: ['farmacia', 'validacao', 'contagem'],
    queryFn: () => api.get('/medicacao/pendentes-validacao/contagem').then((r) => r.data),
    enabled: ativo,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
