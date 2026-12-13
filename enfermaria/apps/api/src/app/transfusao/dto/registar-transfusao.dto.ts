import { IsString, IsOptional, IsBoolean, IsISO8601, MaxLength } from 'class-validator';

/**
 * Administração de uma bolsa a um doente — dupla-verificação à cabeceira
 * (análoga aos "5 certos" do MAR). As três verificações têm de estar todas
 * confirmadas; a compatibilidade ABO/Rh é (re)calculada no servidor, nunca
 * confiando apenas no cliente.
 */
export class RegistarTransfusaoDto {
  @IsString()
  bolsaId: string;

  @IsBoolean()
  verificacaoABO: boolean; // doente certo + grupo ABO/Rh compatível conferido

  @IsBoolean()
  verificacaoUnidade: boolean; // nº da unidade confere com a etiqueta

  @IsBoolean()
  verificacaoValidade: boolean; // dentro da validade

  /**
   * O segundo profissional da dupla-verificação (não pode ser quem administra). Obrigatório no
   * serviço; aqui opcional para a mensagem de erro ser a do serviço e não a do ValidationPipe.
   * Antes não estava no DTO: com forbidNonWhitelisted, nenhum cliente conseguia administrar.
   */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  segundoVerificadorId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observacoes?: string;

  /** Hora do início à cabeceira (registo enviado mais tarde pela fila). Ver common/clinico/hora-do-ato.ts. */
  @IsOptional()
  @IsISO8601()
  ocorridoEm?: string;
}
