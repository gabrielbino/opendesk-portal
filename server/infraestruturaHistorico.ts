import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";

import type { SituacaoInfra } from "@shared/infraestrutura";
import type { TipoItem } from "@shared/infraestruturaAviso";
import {
  RETENCAO_DIAS,
  reconciliarIncidentes,
  type Incidente,
  type PeriodoHistorico,
} from "@shared/infraestruturaHistorico";
import { infraestruturaColeta, infraestruturaIncidente } from "../drizzle/schema";
import { getDb } from "./db";
import { itensDaFoto } from "./infraestruturaAviso";
import type { FotoInfra } from "./infraestruturaFontes";

/**
 * Administração → Monitoramento → **histórico de falhas e reativações** (90 dias).
 *
 * Gravado pelo job de 2 em 2 min (`/api/scheduled/infraestrutura-aviso`), SEMPRE — com ou sem aviso
 * configurado: o histórico não pode depender de alguém ter ligado um aviso. A regra de abrir/fechar
 * é a pura `reconciliarIncidentes`. Ver docs/infraestrutura-handoff.md.
 */

const DIA_MS = 86_400_000;

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

export async function registrarHistorico(
  foto: Pick<FotoInfra, "monitores" | "antenas">,
  agora = Date.now(),
): Promise<{ abertos: number; fechados: number }> {
  const conn = await db();
  const abertos = await conn
    .select({ id: infraestruturaIncidente.id, chave: infraestruturaIncidente.chave })
    .from(infraestruturaIncidente)
    .where(isNull(infraestruturaIncidente.fimEm));
  const r = reconciliarIncidentes(abertos, itensDaFoto(foto), agora);

  if (r.abrir.length > 0) await conn.insert(infraestruturaIncidente).values(r.abrir);
  for (const f of r.fechar) {
    await conn
      .update(infraestruturaIncidente)
      .set({ fimEm: f.fimEm })
      .where(eq(infraestruturaIncidente.id, f.id));
  }

  /* Retenção: só sai o que TERMINOU há mais de 90 dias — parada longa em aberto fica. */
  await conn
    .delete(infraestruturaIncidente)
    .where(
      and(
        isNotNull(infraestruturaIncidente.fimEm),
        lt(infraestruturaIncidente.fimEm, agora - RETENCAO_DIAS * DIA_MS),
      ),
    );

  await conn
    .insert(infraestruturaColeta)
    .values({ id: 1, inicioEm: agora, ultimaEm: agora })
    .onDuplicateKeyUpdate({ set: { ultimaEm: agora } });

  return { abertos: r.abrir.length, fechados: r.fechar.length };
}

/** Incidentes que tocam os últimos `dias` + o início do histórico (base da disponibilidade). */
export async function consultarHistorico(dias: PeriodoHistorico, agora = Date.now()) {
  const conn = await db();
  const de = agora - dias * DIA_MS;
  const linhas = await conn
    .select()
    .from(infraestruturaIncidente)
    .where(or(isNull(infraestruturaIncidente.fimEm), gte(infraestruturaIncidente.fimEm, de)))
    .orderBy(desc(infraestruturaIncidente.inicioEm))
    .limit(5000);
  const [coleta] = await conn
    .select()
    .from(infraestruturaColeta)
    .where(inArray(infraestruturaColeta.id, [1]));
  const incidentes: Incidente[] = linhas.map((l) => ({
    ...l,
    tipo: l.tipo as TipoItem,
    situacao: l.situacao as SituacaoInfra,
  }));
  return {
    de,
    ate: agora,
    incidentes,
    inicioHistorico: coleta?.inicioEm ?? null,
    ultimaColeta: coleta?.ultimaEm ?? null,
  };
}
