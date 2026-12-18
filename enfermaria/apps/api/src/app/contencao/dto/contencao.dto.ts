import { IsBoolean, IsIn, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TIPOS_CONTENCAO, VALIDADE_MAXIMA_CONTENCAO_H, type TipoContencao } from '@org/shared';

/** CLI-08: prescrição médica de contenção. */
export class PrescreverContencaoDto {
  @ApiProperty() @IsUUID()
  doenteId: string;

  @ApiProperty({ enum: TIPOS_CONTENCAO }) @IsIn(TIPOS_CONTENCAO)
  tipo: TipoContencao;

  /** Ex.: "punhos, bilateral", "cinto abdominal", "haloperidol 2,5 mg IM". */
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200)
  dispositivo: string;

  @ApiProperty() @IsString() @MinLength(10) @MaxLength(500)
  motivo: string;

  @ApiProperty({ minimum: 1, maximum: VALIDADE_MAXIMA_CONTENCAO_H }) @IsInt() @Min(1) @Max(VALIDADE_MAXIMA_CONTENCAO_H)
  duracaoHoras: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 4 }) @IsOptional() @IsInt() @Min(1) @Max(4)
  intervaloVigilanciaH?: number;

  @ApiProperty() @IsBoolean()
  familiaInformada: boolean;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300)
  notaFamilia?: string;
}

export class RegistarVigilanciaDto {
  @ApiProperty() @IsBoolean() circulacaoOk: boolean;
  @ApiProperty() @IsBoolean() peleOk: boolean;
  @ApiProperty() @IsBoolean() hidratacaoOk: boolean;
  @ApiProperty() @IsBoolean() eliminacaoOk: boolean;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  observacoes?: string;

  @ApiPropertyOptional({ description: 'Hora do ato (registo à cabeceira, possivelmente sem rede); omissão: agora' }) @IsOptional() @IsISO8601()
  ocorridoEm?: string;
}

/** Reavaliação médica: renova por mais N horas (máx. 24). */
export class RenovarContencaoDto {
  @ApiProperty({ minimum: 1, maximum: VALIDADE_MAXIMA_CONTENCAO_H }) @IsInt() @Min(1) @Max(VALIDADE_MAXIMA_CONTENCAO_H)
  duracaoHoras: number;

  @ApiProperty() @IsString() @MinLength(10) @MaxLength(500)
  motivo: string;
}

export class TerminarContencaoDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(300)
  motivo: string;

  @ApiPropertyOptional({ description: 'Hora a que foi retirada; omissão: agora' }) @IsOptional() @IsISO8601()
  ocorridoEm?: string;
}
