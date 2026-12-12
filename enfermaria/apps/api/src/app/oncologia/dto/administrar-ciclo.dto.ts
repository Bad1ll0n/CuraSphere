import { IsInt, IsISO8601, IsOptional, IsString, Max, Min } from 'class-validator';

export class AdministrarCicloDto {
  @IsOptional() @IsInt() @Min(0) @Max(4) toxicidadeGrau?: number; // CTCAE
  @IsOptional() @IsString() notas?: string;
  /** Hora do ato à cabeceira (registo enviado mais tarde pela fila). Ver common/clinico/hora-do-ato.ts. */
  @IsOptional() @IsISO8601() ocorridoEm?: string;
}
