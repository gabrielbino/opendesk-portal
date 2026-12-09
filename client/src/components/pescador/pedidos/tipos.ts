import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import type { FiltrosPedidos } from "@shared/pescadorPedidos";

type Saidas = inferRouterOutputs<AppRouter>["pescador"];

/** Uma linha (pedido × item) como o servidor entrega — inferida, nunca copiada à mão. */
export type LinhaPedidos = Saidas["getPedidosLinhas"]["linhas"][number];

/** Um grupo da visão por item (SKU × status × motivo) e um da visão por pedido. */
export type GrupoItem = NonNullable<Saidas["getPedidos"]["porItem"]>[number];
export type GrupoPedido = NonNullable<Saidas["getPedidos"]["porPedido"]>[number];

/** Abre a modal do produto já com um pedido aberto (o drill-down da aba Pedidos). */
export type AbrirPedido = (linha: LinhaPedidos) => void;

/** Os filtros como a API recebe (listas mutáveis — o tipo do recorte as declara somente leitura). */
export const filtrosParaApi = (f: FiltrosPedidos) => ({
  ...f,
  status: [...f.status],
  motivos: [...f.motivos],
  lojas: [...f.lojas],
});
