'use client';

import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { useTranslations } from 'next-intl';
import { AtalhoModulo, DashboardHeader, SOSBannerGlobal } from '../partilhado';
import { AgoraNoTurno } from '../agora';
import { DistribuicaoNews2 } from '../distribuicao-news2';

/**
 * Enfermagem e auxiliares. O turno, os doentes que precisam de atenção e os pendentes estão no bloco
 * "Agora"; aqui fica o que é só deste papel. Antes havia contadores soltos, a lista de todos os doentes
 * e um "turno em curso" que só lia os turnos abertos à mão e nunca aparecia com a escala.
 */
export function DashboardEnfermeiro({ utilizador }: { utilizador: any }) {
  const tN2 = useTranslations('news2Distribution');
  // auxiliar partilha este dashboard mas não tem acesso a /dashboard/news2 (clínico) — evitar o pedido
  const podeNews2 = utilizador.role === 'enfermeiro';
  const { data: news2Data } = useQuery({
    queryKey: ['dash-enfermeiro-news2'],
    queryFn: () => api.get('/dashboard/news2?ambito=meus').then((r) => r.data),
    enabled: podeNews2,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  const isUCI = utilizador.subRole === 'enf_uci';

  return (
    <>
      <DashboardHeader utilizador={utilizador} />
      <SOSBannerGlobal />
      <AgoraNoTurno utilizador={utilizador} />
      {/* UX-03: cada número leva aos doentes do turno. */}
      {news2Data && <div style={{ marginBottom: '24px' }}><DistribuicaoNews2 dados={news2Data} destino="/meu-turno" titulo={tN2('titleMine', { n: news2Data.totalAtivos ?? 0 })} /></div>}
      {isUCI && <AtalhoModulo href="/doentes" titulo="Dispositivos Invasivos" descricao="Cateteres, ventiladores e drenos — na ficha de cada doente, separador «Vitais e escalas»" />}
    </>
  );
}
