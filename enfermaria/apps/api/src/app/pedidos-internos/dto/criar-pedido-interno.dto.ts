import { IsString, IsOptional, IsNotEmpty, IsIn } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CriarPedidoInternoDto {
  // Os tipos da base de dados (enum TipoPedidoInterno). A lista antiga (manutencao, roupa, outro)
  // recusava 'equipamento', que o ecrã oferece, e deixava passar tipos que a base de dados recusa.
  @ApiProperty({ enum: ['transporte', 'esterilizacao', 'equipamento', 'limpeza'] })
  @IsIn(['transporte', 'esterilizacao', 'equipamento', 'limpeza'])
  tipo: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  doenteId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  localOrigem?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  localDestino?: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  descricao: string;

  @ApiProperty({ enum: ['urgente', 'alta', 'media', 'baixa'] })
  @IsIn(['urgente', 'alta', 'media', 'baixa'])
  prioridade: string;

  // Por omissão, o serviço de quem pede (o controlador preenche-o do token).
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  servicoOrigem?: string;
}
