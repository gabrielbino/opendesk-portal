/**
 * Schema Zod do **intervalo de datas** (`{de, ate}` em epoch-ms).
 *
 * Mora fora dos routers porque serve mais de um: os Indicadores e a aba **Avaliações** falam a
 * mesma língua desde set/2026 — o cliente converte o preset ("últimos 30 dias") em intervalo antes
 * de enviar, então servidor e testes nunca veem preset. Duplicar o schema significaria dois lugares
 * para ajustar quando o contrato mudar, e um deles ficaria para trás.
 *
 * Omitir o objeto inteiro = **desde sempre até agora**; é o que `janelaDoIntervalo` faz com
 * `undefined`. `de: null` é "sem limite inferior" (todo o histórico), não "zero".
 */
import { z } from "zod";

export const intervaloSchema = z
  .object({
    de: z.number().int().nullable().default(null),
    ate: z.number().int().nullable().default(null),
  })
  .optional();
