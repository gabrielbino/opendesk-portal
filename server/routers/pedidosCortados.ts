import { z } from "zod";
import * as XLSX from "xlsx";

import { ACTIONS, MODULES } from "@shared/permissions";
import { cnpjValido, formatarCnpj, soDigitos } from "@shared/cnpj";
import { ehDiaIso, formatarDataBr, hojeSP, type DiaIso } from "@shared/datas";
import { celulaDia, larguraDasColunas } from "@shared/planilha";
import {
  ROTULO_STATUS,
  agruparPedidos,
  clienteDaBusca,
  filtrarPedidos,
  motivoDoCorte,
  itemCortado,
  problemaNoPeriodo,
  valorCortado,
  type ItemPedido,
} from "@shared/pedidosCortados";
import {
  NOME_MAX,
  POLITICAS_MAX,
  TIPOS_CORTE,
  mensagemWhatsApp,
  problemaNoMonitor,
} from "@shared/pedidosCortadosMonitor";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import { fetchPedidosCortados, fetchPoliticasComerciais, type PoliticaComercial } from "../erpQueries";
import { enfileirarWhatsApp } from "../contatosStore";
import {
  avisosParaUsuario,
  definirAtivo,
  excluirMonitor,
  listarMonitores,
  marcarVistos,
  salvarMonitor,
  verificarMonitores,
} from "../pedidosCortadosMonitor";

/**
 * Gestão de Negócios → Comercial → **Pedidos Cortados**. Pass-through AO VIVO da consulta 1043
 * (sem tabela): o operador informa o CNPJ e o período e vê os pedidos que tiveram corte. A regra
 * (agrupar, status, totais, filtros) é pura (`@shared/pedidosCortados`) — a exportação a refaz aqui
 * com os mesmos filtros da tela. Ver docs/pedidos-cortados-handoff.md.
 */
const M = MODULES.COMERCIAL_PEDIDOS_CORTADOS;

/** Cache curto: a mesma busca repetida (exportar logo depois de buscar) não volta à API. */
const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; itens: ItemPedido[] }>();

async function buscar(cnpj: string, de: DiaIso, ate: DiaIso, forcar = false): Promise<{ itens: ItemPedido[]; buscadoEm: number }> {
  const chave = `${cnpj}|${de}|${ate}`;
  const agora = Date.now();
  const atual = cache.get(chave);
  if (!forcar && atual && agora - atual.at < CACHE_TTL_MS) return { itens: atual.itens, buscadoEm: atual.at };
  const itens = await fetchPedidosCortados({ cnpj, dataIni: de, dataFim: ate });
  cache.set(chave, { at: agora, itens });
  /* Limpeza de carona: o mapa só guarda buscas do último minuto. */
  cache.forEach((v, k) => {
    if (agora - v.at > CACHE_TTL_MS) cache.delete(k);
  });
  return { itens, buscadoEm: agora };
}

const dia = z.string().refine(ehDiaIso, "Data inválida.");
const buscaSchema = z
  .object({
    cnpj: z.string().transform(soDigitos).refine(cnpjValido, "CNPJ inválido."),
    de: dia,
    ate: dia,
  })
  .superRefine((v, ctx) => {
    const problema = problemaNoPeriodo(v.de, v.ate, hojeSP());
    if (problema) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problema, path: ["ate"] });
  });

const STATUS = ["APROVADO", "PARCIAL", "REJEITADO TOTAL"] as const;
const filtrosSchema = z.object({
  status: z.array(z.enum(STATUS)).max(3).default([]),
  estados: z.array(z.enum(["SC", "RS", "OUTRO"])).max(3).default([]),
  motivos: z.array(z.string().max(255)).max(100).default([]),
  politicas: z.array(z.string().max(255)).max(200).default([]),
  busca: z.string().max(100).default(""),
});

/** A lista de políticas muda raramente; a modal de configuração abre e fecha muitas vezes. */
const POLITICAS_TTL_MS = 30 * 60_000;
let cachePoliticas: { at: number; lista: PoliticaComercial[] } | null = null;

async function politicasComerciais(): Promise<PoliticaComercial[]> {
  if (cachePoliticas && Date.now() - cachePoliticas.at < POLITICAS_TTL_MS) return cachePoliticas.lista;
  const lista = await fetchPoliticasComerciais();
  cachePoliticas = { at: Date.now(), lista };
  return lista;
}

const ids = z.array(z.number().int().positive()).max(200);
const monitorSchema = z
  .object({
    id: z.number().int().positive().optional(),
    nome: z.string().max(NOME_MAX),
    politicaIds: z.array(z.number().int().positive()).max(POLITICAS_MAX),
    tipos: z.array(z.enum(TIPOS_CORTE)).max(TIPOS_CORTE.length),
    diasSemana: z.array(z.number().int().min(0).max(6)).max(7),
    horaInicio: z.number().int().min(0).max(23),
    horaFim: z.number().int().min(1).max(24),
    destinatarioIds: ids,
    destinoIds: ids,
  })
  .superRefine((v, ctx) => {
    const problema = problemaNoMonitor(v);
    if (problema) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problema });
  });

/**
 * Linha de base na hora do Salvar, para o operador não depender do próximo ciclo do job. Se a API
 * falhar, o monitoramento fica com a linha de base pendente e o job a faz — nada é avisado antes.
 */
async function linhaDeBaseAgora(id: number): Promise<boolean> {
  try {
    await verificarMonitores(new Date(), id);
    return true;
  } catch (e) {
    console.error("[PedidosCortadosMonitor] linha de base no Salvar falhou; o job refaz:", e);
    return false;
  }
}

export const pedidosCortadosRouter = router({
  /** Os itens dos pedidos com corte do cliente no período — a tela agrupa e filtra. */
  buscar: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(buscaSchema.and(z.object({ forcar: z.boolean().optional() })))
    .query(({ input }) => buscar(input.cnpj, input.de, input.ate, input.forcar)),

  /**
   * Planilha para mandar ao solicitante: aba "Pedidos" (um por desdobramento) e aba "Itens" (cada
   * linha repete o cabeçalho do pedido, para quem recebe filtrar no Excel). Respeita os filtros da
   * tela — o que se exporta é o que se vê.
   */
  exportar: protectedProcedure
    .use(requirePermission(M, ACTIONS.READ))
    .input(buscaSchema.and(z.object({ filtros: filtrosSchema })))
    .mutation(async ({ input }) => {
      const { itens } = await buscar(input.cnpj, input.de, input.ate);
      const pedidos = filtrarPedidos(agruparPedidos(itens), input.filtros);
      const cliente = clienteDaBusca(itens);
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const wb = XLSX.utils.book_new();

      const cabPedidos = [
        "Data", "UF", "Origem", "Layout", "Pedido (cliente)", "Desdobramento", "Pedido de venda", "Status",
        "Itens", "Itens cortados", "Valor solicitado", "Valor atendido", "Valor cortado", "Motivo do pedido", "Notas fiscais",
      ];
      const linhasPedidos = pedidos.flatMap((p) =>
        p.desdobramentos.map((d) => [
          celulaDia(p.dataPedido), p.estados.join(", "), p.origem === "CFV" ? "CFV" : "Eletrônico", p.layout,
          p.codigoPedidoCliente, d.numero, d.numeroPedidoVenda === "0" ? "" : d.numeroPedidoVenda, ROTULO_STATUS[d.status],
          d.totais.itens, d.totais.itensCortados, r2(d.totais.valorSolicitado), r2(d.totais.valorAtendido),
          r2(d.totais.valorCortado), d.motivoPedido ?? "", d.notas.join(", "),
        ]),
      );

      const cabItens = [
        "Data", "UF", "Pedido (cliente)", "Desdobramento", "Pedido de venda", "Status do item", "Código", "EAN", "Produto",
        "Fabricante", "Política", "Qtd solicitada", "Qtd atendida", "Qtd cortada", "Preço unit.", "Desconto %",
        "Valor solicitado", "Valor atendido", "Valor cortado", "Motivo", "Nota fiscal",
      ];
      const linhasItens = pedidos.flatMap((p) =>
        p.desdobramentos.flatMap((d) =>
          d.itens.map((i) => [
            celulaDia(i.dataPedido), i.estado, p.codigoPedidoCliente, d.numero,
            d.numeroPedidoVenda === "0" ? "" : d.numeroPedidoVenda, ROTULO_STATUS[i.statusAtendimento],
            i.codProduto, i.ean, i.descricao, i.fabricante, i.politica || "Sem política",
            i.qtdSolicitada, i.qtdAtendida, i.qtdCortada, r2(i.precoUnitario), r2(i.descontoPerc),
            r2(i.valorSolicitado), r2(i.valorAtendido), r2(valorCortado(i)),
            itemCortado(i) ? motivoDoCorte(i) : "", i.numeroNota ?? "",
          ]),
        ),
      );

      /* Cabeçalho da planilha: quem é o cliente e de quando é o recorte — a planilha viaja sozinha. */
      const topo = [
        ["PEDIDOS COM CORTE"],
        ["Cliente", cliente ? `${cliente.razaoSocial} · ${formatarCnpj(cliente.cnpj)}` : formatarCnpj(input.cnpj)],
        ["Período", `${formatarDataBr(input.de)} a ${formatarDataBr(input.ate)}`],
        [],
      ];
      const wsPedidos = XLSX.utils.aoa_to_sheet([...topo, cabPedidos, ...linhasPedidos]);
      wsPedidos["!cols"] = larguraDasColunas(cabPedidos, linhasPedidos, { "Motivo do pedido": 36 });
      XLSX.utils.book_append_sheet(wb, wsPedidos, "Pedidos");

      const wsItens = XLSX.utils.aoa_to_sheet([cabItens, ...linhasItens]);
      wsItens["!cols"] = larguraDasColunas(cabItens, linhasItens, { Produto: 44, Motivo: 36, EAN: 16 });
      wsItens["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: linhasItens.length, c: cabItens.length - 1 } }) };
      XLSX.utils.book_append_sheet(wb, wsItens, "Itens");

      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      return {
        base64: buffer.toString("base64"),
        filename: `pedidos_cortados_${input.cnpj}_${hojeSP()}.xlsx`,
        pedidos: pedidos.length,
      };
    }),

  /* ───── Monitoramento por política (configurar = Editar no painel) ───── */

  politicas: protectedProcedure.use(requirePermission(M, ACTIONS.UPDATE)).query(() => politicasComerciais()),

  monitores: protectedProcedure.use(requirePermission(M, ACTIONS.UPDATE)).query(() => listarMonitores()),

  salvarMonitor: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(monitorSchema)
    .mutation(async ({ ctx, input }) => {
      const r = await salvarMonitor(input, ctx.user.id);
      return { id: r.id, linhaDeBaseFeita: r.basePendente ? await linhaDeBaseAgora(r.id) : true };
    }),

  definirAtivo: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(z.object({ id: z.number().int().positive(), ativo: z.boolean() }))
    .mutation(async ({ input }) => {
      const r = await definirAtivo(input.id, input.ativo);
      return { linhaDeBaseFeita: r.basePendente ? await linhaDeBaseAgora(input.id) : true };
    }),

  excluirMonitor: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => excluirMonitor(input.id)),

  /** Manda AGORA uma mensagem [TESTE] com um pedido fictício, mesmo antes de salvar. */
  testarWhatsApp: protectedProcedure
    .use(requirePermission(M, ACTIONS.UPDATE))
    .input(z.object({ nome: z.string().max(NOME_MAX), destinoIds: ids.min(1) }))
    .mutation(async ({ input }) => {
      const exemplo = mensagemWhatsApp(`[TESTE] ${input.nome.trim() || "Monitoramento"}`, [
        {
          chave: "teste", dataPedido: hojeSP(), origem: "ELETRONICO", cnpj: "00000000000000", razaoSocial: "CLIENTE DE TESTE",
          codigoPedidoCliente: "0000", estados: ["SC"], politicas: ["TESTE"], status: "PARCIAL", itensCortados: 1,
          valorCortado: 0, motivo: "Mensagem de teste — se você recebeu, o canal está ok.",
        },
      ]);
      return { enviados: await enfileirarWhatsApp(input.destinoIds, exemplo) };
    }),

  /* ───── Alerta em tela (todo usuário logado consulta; só destinatário recebe) ───── */

  alertaStatus: protectedProcedure.query(({ ctx }) => avisosParaUsuario(ctx.user.id)),

  marcarAvisosVistos: protectedProcedure
    .input(z.object({ ateId: z.number().int().positive() }))
    .mutation(({ ctx, input }) => marcarVistos(ctx.user.id, input.ateId)),
});
