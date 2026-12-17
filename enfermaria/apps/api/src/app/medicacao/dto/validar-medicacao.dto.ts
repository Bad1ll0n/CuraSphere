import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** UX-08: "Validar com nota" — a nota fica na prescrição (notaValidacao). */
export class ValidarMedicacaoDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  nota?: string;
}
