import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DECISOES_MEDICACAO_HABITUAL, FONTES_MEDICACAO_HABITUAL, type DecisaoMedicacaoHabitual, type FonteMedicacaoHabitual } from '@org/shared';

/** CLI-07: um medicamento habitual colhido à admissão. */
export class RegistarMedicacaoHabitualDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200)
  nome: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100)
  dose?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40)
  via?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60)
  frequencia?: string;

  @ApiProperty({ enum: FONTES_MEDICACAO_HABITUAL }) @IsIn(FONTES_MEDICACAO_HABITUAL)
  fonte: FonteMedicacaoHabitual;
}

/** CLI-07: a decisão do médico sobre um medicamento habitual. */
export class DecidirMedicacaoHabitualDto {
  @ApiProperty({ enum: DECISOES_MEDICACAO_HABITUAL }) @IsIn(DECISOES_MEDICACAO_HABITUAL)
  decisao: DecisaoMedicacaoHabitual;

  /** Manter, alterar ou substituir: a prescrição do internamento que a continua. */
  @ApiPropertyOptional() @IsOptional() @IsUUID()
  medicacaoId?: string;

  /** Obrigatória ao suspender (o motivo). */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  nota?: string;
}
