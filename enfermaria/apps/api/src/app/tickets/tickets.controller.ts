import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { map } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { ChamarTicketDto } from './dto/chamar-ticket.dto';
import { TicketsService } from './tickets.service';

@Controller('tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('administrativo', 'enfermeiro', 'medico', 'direcao')
export class TicketsController {
  constructor(private readonly service: TicketsService) {}

  @Get('fila')
  fila() {
    return this.service.listarFila();
  }

  @Get('ultimos')
  ultimos() {
    return this.service.ultimos(20);
  }

  @Get('stats')
  stats() {
    return this.service.statsHoje();
  }

  /**
   * A Recepção ouvia `/quiosque/eventos`, que desde o SEC-02 só aceita o token do quiosque: com a
   * sessão de quem está ao balcão dava sempre 401, voltava a tentar de 3 em 3 s e a fila só mudava
   * no polling de 8 s. Os mesmos eventos, autenticados como o resto deste controlador.
   */
  @Sse('eventos')
  @SkipThrottle()
  eventos() {
    return this.service.eventStream().pipe(map((evento) => ({ type: evento.type ?? 'mensagem', data: evento.data })));
  }

  @Post('chamar')
  chamar(@Body() dto: ChamarTicketDto) {
    return this.service.chamarProximo(dto.balcao ?? '1');
  }

  @Patch(':id/rechamar')
  rechamar(@Param('id') id: string, @Body() dto: ChamarTicketDto) {
    return this.service.rechamar(id, dto.balcao ?? '1');
  }

  @Patch(':id/concluir')
  concluir(@Param('id') id: string) {
    return this.service.concluir(id);
  }

  @Patch(':id/desistiu')
  desistiu(@Param('id') id: string) {
    return this.service.marcarDesistiu(id);
  }
}
