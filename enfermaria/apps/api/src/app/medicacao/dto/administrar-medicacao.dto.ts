import { IsString, IsOptional, IsUUID, IsBoolean, IsInt, IsISO8601, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class AdministrarMedicacaoDto {
  @ApiPropertyOptional({ description: 'ID do doente — usado para validar "doente certo" nas 5 certas' })
  @IsUUID()
  @IsOptional()
  doenteId?: string;

  @ApiPropertyOptional({ description: 'Insulina prandial: o doente não vai comer — leva só a correção.' })
  @IsBoolean()
  @IsOptional()
  semRefeicao?: boolean;

  @ApiPropertyOptional({
    description:
      'Dose LIDA NA ETIQUETA pelo enfermeiro. Comparada com a prescrição para confirmar o ' +
      '3.º certo. Sem ela a administração é gravada como NÃO verificada — o serviço já ' +
      'avaliava este campo, mas ele nunca era declarado aqui nem reencaminhado pelo ' +
      'controlador, pelo que `verificacao5Certas` era false em 100% dos registos.',
  })
  @IsString()
  @IsOptional()
  dose?: string;

  @ApiPropertyOptional({
    description: 'Via lida na etiqueta. Confirma o 4.º certo, nas mesmas condições da dose.',
  })
  @IsString()
  @IsOptional()
  via?: string;

  @ApiPropertyOptional({
    description:
      'Etiqueta QR assinada, tal como foi lida. O servidor extrai dela a dose e a via e compara-as com a prescrição — é a ÚNICA forma de os certos 3 e 4 serem verificados de facto, porque a etiqueta é uma fonte independente e assinada. Enviar aqui a dose que o servidor mostrou seria compará-la consigo própria.',
  })
  @IsString()
  @IsOptional()
  qrPayload?: string;

  @ApiPropertyOptional({
    description:
      'O enfermeiro percorreu a lista dos 5 certos à cabeceira e confirmou-os manualmente. ' +
      'É uma ATESTAÇÃO, não uma verificação: o sistema não comparou nada. Distinguir as ' +
      'duas coisas é o ponto — devolver ao servidor a dose que ele próprio enviou seria ' +
      'compará-la consigo mesma e gravar uma verificação que nunca aconteceu.',
  })
  @IsBoolean()
  @IsOptional()
  atestadoPeloEnfermeiro?: boolean;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  observacoes?: string;

  @ApiPropertyOptional({
    description: 'QA-08: porque se administra um SOS antes do intervalo mínimo ou acima do máximo diário.',
  })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  justificacaoSOS?: string;

  @ApiPropertyOptional({ description: 'CLI-06: porque se dá uma dose condicional sem a condição cumprida ou sem medição recente.' })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  justificacaoCondicao?: string;

  @ApiPropertyOptional({ description: 'CLI-06: perfusão curta — mL que correram, se não foi o volume todo (entra no balanço hídrico).' })
  @IsInt()
  @Min(0)
  @IsOptional()
  volumeInfundidoMl?: number;

  @ApiPropertyOptional({
    description: 'QA-15: porque se administra a 1.ª dose antes da validação farmacêutica (urgente).',
  })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  justificacaoNaoValidada?: string;

  // UX-08: o que o leitor de códigos leu à cabeceira (verificado no servidor).
  @ApiPropertyOptional({ description: 'Conteúdo lido da pulseira do doente' })
  @IsString()
  @IsOptional()
  @MaxLength(200)
  leituraPulseira?: string;

  @ApiPropertyOptional({ description: 'Conteúdo lido da embalagem/unidose (GS1, CHNM ou etiqueta da farmácia)' })
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  leituraMedicamento?: string;

  @ApiPropertyOptional({ description: 'Porque não foi possível ler (pulseira danificada, embalagem sem código…)' })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  leituraExcecao?: string;

  @ApiPropertyOptional({
    description:
      'PROD-16: hora do ATO (ISO 8601), capturada à cabeceira. Num registo offline sincronizado ' +
      'depois, é esta a hora da administração — aceite até 5 min no futuro e dentro da janela de ' +
      'registo diferido (JANELA_REGISTO_DIFERIDO_H, 12 h). Um registo diferido exige os 5 certos confirmados.',
  })
  @IsISO8601()
  @IsOptional()
  ocorridoEm?: string;

  // FE-03: alto risco — o segundo profissional autentica-se (número + código do autenticador).
  @ApiPropertyOptional({ description: 'FE-03: alto risco — número de funcionário do segundo verificador' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  segundoVerificadorNumero?: string;

  @ApiPropertyOptional({ description: 'FE-03: alto risco — código TOTP do segundo verificador' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  segundoVerificadorTotp?: string;
}
