/**
 * Políticas que o Pescador sabe analisar — UMA por vez (decisão de out/2026).
 *
 * O painel mostra sempre uma política só: trocar de política SUBSTITUI os dados da anterior nas três
 * abas. Assim cada carga pede à consulta 15 uma política (longe do teto de 90 s da API, que duas
 * juntas já ameaçavam), e a tela nunca mistura dado novo de uma com dado velho de outra.
 *
 * Política nova = 1 linha aqui (o id é o `Id_PolCom` da POCOM, o mesmo dos Pedidos Cortados).
 * Testado em `server/pescadorPoliticas.test.ts`.
 */
import { assinaturaPoliticas, idsDePoliticas } from "./pescadorPedidosCarga";

export const POLITICAS_PESCADOR = [
  { id: 88372, nome: "KA SC ALFA MED 63D", rotulo: "MED 63D" },
  { id: 88371, nome: "KA SC ALFA PERF 35D", rotulo: "PERF 35D" },
] as const;

export type PoliticaPescador = (typeof POLITICAS_PESCADOR)[number];

export function politicaPorId(id: number): PoliticaPescador | undefined {
  return POLITICAS_PESCADOR.find((p) => p.id === id);
}

/**
 * A política em análise, a partir do parâmetro `PESCADOR_MC_ID_POLCOM`. O parâmetro pode trazer mais
 * de uma (o formato antigo, "88371, 88372"): vale a PRIMEIRA DO REGISTRO que estiver nele — nunca
 * as duas, que é justamente o que se quer evitar. Parâmetro sem nenhuma política conhecida cai na
 * primeira do registro, em vez de carregar uma política que o painel não sabe nomear.
 */
export function politicaAtiva(parametro: string): PoliticaPescador {
  const ids = new Set(idsDePoliticas(parametro));
  return POLITICAS_PESCADOR.find((p) => ids.has(p.id)) ?? POLITICAS_PESCADOR[0];
}

/**
 * De qual política são os dados de uma parte (Triagem, Pedidos ou Histórico), pelas assinaturas
 * gravadas na carga. `null` = sem carga marcada; "mista" = dias de políticas diferentes na janela
 * (uma troca que falhou no meio).
 */
export function politicaCarregada(assinaturas: readonly (string | null)[]): string | null | "mista" {
  const unicas = new Set(assinaturas.map((a) => (a == null ? null : assinaturaPoliticas(a))));
  if (unicas.size === 0) return null;
  if (unicas.size > 1) return "mista";
  return Array.from(unicas)[0] ?? null;
}
