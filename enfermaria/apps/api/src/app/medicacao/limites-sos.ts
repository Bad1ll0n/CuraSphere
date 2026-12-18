import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { eSOS } from './limites-dose';

/**
 * QA-08: SOS sem intervalo mínimo nem máximo diário deixava registar 3 tomas em 9 s. Prescrições
 * SOS antigas, sem intervalo definido, usam 1 h — o suficiente para apanhar o registo em duplicado
 * ou dois enfermeiros no mesmo doente. Devolve a justificação quando se dá fora dos limites.
 */
export async function verificarLimitesSOS(
  tx: Prisma.TransactionClient,
  m: { id: string; frequencia: string; intervaloMinimoH: number | null; maxDosesDia: number | null },
  momento: Date,
  minutosProxima: number | null,
  justificacao?: string,
): Promise<{ justificacaoSOS?: string }> {
  if (!eSOS(m.frequencia)) return {};
  const intervaloMin = m.intervaloMinimoH ?? 1;
  const problemas: string[] = [];
  if (minutosProxima !== null && minutosProxima < intervaloMin * 60) {
    problemas.push(`última toma há ${Math.round(minutosProxima)} min (intervalo mínimo ${intervaloMin} h)`);
  }
  if (m.maxDosesDia) {
    const em24h = await tx.registoMedicacao.count({
      where: { medicacaoId: m.id, naoAdministrada: false, administradoEm: { gte: new Date(momento.getTime() - 86_400_000), lte: momento } },
    });
    if (em24h >= m.maxDosesDia) problemas.push(`${em24h} tomas nas últimas 24 h (máximo ${m.maxDosesDia})`);
  }
  const texto = (justificacao ?? '').trim();
  if (problemas.length && texto.length < 10) {
    throw new ConflictException(`SOS: ${problemas.join('; ')}. Para administrar mesmo assim, indique justificacaoSOS (mínimo 10 caracteres).`);
  }
  return problemas.length ? { justificacaoSOS: texto.slice(0, 500) } : {};
}
