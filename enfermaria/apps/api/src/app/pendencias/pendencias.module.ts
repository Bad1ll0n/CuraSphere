import { Module } from '@nestjs/common';
import { PendenciasService } from './pendencias.service';
import { PendenciasController } from './pendencias.controller';
import { MeusPendentesController } from './meus-pendentes.controller';
import { MeusPendentesService } from './meus-pendentes.service';
import { PrismaModule } from '../prisma/prisma.module';
import { TarefasModule } from '../tarefas/tarefas.module';
import { ResumoDoenteModule } from '../resumo-doente/resumo-doente.module';
import { PassagemIsbarModule } from '../passagem-isbar/passagem-isbar.module';
import { TrocasModule } from '../trocas/trocas.module';
import { RhModule } from '../rh/rh.module';
import { AlertasModule } from '../alertas/alertas.module';
import { NotificacoesModule } from '../notificacoes/notificacoes.module';

@Module({
  imports: [PrismaModule, AlertasModule, NotificacoesModule, TarefasModule, ResumoDoenteModule, PassagemIsbarModule, TrocasModule, RhModule],
  controllers: [PendenciasController, MeusPendentesController],
  providers: [PendenciasService, MeusPendentesService],
  exports: [PendenciasService],
})
export class PendenciasModule {}
