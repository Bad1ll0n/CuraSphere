import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { encerrarPerfusoes } from '../perfusoes/registo-perfusao';

/**
 * QA-14 — "Descontinuar" só fazia `ativo=false` e guardava a hora: não ficava quem decidiu nem
 * porquê, e um enfermeiro descontinuava uma prescrição médica sem rasto. Agora o motivo é
 * obrigatório, fica o autor, e se quem descontinua não é o prescritor (nem médico), o prescritor
 * recebe uma tarefa para confirmar a decisão terapêutica.
 */
export async function descontinuarMedicacao(
  prisma: PrismaService,
  id: string,
  autor: { id: string; role: string },
  motivo: string,
  /** CLI-06: `concluida` = acabou no prazo prescrito, não é uma decisão a confirmar. */
  opcoes: { concluida?: boolean; perfusao?: { ocorridoEm: Date; volumeBombaMl?: number } } = {},
) {
  const med = await prisma.medicacao.findUnique({
    where: { id },
    select: { id: true, nome: true, ativo: true, doenteId: true, prescritoPorId: true },
  });
  if (!med) throw new NotFoundException(`Medicação (ID ${id}) não encontrada`);
  if (!med.ativo) throw new ConflictException('Esta medicação já foi descontinuada');

  const texto = motivo.trim().slice(0, 500);
  return prisma.$transaction(async (tx) => {
    const atualizada = await tx.medicacao.update({
      where: { id },
      data: { ativo: false, terminadoEm: new Date(), descontinuadoPorId: autor.id, motivoDescontinuacao: texto },
      select: {
        id: true, nome: true, ativo: true, terminadoEm: true, motivoDescontinuacao: true,
        descontinuadoPor: { select: { id: true, nome: true } },
      },
    });
    // CLI-06: uma perfusão a correr fecha-se aqui, com o volume que faltava lançar no balanço.
    await encerrarPerfusoes(tx, { medicacaoId: id }, autor.id, { ocorridoEm: new Date(), ...opcoes.perfusao, observacoes: texto });
    if (!opcoes.concluida && autor.role !== 'medico' && autor.id !== med.prescritoPorId) {
      await tx.tarefa.create({
        data: {
          doenteId: med.doenteId,
          tipo: 'clinica',
          prioridade: 'alta',
          responsavelId: med.prescritoPorId,
          criadoPorId: autor.id,
          descricao: `Confirmar a descontinuação de "${med.nome}" (feita por enfermagem). Motivo: ${texto}`.slice(0, 1000),
        },
      });
    }
    return atualizada;
  });
}
