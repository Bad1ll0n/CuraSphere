import { IsIn } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/**
 * Estados a que se pode passar uma consulta por este caminho. "realizada" só pelo
 * `PATCH :id/realizar` (que exige o médico da consulta e grava notas e diagnóstico).
 */
export const ESTADOS_CONSULTA_MANUAIS = ['agendada', 'faltou', 'cancelada'] as const;

export class AtualizarEstadoConsultaDto {
  @ApiProperty({ enum: ESTADOS_CONSULTA_MANUAIS })
  @IsIn(ESTADOS_CONSULTA_MANUAIS)
  estado!: (typeof ESTADOS_CONSULTA_MANUAIS)[number];
}
