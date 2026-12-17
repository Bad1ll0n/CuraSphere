'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { aoEscrever } from './api';

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 5 * 60 * 1000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  // UX-06: depois de qualquer escrita (registo clínico direto ou a fila a esvaziar), a faixa, o
  // NEWS2 do cabeçalho e o "O meu turno" relêem-se — antes ficavam com o valor anterior até outro
  // ecrã forçar a leitura. Só as queries montadas voltam a pedir.
  useEffect(() => aoEscrever((url) => {
    if (url.includes('/auth/')) return;
    void client.invalidateQueries({ queryKey: ['resumo'] });
  }), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
