import { IsIn, IsNotEmpty, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ALVOS_SPO2, DISPOSITIVOS_OXIGENIO, type AlvoSpO2, type DispositivoOxigenio } from '@org/shared';

/** CLI-06: oxigenoterapia prescrita com alvo de SpO₂. */
export class PrescreverOxigenioDto {
  @ApiProperty() @IsUUID()
  doenteId: string;

  @ApiProperty({ enum: DISPOSITIVOS_OXIGENIO }) @IsIn(DISPOSITIVOS_OXIGENIO)
  dispositivo: DispositivoOxigenio;

  /** Ex.: "2 L/min", "FiO₂ 28 %", "60 L/min, FiO₂ 40 %". */
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(40)
  debito: string;

  @ApiProperty({ enum: ALVOS_SPO2 }) @IsIn(ALVOS_SPO2)
  alvo: AlvoSpO2;
}

export class TerminarOxigenioDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(300)
  motivo: string;
}
