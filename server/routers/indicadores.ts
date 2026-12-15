import { ACTIONS, MODULES } from "@shared/permissions";
import { z } from "zod";
import { estaAtivoAgora } from "@shared/agenda";
import { protectedProcedure, router } from "../_core/trpc";
import { requirePermission } from "../permissionMiddleware";
import { indicadoresAlertaCfvConfig } from "../../drizzle/schema";
import { enfileirarWhatsApp } from "../contatosStore";
import { getUsuariosAtivos, getDb } from "../db";
import { eq } from "drizzle-orm";
import {
  fetchPedidosPorLayout,
  fetchPedidosCortadosPorLayout,
  fetchQtdPedidoDia,
  type PedidoPorLayoutRow,
  type QtdPedidoDiaRow,
} from "../erpQueries";
import { getCurvaDoDia, getHistoricoLayout } from "../indicadoresHistorico";
import { carregarCortesDoLayout } from "../cortesLayout";
/* Namespace: os nomes `listarAvisos`/`salvarAviso`/`excluirAviso` já vêm dos Layouts Integração. */
import * as avisoRecebimento from "../avisoRecebimentoPedidos";
import { carregarLayoutsIntegracao } from "../layoutsIntegracaoFontes";
import {
  definirAtivo as definirLayoutsAvisoAtivo,
  excluirAviso,
  listarAvisos,
  salvarAviso,
  testarWhatsApp as testarWhatsAppAviso,
} from "../layoutsIntegracaoAviso";
import { NOME_AVISO_MAX, problemaNoAviso } from "@shared/layoutsIntegracaoAviso";
import { problemaNoRecebimento } from "@shared/layoutsRecebimento";
import {
  excluirRecebimento,
  listarRecebimentos,
  origensSugeridas,
  recebimentosDosLayouts,
  salvarRecebimento,
  testarAvisoRecebido,
} from "../layoutsRecebimento";

/**
 * Indicadores (renomeado de "Diretoria") — painéis informativos de leitura rápida ("bate o olho").
 *
 * Pedidos por layout (chave "qtd_pedido_layout", codigoQuery 16): foto do DIA dos pedidos
 * agregados por layout. É pass-through AO VIVO — sem tabela/sync; a API já devolve
 * o agregado pronto (volume pequeno). Um cache curto em memória evita marretar a API quando
 * várias telas (mesa + telão) abrem juntas; o front revalida sozinho a cada 60s.
 */

/** Um layout com seus totais do dia: pedidos ACEITOS + pedidos CORTADOS (rejeitados). */
export type PedidoRedeLinha = {
  layout: string;
  /** Aceitos. */
  qtdPedidos: number;
  valorPedido: number;
  /** Cortados/rejeitados. */
  qtdCortados: number;
  valorCortados: number;
  /** Total de pedidos do dia (query 1018 — todos os status). */
  qtdTotal: number;
  /** Horário do último pedido do layout (ISO). */
  dtHora: string | null;
};

/** Agregado de uma região (ou do unificado). */
export type PedidosRegiao = {
  linhas: PedidoRedeLinha[];
  /** Máx. dos horários das redes desta região (o "atualizado às"). */
  atualizadoEm: string | null;
};

export type PedidosPorLayoutResult = {
  /** Hora do PEDIDO mais recente de todas as regiões (máx. dos `dtHora`). */
  atualizadoEm: string | null;
  /** ISO do instante em que o servidor consultou a API (freshness do dado; congela com o cache de 30s). */
  buscadoEm: string;
  regioes: {
    SC: PedidosRegiao;
    RS: PedidosRegiao;
    UNIFICADO: PedidosRegiao;
  };
};

const maxData = (a: string | null, b: string | null): string | null =>
  !a ? b : !b ? a : a >= b ? a : b;

type LinhaComEstado = PedidoRedeLinha & { estado: string };

/**
 * Funde aceitos + cortados numa linha por (estado, layout). Layout pode existir só de um lado
 * (ex.: teve corte mas nenhum aceito, ou vice-versa) → o outro fica em 0.
 */
function fundir(
  aceitos: PedidoPorLayoutRow[],
  cortados: PedidoPorLayoutRow[],
  totais: QtdPedidoDiaRow[],
): LinhaComEstado[] {
  const map = new Map<string, LinhaComEstado>();
  const chave = (estado: string, layout: string) => `${estado}||${layout}`;
  const get = (estado: string, layout: string): LinhaComEstado => {
    const k = chave(estado, layout);
    let l = map.get(k);
    if (!l) {
      l = { estado, layout, qtdPedidos: 0, valorPedido: 0, qtdCortados: 0, valorCortados: 0, qtdTotal: 0, dtHora: null };
      map.set(k, l);
    }
    return l;
  };
  for (const r of aceitos) {
    const l = get(r.estado, r.layout);
    l.qtdPedidos += r.qtdPedidos;
    l.valorPedido += r.valorPedido;
    l.dtHora = maxData(l.dtHora, r.dtHora);
  }
  for (const r of cortados) {
    const l = get(r.estado, r.layout);
    l.qtdCortados += r.qtdPedidos;
    l.valorCortados += r.valorPedido;
    l.dtHora = maxData(l.dtHora, r.dtHora);
  }
  for (const r of totais) {
    get(r.estado, r.layout).qtdTotal += r.qtd;
  }
  return Array.from(map.values());
}

/** Monta o agregado de uma região a partir das linhas já filtradas (ordena por valor aceito desc). */
function montaRegiao(linhas: LinhaComEstado[]): PedidosRegiao {
  const ordenadas = linhas
    .map(({ estado: _estado, ...resto }) => resto)
    .sort((x, y) => y.valorPedido - x.valorPedido);
  const atualizadoEm = linhas.reduce<string | null>((acc, l) => maxData(acc, l.dtHora), null);
  return { linhas: ordenadas, atualizadoEm };
}

/** Soma por layout as linhas de SC + RS (unificado). */
function unifica(linhas: LinhaComEstado[]): LinhaComEstado[] {
  const porLayout = new Map<string, LinhaComEstado>();
  for (const l of linhas) {
    const atual = porLayout.get(l.layout);
    if (atual) {
      atual.qtdPedidos += l.qtdPedidos;
      atual.valorPedido += l.valorPedido;
      atual.qtdCortados += l.qtdCortados;
      atual.valorCortados += l.valorCortados;
      atual.qtdTotal += l.qtdTotal;
      atual.dtHora = maxData(atual.dtHora, l.dtHora);
    } else {
      porLayout.set(l.layout, { ...l, estado: "UNIFICADO" });
    }
  }
  return Array.from(porLayout.values());
}

function montaResultado(
  aceitos: PedidoPorLayoutRow[],
  cortados: PedidoPorLayoutRow[],
  totais: QtdPedidoDiaRow[],
  buscadoEm: string,
): PedidosPorLayoutResult {
  const merged = fundir(aceitos, cortados, totais);
  const sc = montaRegiao(merged.filter((l) => l.estado === "SC"));
  const rs = montaRegiao(merged.filter((l) => l.estado === "RS"));
  const unificado = montaRegiao(unifica(merged));
  return {
    atualizadoEm: maxData(sc.atualizadoEm, rs.atualizadoEm),
    buscadoEm,
    regioes: { SC: sc, RS: rs, UNIFICADO: unificado },
  };
}

// Cache curto em memória (o dado do dia muda de minuto em minuto; 30s é suficiente).
const CACHE_TTL_MS = 30_000;
let cache: { at: number; data: PedidosPorLayoutResult } | null = null;

/** Pedidos do dia por layout (com cache curto). Reutilizável (painel, status e disparo server-side). */
export async function carregarPedidosLayout(): Promise<PedidosPorLayoutResult> {
  const agora = Date.now();
  if (cache && agora - cache.at < CACHE_TTL_MS) return cache.data;
  // Instante da consulta REAL à API (só quando dá cache-miss). Fica no payload como `buscadoEm` e
  // "congela" no cache — então reflete a idade verdadeira do dado, igual para todos os clientes.
  const buscadoEm = new Date().toISOString();
  const [aceitos, cortados, totais] = await Promise.all([
    fetchPedidosPorLayout(),
    fetchPedidosCortadosPorLayout(),
    fetchQtdPedidoDia(),
  ]);
  const data = montaResultado(aceitos, cortados, totais, buscadoEm);
  cache = { at: agora, data };
  return data;
}

/**
 * Configuração de um aviso de Layouts Integração (com `id` ao editar). A validação de negócio é a
 * MESMA da tela (`problemaNoAviso`): uma chamada direta à API não grava o que o formulário recusaria.
 */
const avisoLayoutSchema = z
  .object({
    id: z.number().int().positive().optional(),
    nome: z.string().max(NOME_AVISO_MAX),
    layoutChaves: z.array(z.string().max(400)).max(500),
    limiteMin: z.number().int(),
    recorrente: z.boolean(),
    repetirMin: z.number().int(),
    destinoIds: z.array(z.number().int().positive()).max(200),
    dias: z.array(z.number().int().min(0).max(6)).max(7),
  })
  .superRefine((v, ctx) => {
    const problema = problemaNoAviso(v);
    if (problema) ctx.addIssue({ code: "custom", message: problema });
  });

export const indicadoresRouter = router({
  /** Pedidos do dia por layout (aceitos + cortados), agregados por SC / RS / Unificado. */
  getPedidosPorLayout: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .query((): Promise<PedidosPorLayoutResult> => carregarPedidosLayout()),

  /**
   * Camadas 2 e 3 do ranking: motivos do corte de UM layout, e os pedidos/itens por trás de cada
   * motivo. Só é chamada quando alguém clica em "Ver motivos do corte" (não pesa na tela).
   */
  getCortesDoLayout: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .input(
      z.object({
        layout: z.string().min(1).max(80),
        regiao: z.enum(["SC", "RS", "UNIFICADO"]),
        periodo: z.enum(["hoje", "7d", "30d"]).default("hoje"),
      }),
    )
    .query(({ input }) => carregarCortesDoLayout(input)),

  /**
   * Histórico (últimos 14 dias, "mesmo horário do dia") para deltas vs. período anterior + sparkline.
   * Nasce vazio e vai acumulando conforme o snapshot (30 min, janela 08:00–22:00 SP) grava. Lê do
   * banco (não da API) — barato.
   */
  getHistoricoLayout: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .query(() => getHistoricoLayout(new Date(), 14)),

  /**
   * Curva de HOJE por horário (Modo TV de Pedidos por Layout): acumulado do dia em cada foto de 30 min,
   * por estado e unificado. Lê do banco (as fotos do snapshot), não da API.
   */
  getCurvaDoDia: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .query(() => getCurvaDoDia(new Date())),

  /* ─── Alerta CFV — configuração + status ─── */

  /** Config do alerta CFV (singleton). Retorna null se não configurado. */
  getAlertaCfvConfig: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .query(async () => {
      const conn = (await getDb())!;
      const rows = await conn.select().from(indicadoresAlertaCfvConfig).limit(1);
      return rows[0] ?? null;
    }),

  /** Salva/atualiza a config do alerta CFV (somente quem tem TODAS as permissões do módulo). */
  setAlertaCfvConfig: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.CREATE))
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.UPDATE))
    .input(
      z.object({
        layouts: z.array(z.string().min(1).max(50)).min(1),
        regioes: z.array(z.enum(["SC", "RS"])).min(1),
        gapMinutos: z.number().int().min(1).max(1440),
        horaInicio: z.number().int().min(0).max(23),
        horaFim: z.number().int().min(0).max(23),
        diasSemana: z.array(z.number().int().min(0).max(6)).min(1),
        destinatarioIds: z.array(z.number().int().positive()),
        destinoIds: z.array(z.number().int().positive()).optional().default([]),
        waRealertaMin: z.number().int().min(1).max(1440).optional().default(60),
        ativo: z.boolean(),
      }),
    )
    .mutation(async ({ input }) => {
      const conn = (await getDb())!;
      const existing = await conn.select({ id: indicadoresAlertaCfvConfig.id }).from(indicadoresAlertaCfvConfig).limit(1);
      if (existing.length > 0) {
        await conn.update(indicadoresAlertaCfvConfig).set(input).where(eq(indicadoresAlertaCfvConfig.id, existing[0].id));
      } else {
        await conn.insert(indicadoresAlertaCfvConfig).values(input);
      }
      return { ok: true };
    }),

  /* ─── Avisos de RECEBIMENTO de pedidos por layout (server/avisoRecebimentoPedidos.ts) ─── */
  listAvisosRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .query(() => avisoRecebimento.listarAvisos()),

  /** Layouts escolhíveis: os de hoje + os dos últimos 14 dias do histórico + os já cadastrados. */
  opcoesLayoutAvisoRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .query(() => avisoRecebimento.opcoesDeLayout()),

  salvarAvisoRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.CREATE))
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.UPDATE))
    .input(
      z.object({
        id: z.number().int().positive().optional(),
        nome: z.string().min(1).max(120),
        ativo: z.boolean(),
        silencioMin: z.number().int().min(1).max(240),
        layouts: z.array(z.string().min(1).max(120)).min(1).max(200),
        destinoIds: z.array(z.number().int().positive()).min(1).max(50),
        dias: z.array(z.number().int().min(0).max(6)).min(1).max(7),
      }),
    )
    .mutation(async ({ input }) => ({ id: await avisoRecebimento.salvarAviso(input) })),

  excluirAvisoRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.DELETE))
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => avisoRecebimento.excluirAviso(input.id)),

  /** Manda a imagem do aviso agora, com os números de hoje, para os destinatários marcados (antes de salvar). */
  testarAvisoRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.CREATE))
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.UPDATE))
    .input(
      z.object({
        layouts: z.array(z.string().min(1).max(120)).min(1).max(200),
        destinoIds: z.array(z.number().int().positive()).min(1).max(50),
      }),
    )
    .mutation(({ input }) => avisoRecebimento.testarAviso(input)),

  /* ─── RESUMO DO DIA do painel (todos os layouts; independente dos avisos) ─── */
  getResumoRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.READ))
    .query(() => avisoRecebimento.lerResumoConfig()),

  salvarResumoRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.CREATE))
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.UPDATE))
    .input(
      z.object({
        ativo: z.boolean(),
        hora: z.number().int().min(0).max(23),
        dias: z.array(z.number().int().min(0).max(6)).max(7),
        destinoIds: z.array(z.number().int().positive()).max(50),
      }),
    )
    .mutation(({ input }) => avisoRecebimento.salvarResumoConfig(input)),

  /** Manda o RESUMO DO DIA agora (todos os layouts com pedido hoje), antes de salvar. */
  testarResumoRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.CREATE))
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.UPDATE))
    .input(z.object({ destinoIds: z.array(z.number().int().positive()).min(1).max(50) }))
    .mutation(({ input }) => avisoRecebimento.testarResumo(input)),

  /**
   * Status do alerta CFV para o usuário logado: retorna se há alerta ativo agora.
   * O frontend faz polling a cada 60s. Lógica: verifica se o layout CFV na região
   * configurada tem o último pedido há mais de gapMinutos, dentro da janela de horário.
   */
  getAlertaCfvStatus: protectedProcedure.query(async ({ ctx }) => {
    const conn = (await getDb())!;
    const rows = await conn.select().from(indicadoresAlertaCfvConfig).limit(1);
    const cfg = rows[0];
    if (!cfg || !cfg.ativo) return { alerta: false };

    // Verifica se o usuário logado é destinatário
    const userId = ctx.user.id;
    if (!cfg.destinatarioIds.includes(userId)) return { alerta: false };

    // Verifica dia da semana e horário (fuso SP) — a mesma regra da agenda do Monitor.
    const agora = new Date();
    if (!estaAtivoAgora(cfg, agora)) return { alerta: false };

    // Dados ao vivo do painel (reutiliza o cache de 30s de carregarPedidosLayout).
    const data = await carregarPedidosLayout();
    return avaliarAlertaCfv(cfg, data, agora);
  }),

  /** Lista de usuários ATIVOS (para o dropdown de destinatários na config). */
  getUsuariosPortal: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.CREATE))
    .query(async () => {
      const users = await getUsuariosAtivos();
      return users.map((u) => ({ id: u.id, name: u.name, email: u.email }));
    }),

  /**
   * Testa o alerta por WhatsApp: enfileira UMA mensagem [TESTE] AGORA para os destinos selecionados
   * (mesmo antes de salvar), pela fila/gateway do Monitor (conta 'monitor'). Serve para validar que
   * o caminho até o WhatsApp está ok. Envia mensagem REAL (com prefixo [TESTE]).
   */
  testarAlertaCfvWhatsapp: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_PEDIDOS_LAYOUT, ACTIONS.CREATE))
    .input(z.object({ destinoIds: z.array(z.number().int().positive()).min(1) }))
    .mutation(async ({ input }) => ({
      enviados: await enfileirarWhatsApp(
        input.destinoIds,
        "🔔 [TESTE] Alerta de pedidos — Pedidos por Layout. Se você recebeu, o canal está ok.",
      ),
    })),

  /**
   * Layouts de integração (consulta 1051) — pass-through ao vivo, como os Pedidos por Layout. A
   * contagem regressiva roda no navegador a cada segundo; aqui só a foto, com cache curto para várias
   * telas (mesa + telão) não marretarem a API. `forcar` é o botão Atualizar (com piso de 10s).
   */
  getLayoutsIntegracao: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.READ))
    .input(z.object({ forcar: z.boolean().optional() }).optional())
    .query(({ input }) => carregarLayoutsIntegracao(input?.forcar ?? false)),

  /* ── Avisos por WhatsApp dos Layouts Integração: configurar é de quem EDITA o painel. ── */

  layoutsAvisos: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .query(() => listarAvisos()),

  salvarLayoutsAviso: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .input(avisoLayoutSchema)
    .mutation(({ input, ctx }) => salvarAviso(input, ctx.user.id)),

  definirLayoutsAvisoAtivo: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .input(z.object({ id: z.number().int().positive(), ativo: z.boolean() }))
    .mutation(({ input }) => definirLayoutsAvisoAtivo(input.id, input.ativo)),

  excluirLayoutsAviso: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => excluirAviso(input.id)),

  /* ── Confirmação de recebimento pelo FTP: ver é de quem LÊ o painel; configurar, de quem EDITA. ── */

  getLayoutsRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.READ))
    .query(async () => recebimentosDosLayouts((await carregarLayoutsIntegracao()).layouts)),

  layoutsRecebimentoConfig: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .query(async () => ({ configs: await listarRecebimentos(), sugestoes: await origensSugeridas() })),

  salvarLayoutsRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .input(
      z
        .object({
          layoutChave: z.string().min(1).max(400),
          origens: z.array(z.object({ usuario: z.string().max(120), pasta: z.string().max(400) })).max(20),
          avisarWhatsApp: z.boolean(),
          destinoIds: z.array(z.number().int().positive()).max(200),
          dias: z.array(z.number().int().min(0).max(6)).max(7),
        })
        .superRefine((v, ctx) => {
          const problema = problemaNoRecebimento(v.origens, v);
          if (problema) ctx.addIssue({ code: "custom", message: problema });
        }),
    )
    .mutation(({ input, ctx }) => salvarRecebimento(input.layoutChave, input.origens, input, ctx.user.id)),

  testarLayoutsRecebimentoAviso: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .input(z.object({ layoutChave: z.string().min(1).max(400), destinoIds: z.array(z.number().int().positive()).min(1).max(200) }))
    .mutation(({ input }) => testarAvisoRecebido(input.layoutChave, input.destinoIds)),

  excluirLayoutsRecebimento: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .input(z.object({ layoutChave: z.string().min(1).max(400) }))
    .mutation(({ input }) => excluirRecebimento(input.layoutChave)),

  testarLayoutsAviso: protectedProcedure
    .use(requirePermission(MODULES.INDICADORES_LAYOUTS_INTEGRACAO, ACTIONS.UPDATE))
    .input(z.object({ nome: z.string().max(NOME_AVISO_MAX), destinoIds: z.array(z.number().int().positive()).min(1) }))
    .mutation(({ input }) => testarWhatsAppAviso(input.nome, input.destinoIds)),
});


/** Avalia se o alerta CFV deve disparar com base nos dados ao vivo. */
export function avaliarAlertaCfv(
  cfg: typeof indicadoresAlertaCfvConfig.$inferSelect,
  data: PedidosPorLayoutResult,
  agora: Date,
): { alerta: boolean; mensagem?: string; gapMin?: number; regiao?: string; layout?: string } {
  for (const regiao of cfg.regioes) {
    const r = data.regioes[regiao as "SC" | "RS"];
    if (!r) continue;
    for (const layoutNome of cfg.layouts) {
      const linha = r.linhas.find((l) => l.layout.toUpperCase().includes(layoutNome.toUpperCase()));
      if (!linha) {
        // Layout não apareceu hoje = sem pedidos desde o início do dia
        return {
          alerta: true,
          mensagem: `Layout ${layoutNome} (${regiao}) sem pedidos hoje`,
          gapMin: cfg.gapMinutos,
          regiao,
          layout: layoutNome,
        };
      }
      if (linha.dtHora) {
        const ultimo = new Date(linha.dtHora);
        const diffMin = (agora.getTime() - ultimo.getTime()) / 60000;
        if (diffMin >= cfg.gapMinutos) {
          return {
            alerta: true,
            mensagem: `Layout ${layoutNome} (${regiao}) sem pedidos há ${Math.round(diffMin)} min`,
            gapMin: Math.round(diffMin),
            regiao,
            layout: layoutNome,
          };
        }
      }
    }
  }
  return { alerta: false };
}
