import { IsBoolean, IsIn, IsInt, IsISO8601, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ACESSOS_PERFUSAO, SOLUCOES_PERFUSAO, TIPOS_PERFUSAO, UNIDADES_FARMACO_PERFUSAO, UNIDADES_RITMO_PERFUSAO,
  type AcessoPerfusao, type TipoPerfusao, type UnidadeFarmacoPerfusao, type UnidadeRitmoPerfusao,
} from '@org/shared';
import { AdministrarMedicacaoDto } from '../../medicacao/dto/administrar-medicacao.dto';

/** CLI-06: prescrição de perfusão. Os campos `forcar*`/`justificativa*` são os de qualquer prescrição. */
export class PrescreverPerfusaoDto {
  @ApiProperty() @IsUUID()
  doenteId: string;

  @ApiProperty({ enum: TIPOS_PERFUSAO }) @IsIn(TIPOS_PERFUSAO)
  tipo: TipoPerfusao;

  @ApiPropertyOptional({ description: 'Fármaco (na fluidoterapia o nome é o da solução)' })
  @ValidateIf((o) => o.tipo === 'medicamento') @IsString() @IsNotEmpty() @MaxLength(200)
  nome?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  catalogoId?: string;

  @ApiProperty({ enum: SOLUCOES_PERFUSAO }) @IsIn(SOLUCOES_PERFUSAO as unknown as string[])
  solucao: string;

  @ApiProperty({ minimum: 10, maximum: 5000 }) @IsInt() @Min(10) @Max(5000)
  volumeMl: number;

  @ApiPropertyOptional() @ValidateIf((o) => o.tipo === 'medicamento') @IsNumber({ maxDecimalPlaces: 3 }) @IsPositive() @Max(1_000_000)
  farmacoQuantidade?: number;

  @ApiPropertyOptional({ enum: UNIDADES_FARMACO_PERFUSAO }) @ValidateIf((o) => o.tipo === 'medicamento') @IsIn(UNIDADES_FARMACO_PERFUSAO)
  farmacoUnidade?: UnidadeFarmacoPerfusao;

  @ApiPropertyOptional({ description: 'Fluidoterapia: cloreto de potássio por saco, em mmol' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @IsPositive() @Max(400)
  potassioMmol?: number;

  @ApiProperty({ enum: ACESSOS_PERFUSAO }) @IsIn(ACESSOS_PERFUSAO)
  acesso: AcessoPerfusao;

  @ApiPropertyOptional({ description: 'Peso usado no cálculo (omissão: o peso de referência do doente)' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.3) @Max(400)
  pesoKg?: number;

  @ApiProperty({ description: 'Ritmo, na unidade indicada' }) @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive()
  ritmo: number;

  @ApiProperty({ enum: UNIDADES_RITMO_PERFUSAO }) @IsIn(UNIDADES_RITMO_PERFUSAO)
  ritmoUnidade: UnidadeRitmoPerfusao;

  @ApiPropertyOptional({ description: 'Titulável: mínimo, na mesma unidade' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive()
  ritmoMin?: number;

  @ApiPropertyOptional({ description: 'Titulável: máximo, na mesma unidade' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive()
  ritmoMax?: number;

  @ApiPropertyOptional({ description: 'Titulável: o alvo ("aPTT 60–80 s", "PAM ≥ 65")' }) @IsOptional() @IsString() @MaxLength(200)
  alvoTitulacao?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 720 }) @IsOptional() @IsInt() @Min(1) @Max(720)
  duracaoH?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300)
  indicacao?: string;

  @ApiPropertyOptional({ description: 'Acima dos limites da biblioteca ou do potássio (mínimo 20 caracteres)' }) @IsOptional() @IsString() @MaxLength(1000)
  justificacaoLimite?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) justificacaoForaCatalogo?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() forcarApesarDeAlergia?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) justificativaOverride?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() forcarDuplicacao?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) justificativaDuplicacao?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() forcarInteracao?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) justificativaInteracao?: string;
}

/** O médico muda o ritmo prescrito (na unidade original); o enfermeiro aplica-o na bomba. */
export class PrescreverRitmoDto {
  @ApiProperty() @IsNumber({ maxDecimalPlaces: 4 }) @IsPositive()
  ritmo: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  justificacaoLimite?: string;
}

/** Início e mudança de saco são administrações: os 5 certos, a leitura e a dupla verificação são os do MAR. */
export class IniciarPerfusaoDto extends AdministrarMedicacaoDto {
  @ApiPropertyOptional({ description: 'Mudança de saco: volume lido na bomba desde o último registo (mL)' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(5000)
  volumeBombaMl?: number;
}

export class AtoPerfusaoDto {
  @ApiPropertyOptional() @IsOptional() @IsISO8601()
  ocorridoEm?: string;

  @ApiPropertyOptional({ description: 'Volume lido na bomba desde o último registo (mL); sem ele, estima-se' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(5000)
  volumeBombaMl?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  observacoes?: string;
}

export class VerificarPerfusaoDto extends AtoPerfusaoDto {
  @ApiProperty({ description: '"Corre?" — falso regista a paragem e exige observações' }) @IsBoolean()
  corre: boolean;
}

export class AlterarRitmoDto extends AtoPerfusaoDto {
  @ApiProperty({ description: 'Ritmo na bomba (mL/h)' }) @IsNumber({ maxDecimalPlaces: 1 }) @IsPositive() @Max(999)
  ritmoMlH: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) segundoVerificadorNumero?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10) segundoVerificadorTotp?: string;
}

export class TerminarPerfusaoDto extends AtoPerfusaoDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500)
  motivo: string;
}
