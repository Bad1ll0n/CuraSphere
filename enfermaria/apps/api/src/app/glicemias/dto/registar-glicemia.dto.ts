import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { GLICEMIA_MAX, GLICEMIA_MIN, MOMENTOS_GLICEMIA } from '@org/shared';

export class RegistarGlicemiaDto {
  @ApiProperty()
  @IsString()
  @MaxLength(100)
  doenteId: string;

  @ApiProperty({ description: 'mg/dL ("LO"/"HI" do glicómetro registam-se no extremo)' })
  @IsInt()
  @Min(GLICEMIA_MIN)
  @Max(GLICEMIA_MAX)
  valor: number;

  @ApiProperty({ enum: MOMENTOS_GLICEMIA })
  @IsIn([...MOMENTOS_GLICEMIA])
  momento: string;

  @ApiPropertyOptional({ description: 'Cetonemia capilar (mmol/L), quando medida' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(15)
  cetonemia?: number;

  @ApiPropertyOptional({ description: 'Hora do ato (ISO 8601); por omissão, agora' })
  @IsOptional()
  @IsDateString()
  medidoEm?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacoes?: string;
}
