import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, from, of, switchMap } from 'rxjs';
import { concatMap, tap } from 'rxjs/operators';
import { IdempotenciaStore } from './idempotencia.store';

/** Métodos que criam ou alteram estado. Um GET repetido nunca precisa disto. */
const METODOS_COM_ESTADO = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Idempotência por `Idempotency-Key` (MB-02).
 *
 * A app móvel enfileira actos clínicos feitos sem rede — administrações de medicação,
 * sinais vitais — e reenvia-os ao reconectar. O problema que isto resolve é o clássico
 * da entrega à-menos-uma-vez: se o pedido chega ao servidor mas a resposta se perde no
 * caminho de volta, o cliente não tem como distinguir isso de "não chegou", e reenvia.
 * Sem memória do lado do servidor, a administração fica registada duas vezes.
 *
 * O cliente manda a mesma chave em todas as retentativas da mesma operação. Aqui,
 * a primeira execução guarda a resposta; qualquer reenvio recebe a resposta guardada
 * sem voltar a executar nada.
 *
 * A chave é sempre qualificada pelo utilizador e pela rota: uma chave gerada no
 * dispositivo de um enfermeiro nunca pode colidir com a de outro, nem servir para
 * um endpoint diferente.
 *
 * Ponto 4: as chaves vivem na BD (IdempotenciaStore), não no Redis. Com o Redis em baixo
 * os reenvios executavam sem proteção — precisamente quando a fila está a reenviar.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(IdempotencyInterceptor.name);

  constructor(private readonly store: IdempotenciaStore) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();

    if (!METODOS_COM_ESTADO.has(req.method)) return next.handle();

    const chaveCliente: string | undefined =
      req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];

    // Sem cabeçalho, o comportamento é exactamente o de antes — isto não muda a
    // semântica de nenhum cliente que não peça idempotência.
    if (!chaveCliente || typeof chaveCliente !== 'string') return next.handle();

    const actor = req.user?.sub ?? req.user?.doenteId ?? 'anonimo';
    const chave = `idem:${actor}:${req.method}:${req.route?.path ?? req.url}:${chaveCliente}`;

    return from(this.store.reservar(chave)).pipe(
      switchMap((reserva) => {
        // 'indisponivel' → a BD não respondeu à reserva. Tratá-lo como reenvio devolvia 409, e a
        // fila descartava ou bloqueava o registo. Entre um duplicado possível (visível no registo
        // de auditoria) e uma perda, escolhe-se o duplicado: segue sem idempotência. Na prática,
        // com a BD em baixo o próprio registo também falha e volta para a fila.
        if (reserva === 'indisponivel') {
          this.logger.warn(
            `Idempotency-Key sem armazém — pedido executado SEM protecção contra ` +
              `duplicação (${req.method} ${req.route?.path ?? req.url}).`,
          );
          return next.handle();
        }

        if (reserva === 'nova') {
          // Primeira vez que esta chave aparece: executa e guarda o resultado. A resposta só
          // sai depois de guardada — senão um reenvio imediato (a fila a repetir logo a seguir)
          // ainda encontrava a chave sem resposta e recebia 409.
          return next.handle().pipe(
            concatMap(async (corpo) => {
              await this.store.guardar(chave, corpo);
              return corpo;
            }),
            tap({
              error: () => {
                // Um pedido falhado não deve ficar memorizado: o cliente tem de poder
                // tentar outra vez com a mesma chave.
                void this.store.libertar(chave);
              },
            }),
          );
        }

        return from(this.store.ler(chave)).pipe(
          switchMap((guardado) => {
            if (guardado && typeof guardado === 'object' && 'corpo' in guardado) {
              return of(guardado.corpo);
            }
            // A chave existe mas ainda não tem resposta: o pedido original está a
            // decorrer neste momento. Devolver 409 é preferível a executar em paralelo
            // — o cliente reenvia daqui a pouco e recebe a resposta guardada.
            throw new ConflictException(
              'Pedido com a mesma Idempotency-Key ainda em processamento',
            );
          }),
        );
      }),
    );
  }
}
