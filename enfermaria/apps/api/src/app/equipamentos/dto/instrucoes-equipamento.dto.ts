import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class GuardarInstrucoesDto {
  @ApiProperty({ description: 'Texto simples; vazio apaga as instruções escritas' })
  @IsString()
  @MaxLength(10_000)
  texto: string;
}

export class AdicionarVideoDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  titulo: string;
}
