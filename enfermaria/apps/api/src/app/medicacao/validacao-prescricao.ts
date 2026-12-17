import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import type { PrismaService } from '../prisma/prisma.service';
import { detetarConflitoAlergia } from './alergias.helper';

/**
 * QA-04 (revisão da equipa, 14/12) — máquina de estados da validação da prescrição.
 *
 *   proposta de enfermagem ── médico aprova ──▶ por validar (null, ativa) ── farmácia ──▶ aprovada
 *        (pendente_medico)  ── médico rejeita ─▶ rejeitada                  └─ farmácia ──▶ rejeitada
 *   prescrição do médico ─────────────────────▶ por validar (null, ativa)
 *
 * Cada transição é condicional ao estado de origem (`updateMany where`), por isso duas decisões
 * simultâneas não se sobrepõem. Antes não se lia o estado: uma rejeição passava a "aprovada", a
 * data da 1.ª validação era reescrita e a farmácia "validava" propostas ainda por aprovar pelo
 * médico (que ficavam perdidas). Uma transição que não se aplica dá 409 com o estado atual. A
 * rejeição é definitiva — só uma nova prescrição a substitui.
 */
export async function transicaoValidacao(
  prisma: PrismaService,
  id: string,
  de: { estadoValidacao: string | null; ativo: boolean },
  data: Prisma.MedicacaoUncheckedUpdateManyInput,
): Promise<void> {
  const r = await prisma.medicacao.updateMany({ where: { id, deletedAt: null, ...de }, data });
  if (r.count === 1) return;
  const med = await prisma.medicacao.findUnique({ where: { id }, select: { estadoValidacao: true, ativo: true } });
  if (!med) throw new NotFoundException(`Medicação (ID ${id}) não encontrada`);
  const atual = med.estadoValidacao ?? (med.ativo ? 'por validar na farmácia' : 'inativa');
  throw new ConflictException(`ESTADO: a prescrição está "${atual}" — esta decisão já não se aplica.`);
}

/**
 * QA-03: a alergia registada trava a proposta de enfermagem e a aprovação médica dela — nenhuma das
 * duas tem override (o médico que quiser avançar prescreve ele, com o override justificado).
 */
export async function exigirSemConflitoAlergia(
  prisma: PrismaService,
  doenteId: string,
  nome: string,
  quem: 'proposta' | 'aprovacao',
): Promise<void> {
  const alergias = await prisma.alergia.findMany({ where: { doenteId, deletedAt: null } });
  const conflito = detetarConflitoAlergia(nome, alergias);
  if (!conflito) return;
  throw new ConflictException(
    `ALERGIA: alergia registada a "${conflito.alergia.alergenio}" (${conflito.alergia.severidade}) — ${conflito.correspondencia.motivo}. ` +
    (quem === 'proposta' ? 'A proposta não pode seguir — fale com o médico.' : 'Rejeite a proposta ou prescreva com override de alergia justificado.'),
  );
}
