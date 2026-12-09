import { aplicarUltimaVista, deveMemorizar, type LayoutIntegracao, type UltimaVista } from "@shared/layoutsIntegracao";
import { indicadoresLayoutVisto } from "../drizzle/schema";
import { getDb } from "./db";
import { fetchLayoutsIntegracao } from "./erpQueries";

/**
 * **Layouts Integração** — leitura da consulta 1051 com cache curto, compartilhada pela tela
 * (`indicadores.getLayoutsIntegracao`) e pelo job de avisos por WhatsApp: várias telas (mesa +
 * telão) e o job não marretam a API, e todos leem a mesma foto.
 *
 * A cada leitura o portal também GUARDA a última exportação de cada layout (`indicadores_layout_visto`)
 * e a usa nos layouts com a data zerada no ERP — o "reenvio solicitado" (`aplicarUltimaVista`).
 */

const TTL_MS = 30_000;
/** Piso do botão Atualizar: clique repetido não vira uma consulta por clique. */
const PISO_FORCAR_MS = 10_000;

type Foto = { layouts: LayoutIntegracao[]; buscadoEm: number };
let cache: Foto | null = null;
let emAndamento: Promise<Foto> | null = null;

/** Cópia em memória da tabela: sem banco por um instante, o card zerado não some da tela. */
const vistas = new Map<string, UltimaVista>();
let vistasCarregadas = false;

export async function carregarLayoutsIntegracao(forcar = false): Promise<Foto> {
  const idade = cache ? Date.now() - cache.buscadoEm : Infinity;
  if (cache && idade < (forcar ? PISO_FORCAR_MS : TTL_MS)) return cache;
  if (emAndamento) return emAndamento;
  emAndamento = fetchLayoutsIntegracao()
    .then(async (lidos) => {
      await lembrarUltimasExportacoes(lidos);
      return (cache = { layouts: aplicarUltimaVista(lidos, vistas, Date.now()), buscadoEm: Date.now() });
    })
    .finally(() => (emAndamento = null));
  return emAndamento;
}

/**
 * Grava a última exportação E o intervalo de cada layout VIVO (`deveMemorizar`) — só quando ela mudou, então numa leitura
 * comum (30 s) não há escrita nenhuma. Falha de banco não derruba a tela: segue com o que está em
 * memória, e a próxima leitura tenta de novo.
 */
async function lembrarUltimasExportacoes(layouts: LayoutIntegracao[]): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    if (!vistasCarregadas) {
      for (const v of await db.select().from(indicadoresLayoutVisto)) {
        vistas.set(v.chave, { ultimaEm: v.ultimaEm, intervaloMin: v.intervaloMin ?? null });
      }
      vistasCarregadas = true;
    }
    const agora = Date.now();
    for (const l of layouts) {
      if (!deveMemorizar(l, agora) || l.ultimaEm == null) continue;
      const atual = vistas.get(l.chave);
      if (atual?.ultimaEm === l.ultimaEm && atual.intervaloMin === l.intervaloMin) continue;
      const linha = { ultimaEm: l.ultimaEm, intervaloMin: l.intervaloMin };
      await db
        .insert(indicadoresLayoutVisto)
        .values({ chave: l.chave, ...linha })
        .onDuplicateKeyUpdate({ set: linha });
      vistas.set(l.chave, linha);
    }
  } catch (e) {
    console.warn("[LayoutsIntegracao] não foi possível gravar a última exportação vista:", e);
  }
}
