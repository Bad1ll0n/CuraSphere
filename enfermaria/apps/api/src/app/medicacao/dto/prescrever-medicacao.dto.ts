import { IsString, IsOptional, IsEnum, IsDateString, IsNotEmpty, IsBoolean, IsInt, Min, Max, MaxLength, IsUUID, IsIn, IsNumber, IsPositive, ValidateIf, IsObject, IsArray, ArrayMaxSize, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import {
  ACESSOS_PERFUSAO, MAX_CONDICOES, OPERADORES_CONDICAO, PARAMETROS_CONDICAO_IDS, REGIMES_INSULINA, SOLUCOES_PERFUSAO, TIPOS_CONDICAO, UNIDADES_DOSE,
  type AcessoPerfusao, type OperadorCondicao, type ParametroCondicao, type RegimeInsulina, type TipoCondicao,
} from '@org/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum ViaAdministracaoEnum {
  oral = 'oral',
  iv = 'iv',
  im = 'im',
  sc = 'sc',
  topica = 'topica',
  inalacao = 'inalacao',
  sublingual = 'sublingual',
  retal = 'retal',
  nasal = 'nasal',
  ocular = 'ocular',
  sng = 'sng',
  outro = 'outro',
}

/** CLI-06: "dar se temperatura ≥ 38", "não dar se FC < 50". */
export class CondicaoDoseDto {
  @IsIn(TIPOS_CONDICAO) tipo: TipoCondicao;
  @IsIn(PARAMETROS_CONDICAO_IDS) parametro: ParametroCondicao;
  @IsIn(OPERADORES_CONDICAO) operador: OperadorCondicao;
  @IsNumber({ maxDecimalPlaces: 1 }) valor: number;
}

/** CLI-06: toma diluída que corre num tempo definido. O ritmo é calculado no servidor. */
export class InfusaoIntermitenteDto {
  @IsIn(SOLUCOES_PERFUSAO) solucao: string;
  @IsInt() @Min(10) @Max(1000) volumeMl: number;
  @IsInt() @Min(5) @Max(480) duracaoMin: number;
  @IsIn(ACESSOS_PERFUSAO) acesso: AcessoPerfusao;
  @IsOptional() @IsString() @MaxLength(900) justificacaoLimite?: string;
}

export class PrescreverMedicacaoDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  doenteId: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  nome: string;

  // UX-17: a dose pode vir estruturada (doseValor + doseUnidade); então o texto é composto no
  // servidor e este campo é opcional.
  @ApiProperty()
  @ValidateIf((o) => !o.esquemaInsulina && (o.doseValor === undefined || o.doseUnidade === undefined)) // CLI-02: o esquema dá a dose
  @IsString()
  @IsNotEmpty()
  dose: string;

  @ApiPropertyOptional({ description: 'Valor da dose (com doseUnidade)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsPositive()
  doseValor?: number;

  @ApiPropertyOptional({ enum: UNIDADES_DOSE })
  @IsOptional()
  @IsIn(UNIDADES_DOSE as unknown as string[])
  doseUnidade?: string;

  @ApiPropertyOptional({ description: 'Para que é (indicação clínica)' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  indicacao?: string;

  @ApiPropertyOptional({ description: 'Duração prevista em dias (1–365); sem valor = até nova ordem' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  duracaoDias?: number;

  @ApiProperty({ enum: ViaAdministracaoEnum })
  @IsEnum(ViaAdministracaoEnum)
  via: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  frequencia: string;

  @ApiPropertyOptional()
  @IsDateString()
  @IsOptional()
  iniciadoEm?: string;

  @ApiPropertyOptional()
  @IsDateString()
  @IsOptional()
  terminadoEm?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  observacoes?: string;

  // A API recusava estes dois (whitelist): o override de alergia/interacção nunca funcionava.
  @ApiPropertyOptional({ description: 'Prescrever apesar de alergia documentada (exige justificativaOverride)' })
  @IsBoolean()
  @IsOptional()
  forcarApesarDeAlergia?: boolean;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(1000)
  justificativaOverride?: string;

  // QA-07: dose acima do máximo de adulto.
  @ApiPropertyOptional({ description: 'Prescrever acima da dose máxima (exige justificativaDose)' })
  @IsBoolean()
  @IsOptional()
  forcarDoseAcimaMaximo?: boolean;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(1000)
  justificativaDose?: string;

  // QA-08: SOS.
  @ApiPropertyOptional({ description: 'SOS: intervalo mínimo entre tomas (horas). Obrigatório em SOS.' })
  @IsInt()
  @Min(1)
  @Max(72)
  @IsOptional()
  intervaloMinimoH?: number;

  @ApiPropertyOptional({ description: 'SOS: número máximo de tomas em 24 h.' })
  @IsInt()
  @Min(1)
  @Max(24)
  @IsOptional()
  maxDosesDia?: number;

  // PROD-05: catálogo, duplicação e interacção.
  @ApiPropertyOptional({ description: 'Item do catálogo escolhido no autocomplete' })
  @IsUUID()
  @IsOptional()
  catalogoId?: string;

  @ApiPropertyOptional({ description: 'Prescrição fora do catálogo: justificação' })
  @IsString()
  @IsOptional()
  @MaxLength(1000)
  justificacaoForaCatalogo?: string;

  @ApiPropertyOptional({ description: 'Prescrever apesar de a mesma substância já estar prescrita' })
  @IsBoolean()
  @IsOptional()
  forcarDuplicacao?: boolean;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(1000)
  justificativaDuplicacao?: string;

  @ApiPropertyOptional({ description: 'Prescrever apesar de interacção grave/contraindicada' })
  @IsBoolean()
  @IsOptional()
  forcarInteracao?: boolean;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(1000)
  justificativaInteracao?: string;

  @ApiPropertyOptional({
    description: 'CLI-02: insulina por esquema de correção — { faixas: [{ min, max, unidades }] } (mg/dL → UI). ' +
      'A dose fica a dose máxima do esquema; a de cada toma calcula-se pela glicemia.',
  })
  @IsOptional()
  @IsObject()
  esquemaInsulina?: { faixas: { min: number; max: number; unidades: number }[] };

  @ApiPropertyOptional({ enum: REGIMES_INSULINA, description: 'Insulina: basal (dose fixa), prandial (por refeição, com correção opcional) ou só correção' })
  @IsOptional()
  @IsIn(REGIMES_INSULINA as unknown as string[])
  regimeInsulina?: RegimeInsulina;

  @ApiPropertyOptional({ type: [CondicaoDoseDto], description: 'CLI-06: dose condicional, comparada com a última medição no ato' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CONDICOES)
  @ValidateNested({ each: true })
  @Type(() => CondicaoDoseDto)
  condicoes?: CondicaoDoseDto[];

  @ApiPropertyOptional({ type: InfusaoIntermitenteDto, description: 'CLI-06: soro, volume e tempo de uma toma IV em perfusão curta' })
  @IsOptional()
  @ValidateNested()
  @Type(() => InfusaoIntermitenteDto)
  infusao?: InfusaoIntermitenteDto;
}
