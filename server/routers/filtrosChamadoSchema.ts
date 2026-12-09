import { z } from "zod";

import { DIMENSOES_FILTRO } from "@shared/suporteFiltros";

/**
 * Schema Zod dos filtros de chamado, **derivado do registro** `DIMENSOES_FILTRO`.
 *
 * Dimensão nova entra no schema sozinha — ninguém precisa lembrar de editar aqui, nem no router
 * da lista nem no dos indicadores. Cada dimensão é `string[]` (id vai como string), uniforme de
 * ponta a ponta.
 */
export const filtrosChamadoSchema = z
  .object(
    Object.fromEntries(
      DIMENSOES_FILTRO.map((d) => [d.chave, z.array(z.string().max(255)).max(100).optional()]),
    ) as Record<(typeof DIMENSOES_FILTRO)[number]["chave"], z.ZodOptional<z.ZodArray<z.ZodString>>>,
  )
  .optional()
  .default({});
