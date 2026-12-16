import { IsString, IsOptional, IsNumber, IsEnum, IsBoolean, IsInt, Min, Max, IsISO8601, IsIn } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export enum AvpuEnum {
  A = 'A',
  C = 'C', // UX-03: confusão nova (ACVPU, NEWS2 2017) — pontua 3
  V = 'V',
  P = 'P',
  U = 'U',
}

export class CriarSinalVitalDto {
  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(300)
  @Type(() => Number)
  pressaoSistolica?: number;

  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(200)
  @Type(() => Number)
  pressaoDiastolica?: number;

  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(300)
  @Type(() => Number)
  pulso?: number;

  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  @Min(30)
  @Max(45)
  @Type(() => Number)
  temperatura?: number;

  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  saturacaoO2?: number;

  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  frequenciaRespiratoria?: number;

  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(500)
  @Type(() => Number)
  peso?: number;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  notas?: string;

  @ApiPropertyOptional({ enum: AvpuEnum })
  @IsEnum(AvpuEnum)
  @IsOptional()
  avpu?: string;

  @ApiPropertyOptional()
  @IsOptional()
  o2Suplementar?: boolean;

  @ApiPropertyOptional({ description: 'Glasgow Coma Scale 3-15 (para SOFA SNC)' })
  @IsInt()
  @IsOptional()
  @Min(3)
  @Max(15)
  @Type(() => Number)
  glasgow?: number;

  @ApiPropertyOptional({ description: 'Pressão Arterial Média mmHg (para SOFA cardiovascular)' })
  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(200)
  @Type(() => Number)
  pamMedia?: number;

  @ApiPropertyOptional({ description: 'Em suporte vasopressor (para SOFA cardiovascular)' })
  @IsBoolean()
  @IsOptional()
  vasopressores?: boolean;

  @ApiPropertyOptional({
    description:
      'Instante da MEDIÇÃO, em ISO 8601. Enviado pela app móvel quando o registo é feito ' +
      'offline e só sincroniza mais tarde. Sem ele, o registo fica com a hora da ' +
      'sincronização e a tendência do NEWS2 passa a ler valores no momento errado.',
  })
  @IsISO8601()
  @IsOptional()
  medidoEm?: string;

  // PROD-09: dor como 5.º sinal vital. O limite depende da escala (CPOT vai até 8).
  @ApiPropertyOptional({ description: 'Intensidade da dor (0–10; CPOT 0–8)' })
  @IsInt()
  @Min(0)
  @Max(10)
  @IsOptional()
  @Type(() => Number)
  dor?: number;

  @ApiPropertyOptional({ enum: ['numerica', 'eva', 'faces', 'painad', 'cpot', 'flacc'] })
  @IsIn(['numerica', 'eva', 'faces', 'painad', 'cpot', 'flacc'])
  @IsOptional()
  escalaDor?: string;

  // QA-16: pulso < 20, FR < 4, PAS < 50, SpO2 < 50 ou T < 32 °C só com esta confirmação.
  @ApiPropertyOptional({ description: 'Confirma um valor crítico (incompatível com a vida ou extremo)' })
  @IsBoolean()
  @IsOptional()
  confirmarValorCritico?: boolean;
}
