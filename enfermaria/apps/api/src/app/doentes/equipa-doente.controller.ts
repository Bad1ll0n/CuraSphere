import { QualquerProfissional } from '../auth/roles.decorator';
import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { EquipaDoenteService } from './equipa-doente.service';

// O `:doenteId` no caminho faz o AcessoDoenteInterceptor verificar o acesso e registar a leitura.
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('doentes/:doenteId/equipa')
export class EquipaDoenteController {
  constructor(private readonly equipa: EquipaDoenteService) {}

  @QualquerProfissional()
  @Get('historico')
  historico(@Param('doenteId') doenteId: string, @Query('pagina') pagina?: string) {
    return this.equipa.historico(doenteId, Number(pagina) || 1);
  }
}
