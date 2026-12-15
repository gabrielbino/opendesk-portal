import { ACTIONS, MODULES } from "@shared/permissions";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import { getRegionDashboard as getSuperestocados } from "../db/superestocados";
import { getRupturasDashboard } from "../db/rupturas";
import { getValidadesCurtasDashboard } from "../db/validadesCurtas";
import { carregarPedidosLayout } from "./indicadores";

/**
 * Visão do Dono: soma, numa tela só, o dinheiro que os painéis já calculam — sem fórmula nova.
 * - Superestocados: valor de custo dos produtos no painel (`summary.valorTotalCusto`).
 * - Validades Curtas: `kpisGlobais.valorEmRiscoTotal` (estoque × custo dos lotes nas bandas).
 * - Pedidos cortados: `valorCortados` do dia (Pedidos por Layout, unificado).
 * - Rupturas: só contagem (o painel não tem valor em R$ — não inventamos "venda perdida").
 * Cada fonte é independente: se uma falhar (ex.: API do ERP fora), as outras ainda aparecem.
 */

export type FonteStatus = "ok" | "indisponivel";

export type AcaoDono = {
  area: "Estoque" | "Validade" | "Ruptura" | "Pedidos";
  responsavel: string | null;
  titulo: string;
  detalhe: string;
  valor: number | null;
  path: string;
};

export type VisaoDonoResult = {
  geradoEm: string;
  superestocados: { status: FonteStatus; valor: number; produtos: number; atualizadoMs: number | null };
  validades: { status: FonteStatus; valor: number; itens: number; vencidos: number; atualizadoMs: number | null };
  cortados: { status: FonteStatus; valor: number; pedidos: number; valorAceito: number };
  rupturas: { status: FonteStatus; itens: number; zerados: number; marcas: number; atualizadoMs: number | null };
  acoes: AcaoDono[];
};

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export const visaoDonoRouter = router({
  getResumo: protectedProcedure
    .use(requirePermission(MODULES.VISAO_DONO, ACTIONS.READ))
    .query(async (): Promise<VisaoDonoResult> => {
      const [sup, vc, ped, rup] = await Promise.allSettled([
        getSuperestocados("UNIFICADO"),
        getValidadesCurtasDashboard("UNIFICADO", ["todos"], [], undefined, false),
        carregarPedidosLayout(),
        getRupturasDashboard("UNIFICADO"),
      ]);
      const acoes: AcaoDono[] = [];

      let superestocados: VisaoDonoResult["superestocados"] = { status: "indisponivel", valor: 0, produtos: 0, atualizadoMs: null };
      if (sup.status === "fulfilled") {
        const d = sup.value;
        superestocados = {
          status: "ok",
          valor: d.summary.valorTotalCusto,
          produtos: d.summary.totalProdutos,
          atualizadoMs: d.summary.ultimaAtualizacaoMs,
        };
        [...d.products]
          .filter((p) => (p.valorCusto ?? 0) > 0)
          .sort((a, b) => (b.valorCusto ?? 0) - (a.valorCusto ?? 0))
          .slice(0, 3)
          .forEach((p) =>
            acoes.push({
              area: "Estoque",
              responsavel: p.comprador,
              titulo: `Girar ${p.nomeProduto}`,
              detalhe: `${p.fornecedor} · superestocado, valor a custo`,
              valor: p.valorCusto,
              path: "/superestocados",
            }),
          );
      }

      let validades: VisaoDonoResult["validades"] = { status: "indisponivel", valor: 0, itens: 0, vencidos: 0, atualizadoMs: null };
      if (vc.status === "fulfilled") {
        const k = vc.value.kpisGlobais ?? vc.value.kpis;
        validades = {
          status: "ok",
          valor: k.valorEmRiscoTotal,
          itens: k.totalItens,
          vencidos: k.totalVencidos,
          atualizadoMs: vc.value.ultimaAtualizacaoMs,
        };
        [...vc.value.itens]
          .filter((i) => i.diasAteVencer >= 0)
          .sort((a, b) => b.valorEmRisco - a.valorEmRisco)
          .slice(0, 2)
          .forEach((i) =>
            acoes.push({
              area: "Validade",
              responsavel: i.comprador,
              titulo: `Negociar ${i.nomeProduto}`,
              detalhe: `vence em ${i.diasAteVencer} dias · ${i.fornecedor}`,
              valor: i.valorEmRisco,
              path: "/validades-curtas",
            }),
          );
      }

      let cortados: VisaoDonoResult["cortados"] = { status: "indisponivel", valor: 0, pedidos: 0, valorAceito: 0 };
      if (ped.status === "fulfilled") {
        const linhas = ped.value.regioes.UNIFICADO.linhas;
        cortados = {
          status: "ok",
          valor: linhas.reduce((s, l) => s + l.valorCortados, 0),
          pedidos: linhas.reduce((s, l) => s + l.qtdCortados, 0),
          valorAceito: linhas.reduce((s, l) => s + l.valorPedido, 0),
        };
        const pior = [...linhas].sort((a, b) => b.valorCortados - a.valorCortados)[0];
        if (pior && pior.valorCortados > 0)
          acoes.push({
            area: "Pedidos",
            responsavel: null,
            titulo: `Revisar cortes da rede ${pior.layout}`,
            detalhe: `${pior.qtdCortados} pedidos cortados hoje (${brl(pior.valorCortados)})`,
            valor: pior.valorCortados,
            path: `/indicadores/pedidos-layout?layout=${encodeURIComponent(pior.layout)}&motivos=1`,
          });
      }

      let rupturas: VisaoDonoResult["rupturas"] = { status: "indisponivel", itens: 0, zerados: 0, marcas: 0, atualizadoMs: null };
      if (rup.status === "fulfilled") {
        const s = rup.value.summary;
        rupturas = { status: "ok", itens: s.totalItens, zerados: s.totalZerados, marcas: s.totalMarcas, atualizadoMs: s.ultimaAtualizacaoMs };
        [...rup.value.marcas]
          .sort((a, b) => b.qtdZerados - a.qtdZerados)
          .slice(0, 2)
          .filter((m) => m.qtdZerados > 0)
          .forEach((m) =>
            acoes.push({
              area: "Ruptura",
              responsavel: m.comprador,
              titulo: `Repor ${m.fornecedor}`,
              detalhe: `${m.qtdZerados} itens zerados · ${m.pctRuptura.toFixed(0)}% da marca em ruptura`,
              valor: null,
              path: "/rupturas",
            }),
          );
      }

      acoes.sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1));
      return { geradoEm: new Date().toISOString(), superestocados, validades, cortados, rupturas, acoes };
    }),
});
