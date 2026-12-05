import { Subject, firstValueFrom, take, toArray } from 'rxjs';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TicketsController } from './tickets.controller';
import type { TicketsService } from './tickets.service';

describe('TicketsController — eventos da Recepção', () => {
  it('passa os eventos da fila com o tipo (sem tipo → "mensagem")', async () => {
    const fonte = new Subject<{ type?: string; data: unknown }>();
    const ctrl = new TicketsController({ eventStream: () => fonte.asObservable() } as unknown as TicketsService);
    const recebidos = firstValueFrom(ctrl.eventos().pipe(take(2), toArray()));
    fonte.next({ type: 'ticket_chamado', data: { ticket: 'A001' } });
    fonte.next({ data: {} });
    expect(await recebidos).toEqual([{ type: 'ticket_chamado', data: { ticket: 'A001' } }, { type: 'mensagem', data: {} }]);
  });

  it('exige sessão de profissional (não o token do quiosque)', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, TicketsController)).toContain(JwtAuthGuard);
  });
});
