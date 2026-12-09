import { TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';

interface RetryConfig {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffMultiplier?: number;
}

const DEFAULT_CONFIG: RetryConfig = {
  maxRetries: 5,
  initialDelayMs: 1000,
  maxDelayMs: 30000,
  backoffMultiplier: 2,
};

/**
 * Link de retry para tRPC client
 * Implementa retry automático com backoff exponencial para melhorar resiliência
 */
export function createRetryLink(config: RetryConfig = {}): TRPCLink<any> {
  const mergedConfig = { ...DEFAULT_CONFIG, ...config };

  /**
   * Códigos tRPC **determinísticos**: a resposta não muda se tentarmos de novo (validação, registro
   * inexistente, permissão). Repetir só faz o usuário esperar o backoff inteiro para ver o mesmo erro.
   */
  const CODIGOS_SEM_RETRY = new Set([
    'FORBIDDEN',
    'UNAUTHORIZED',
    'BAD_REQUEST',
    'NOT_FOUND',
    'CONFLICT',
    'PRECONDITION_FAILED',
    'UNPROCESSABLE_CONTENT',
    'METHOD_NOT_SUPPORTED',
  ]);

  /**
   * Erros de SQL que são **de estrutura**, não de disponibilidade: schema desatualizado, chave
   * duplicada, campo obrigatório. Nenhuma nova tentativa resolve.
   *
   * Motivo de existirem aqui: sem isso, um deploy de código sem o `apply-schema` deixava o painel
   * "carregando" ~31s (5 tentativas com backoff) para no fim mostrar `Unknown column`. O erro certo
   * tem de aparecer na hora.
   */
  const SQL_DETERMINISTICO = [
    'unknown column',
    "doesn't exist",
    'duplicate entry',
    'cannot be null',
    'data too long',
    'foreign key constraint fails',
    'incorrect integer value',
    'out of range value',
  ];

  // Errors that should NOT be retried (auth errors, HTML responses, etc.)
  const isNonRetryableError = (error: any): boolean => {
    const message = error?.message || '';
    const msgLower = message.toLowerCase();
    // Don't retry auth errors
    if (message.includes('Please login') || message.includes('10001') || message.includes('10002')) return true;
    // Don't retry HTML responses (server returned HTML instead of JSON - usually a proxy/CDN issue)
    if (message.includes('<!doctype') || message.includes('is not valid JSON') || message.includes('Unexpected token')) return true;
    // Códigos determinísticos (inclui FORBIDDEN/UNAUTHORIZED, que já eram tratados).
    if (error?.data?.code && CODIGOS_SEM_RETRY.has(error.data.code)) return true;
    // Erro de schema/constraint: falha na hora em vez de gastar o backoff.
    if (SQL_DETERMINISTICO.some((t) => msgLower.includes(t))) return true;
    return false;
  };

  return () => {
    return ({ next, op }) => {
      return observable((observer) => {
        let attempts = 0;

        const executeWithRetry = () => {
          attempts++;

          return next(op).subscribe({
            next: (result) => observer.next(result),
            error: (error) => {
              // Skip retry for non-retryable errors
              if (isNonRetryableError(error)) {
                observer.error(error);
                return;
              }

              if (attempts < (mergedConfig.maxRetries || 5)) {
                const delay = Math.min(
                  (mergedConfig.initialDelayMs || 1000) * Math.pow(mergedConfig.backoffMultiplier || 2, attempts - 1),
                  mergedConfig.maxDelayMs || 30000
                );

                console.warn(
                  `[tRPC Retry] Tentativa ${attempts}/${mergedConfig.maxRetries} em ${delay}ms para ${op.path}`,
                  error.message
                );

                setTimeout(executeWithRetry, delay);
              } else {
                console.error(`[tRPC Retry] Falha após ${attempts} tentativas para ${op.path}`, error);
                observer.error(error);
              }
            },
            complete: () => observer.complete(),
          });
        };

        return executeWithRetry();
      });
    };
  };
}
