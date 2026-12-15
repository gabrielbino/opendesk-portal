import { hojeSP, somarDias, type DiaIso } from "@shared/datas";
import { detalharCortes, type CortesDetalhe, type RegiaoCortes } from "@shared/cortesPorMotivo";
import type { ItemPedido } from "@shared/pedidosCortados";
import { fetchItensCortadosPeriodo } from "./erpQueries";

/**
 * Detalhamento dos cortes por motivo (Pedidos por Layout → "Ver motivos do corte"). Uma busca no
 * ERP por PERÍODO serve todos os layouts e regiões: guarda 60s em memória e junta chamadas
 * simultâneas, para quem abre vários layouts seguidos não esperar o ERP de novo.
 */
export type PeriodoCortes = "hoje" | "7d" | "30d";

const DIAS: Record<PeriodoCortes, number> = { hoje: 0, "7d": 6, "30d": 29 };
const TTL_MS = 60_000;
const cache = new Map<string, { em: number; itens: Promise<ItemPedido[]> }>();

export function intervaloDoPeriodo(
  periodo: PeriodoCortes,
  agora = Date.now(),
): { dataIni: DiaIso; dataFim: DiaIso } {
  const dataFim = hojeSP(agora);
  return { dataIni: somarDias(dataFim, -DIAS[periodo]), dataFim };
}

function itensDoPeriodo(periodo: PeriodoCortes): Promise<ItemPedido[]> {
  const intervalo = intervaloDoPeriodo(periodo);
  const chave = `${intervalo.dataIni}|${intervalo.dataFim}`;
  const hit = cache.get(chave);
  if (hit && Date.now() - hit.em < TTL_MS) return hit.itens;
  const itens = fetchItensCortadosPeriodo(intervalo);
  cache.set(chave, { em: Date.now(), itens });
  itens.catch(() => cache.delete(chave)); // erro não fica em cache
  return itens;
}

export async function carregarCortesDoLayout(params: {
  layout: string;
  regiao: RegiaoCortes;
  periodo: PeriodoCortes;
}): Promise<CortesDetalhe & { dataIni: DiaIso; dataFim: DiaIso }> {
  const itens = await itensDoPeriodo(params.periodo);
  return {
    ...detalharCortes(itens, params.layout, params.regiao),
    ...intervaloDoPeriodo(params.periodo),
  };
}
