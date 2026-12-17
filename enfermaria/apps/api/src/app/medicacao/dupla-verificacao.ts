import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { verificarTotpAssinatura } from '../common/seguranca/totp-assinatura';
import { eAltoRisco } from './alto-risco';

export interface SegundoVerificadorEntrada { numeroFuncionario?: string; totpCode?: string }

const PAPEIS_VERIFICADOR = ['enfermeiro', 'medico', 'farmaceutico'];

/**
 * FE-03 (revisão da equipa, 14/12) — dupla verificação dos medicamentos de alto risco (ISMP;
 * Norma DGS 014/2015), exigida pelo SERVIDOR e com o segundo profissional AUTENTICADO: número de
 * funcionário + código TOTP do autenticador dele (o mesmo das assinaturas, com anti-replay).
 *
 * Antes era um nome em texto livre (3 caracteres chegavam) metido nas observações, só num dos
 * dois diálogos da web — o MAR não pedia nada, e a API aceitava a administração sem ela.
 *
 * O código serve UMA vez (anti-replay durável, como nas assinaturas). É consumido antes de gravar:
 * consumi-lo depois deixava um código repetido gravar a administração e só falhar no fim. O custo:
 * se o servidor pedir uma justificação pelo caminho (SOS, 1.ª dose por validar), o colega dá um
 * código novo.
 *
 * Nota: um código TOTP expira em segundos, por isso uma administração de alto risco não espera na
 * fila offline — se a rede falhar, repete-se com um código novo (a fila devolve o erro).
 */
export async function verificarSegundoProfissional(
  prisma: PrismaService,
  medicacao: { id: string; nome: string },
  administradoPorId: string,
  entrada?: SegundoVerificadorEntrada,
): Promise<{ id: string; nome: string; numeroFuncionario: string } | null> {
  if (!eAltoRisco(medicacao.nome)) return null;
  const numero = entrada?.numeroFuncionario?.trim();
  const codigo = entrada?.totpCode?.trim();
  if (!numero || !codigo) {
    throw new ConflictException(
      `DUPLA_VERIFICACAO: ${medicacao.nome} é de alto risco — um segundo profissional confirma com o número de funcionário e o código do autenticador.`,
    );
  }
  const segundo = await prisma.utilizador.findUnique({
    where: { numeroFuncionario: numero },
    select: { id: true, nome: true, numeroFuncionario: true, ativo: true, role: true, mfaAtivo: true },
  });
  if (!segundo || !segundo.ativo || !PAPEIS_VERIFICADOR.includes(segundo.role)) {
    throw new ForbiddenException('Segundo verificador inválido: tem de ser um enfermeiro, médico ou farmacêutico com conta ativa');
  }
  if (segundo.id === administradoPorId) {
    throw new BadRequestException('A dupla verificação é feita por OUTRO profissional');
  }
  if (!segundo.mfaAtivo) throw new ForbiddenException('O segundo verificador não tem o autenticador configurado');
  await verificarTotpAssinatura(prisma, segundo.id, codigo, 'dupla_verificacao');
  return { id: segundo.id, nome: segundo.nome, numeroFuncionario: segundo.numeroFuncionario };
}
