/**
 * AVISO DE RECEBIMENTO de pedidos por layout (Indicadores → Pedidos por Layout, nov/2026): cadastro
 * dos avisos e a LEITURA que o job faz a cada minuto. Regra pura em shared/avisoRecebimento.ts; ver
 * docs/indicadores-handoff.md.
 *
 * A fonte é a MESMA da tela (`carregarPedidosLayout`, cache de 30 s): o total de pedidos do dia de cada
 * layout no Unificado (SC + RS). O que subiu desde a leitura anterior entra no lote do layout; com o
 * total parado pelo silêncio do aviso, sai UMA mensagem pela fila do WhatsApp (`enfileirarWhatsApp`).
 */
import { TRPCError } from "@trpc/server";
import { and, eq, gte, inArray, isNull, ne, notInArray, or } from "drizzle-orm";

import { indicadoresPedidoAviso, indicadoresPedidoAvisoLote, indicadoresPedidoLayoutHist, indicadoresPedidoResumo } from "../drizzle/schema";
import {
  avaliarLoteRecebimento,
  baseDoLote,
  chegadasDoLayout,
  montarImagemRecebimento,
  valoresDaLinha,
  valoresDoEnvio,
  type ValoresPorEstado,
  SILENCIO_RECEBIMENTO_PADRAO_MIN,
  silencioMinimoMin,
  diaDoResumo,
  montarResumoDoDia,
  RESUMO_DIAS_PADRAO,
  RESUMO_HORA_PADRAO,
} from "@shared/avisoRecebimento";
import { avisaNoDia, diasParaGravar } from "@shared/agenda";
import { hojeSP, somarDias, type DiaIso } from "@shared/datas";
import { enfileirarWhatsApp } from "./contatosStore";
import { getDb } from "./db";
import { carregarPedidosLayout, type PedidoRedeLinha } from "./routers/indicadores";

async function banco() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
  return db;
}

/**
 * Total de pedidos do dia do layout = a coluna "Pedidos" da tela (a 1018, todos os status).
 * ⚠️ NUNCA aceitos + cortados: pedido com corte PARCIAL está nas duas listas e seria contado duas
 * vezes (medido no SESI40 em 05/11/2026: total 66 × aceitos+cortados 83).
 */
const totalDoLayout = (l: PedidoRedeLinha) => l.qtdTotal;

// ─── Cadastro ─────────────────────────────────────────────────────────────────

export interface AvisoInput {
  id?: number;
  nome: string;
  ativo: boolean;
  silencioMin: number;
  layouts: string[];
  destinoIds: number[];
  /** Dias da semana (0 = dom … 6 = sáb) em que o aviso manda mensagem. */
  dias: number[];
}

export async function listarAvisos() {
  const db = await banco();
  return db.select().from(indicadoresPedidoAviso).orderBy(indicadoresPedidoAviso.nome);
}

/**
 * Layouts que podem ser escolhidos: os de hoje, os que apareceram no histórico dos últimos 14 dias e
 * os já cadastrados em algum aviso — layout que ainda não mandou pedido hoje continua escolhível.
 */
export async function opcoesDeLayout(): Promise<string[]> {
  const db = await banco();
  const [hoje, historico, avisos] = await Promise.all([
    carregarPedidosLayout().catch(() => null),
    db
      .selectDistinct({ layout: indicadoresPedidoLayoutHist.layout })
      .from(indicadoresPedidoLayoutHist)
      .where(gte(indicadoresPedidoLayoutHist.dia, somarDias(hojeSP(), -14))),
    listarAvisos(),
  ]);
  const todos = new Set<string>([
    ...(hoje?.regioes.UNIFICADO.linhas.map((l) => l.layout) ?? []),
    ...historico.map((h) => h.layout),
    ...avisos.flatMap((a) => a.layouts ?? []),
  ]);
  return Array.from(todos)
    .filter((l) => l.trim() !== "")
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/**
 * Cria ou atualiza um aviso. Recusa layout que já está em OUTRO aviso (dizendo em qual): um layout
 * tem um lote só, e com dois avisos o silêncio que o fecha seria ambíguo. O silêncio nunca fica abaixo
 * de duas leituras do job.
 */
export async function salvarAviso(input: AvisoInput): Promise<number> {
  const db = await banco();
  const layouts = Array.from(new Set(input.layouts.map((l) => l.trim()).filter(Boolean)));
  const destinoIds = Array.from(new Set(input.destinoIds.filter((n) => Number.isInteger(n) && n > 0)));
  if (layouts.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha ao menos um layout." });
  if (destinoIds.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha ao menos um destinatário." });
  const dias = diasParaGravar(input.dias);
  if (dias && dias.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha ao menos um dia da semana." });

  const outros = (await listarAvisos()).filter((a) => a.id !== input.id);
  for (const layout of layouts) {
    const dono = outros.find((a) => (a.layouts ?? []).includes(layout));
    if (dono) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `O layout "${layout}" já está no aviso "${dono.nome}". Um layout fica em um aviso só.`,
      });
    }
  }

  const linha = {
    nome: input.nome.trim().slice(0, 120) || "Aviso de recebimento",
    ativo: input.ativo,
    silencioMin: Math.min(240, Math.max(silencioMinimoMin(), Math.trunc(input.silencioMin || SILENCIO_RECEBIMENTO_PADRAO_MIN))),
    layouts,
    destinoIds,
    dias,
  };
  if (input.id) {
    await db.update(indicadoresPedidoAviso).set(linha).where(inArray(indicadoresPedidoAviso.id, [input.id]));
    return input.id;
  }
  const [res] = await db.insert(indicadoresPedidoAviso).values(linha);
  return res.insertId;
}

export async function excluirAviso(id: number): Promise<void> {
  const db = await banco();
  await db.delete(indicadoresPedidoAviso).where(inArray(indicadoresPedidoAviso.id, [id]));
}

/**
 * ENVIO DE TESTE: a imagem do aviso, agora, com os números de HOJE do primeiro layout marcado, para os
 * destinatários marcados na tela — antes de salvar. O "envio" do topo é o total do dia (não há lote
 * para mostrar), e a legenda leva "TESTE" para ninguém tomar por um recebimento de verdade.
 */
export async function testarAviso(input: { layouts: string[]; destinoIds: number[] }): Promise<{ layout: string; destinos: number }> {
  const layout = input.layouts.map((l) => l.trim()).find(Boolean);
  if (!layout) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha ao menos um layout para o teste." });
  if (input.destinoIds.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha ao menos um destinatário para o teste." });

  const dados = await carregarPedidosLayout();
  const linha = (r: "SC" | "RS" | "UNIFICADO") => dados.regioes[r].linhas.find((l) => l.layout === layout) ?? null;
  const total = linha("UNIFICADO") ?? { qtdTotal: 0, qtdPedidos: 0, qtdCortados: 0, valorPedido: 0, valorCortados: 0 };
  const agora = new Date();
  const payload = montarImagemRecebimento({
    layout,
    fechado: { qtd: total.qtdTotal, inicioEm: agora, fimEm: agora },
    // Sem lote para mostrar, o "envio" do teste é o dia inteiro (quantidade e valores).
    estados: [
      { uf: "SC", linha: linha("SC"), envio: linha("SC")?.qtdTotal ?? 0, envioValores: valoresDaLinha(linha("SC")) },
      { uf: "RS", linha: linha("RS"), envio: linha("RS")?.qtdTotal ?? 0, envioValores: valoresDaLinha(linha("RS")) },
    ],
    total,
    geradoEm: agora,
  });
  payload.caption = `🧪 TESTE do aviso de recebimento — ${layout}: ${total.qtdTotal === 1 ? "1 pedido" : `${total.qtdTotal} pedidos`} hoje até agora. Nenhum envio real foi recebido.`;
  payload.envioRotulo = "pedidos hoje (teste)";
  const destinos = await enfileirarWhatsApp(input.destinoIds, JSON.stringify(payload), "recebimento");
  if (destinos === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nenhum dos destinatários marcados está ativo." });
  return { layout, destinos };
}

// ─── Leitura (job) ────────────────────────────────────────────────────────────

export interface ResultadoLeitura {
  layouts: number;
  enviados: string[];
}

/**
 * Uma leitura: soma as chegadas de cada layout coberto por aviso ATIVO e fecha os lotes em silêncio.
 *
 * ⚠️ O estado de layout que deixou de ser coberto (aviso desligado, excluído ou layout tirado dele) é
 * APAGADO. Senão, ao voltar a ser coberto dias depois, a base seria de um dia velho, a conta partiria
 * do zero e o primeiro aviso diria "recebemos 800 pedidos" — o dia inteiro, de uma vez. Sem linha, a
 * 1ª leitura só estabelece a base (`chegadasDoLayout`).
 */
export async function lerAvisosRecebimento(agora: Date = new Date()): Promise<ResultadoLeitura> {
  const db = await banco();
  const avisos = (await listarAvisos()).filter((a) => a.ativo);
  const avisoDoLayout = new Map<string, (typeof avisos)[number]>();
  for (const a of avisos) for (const l of a.layouts ?? []) if (!avisoDoLayout.has(l)) avisoDoLayout.set(l, a);
  const cobertos = Array.from(avisoDoLayout.keys());

  if (cobertos.length === 0) {
    await db.delete(indicadoresPedidoAvisoLote);
    return { layouts: 0, enviados: [] };
  }
  await db.delete(indicadoresPedidoAvisoLote).where(notInArray(indicadoresPedidoAvisoLote.layout, cobertos));

  const dados = await carregarPedidosLayout();
  const linhaEm = (regiao: "SC" | "RS" | "UNIFICADO") =>
    new Map(dados.regioes[regiao].linhas.map((l) => [l.layout, l]));
  const [doSC, doRS, doTotal] = [linhaEm("SC"), linhaEm("RS"), linhaEm("UNIFICADO")];
  const estados = new Map(
    (await db.select().from(indicadoresPedidoAvisoLote).where(inArray(indicadoresPedidoAvisoLote.layout, cobertos))).map((e) => [e.layout, e]),
  );
  const hoje = hojeSP();
  const enviados: string[] = [];

  for (const layout of cobertos) {
    const aviso = avisoDoLayout.get(layout)!;
    const estado = estados.get(layout);
    const vistoDia = estado?.vistoDia ?? null;
    // Chegadas por ESTADO: o lote é um só (fecha quando SC e RS param), mas a imagem mostra quanto
    // chegou em cada um.
    const qtdSC = doSC.has(layout) ? totalDoLayout(doSC.get(layout)!) : 0;
    const qtdRS = doRS.has(layout) ? totalDoLayout(doRS.get(layout)!) : 0;
    const chegouSC = chegadasDoLayout({ dia: vistoDia, qtd: estado?.vistoQtdSC ?? 0 }, { dia: hoje, qtd: qtdSC });
    const chegouRS = chegadasDoLayout({ dia: vistoDia, qtd: estado?.vistoQtdRS ?? 0 }, { dia: hoje, qtd: qtdRS });
    const { lote, fechado } = avaliarLoteRecebimento(
      { qtd: estado?.loteQtd ?? 0, inicioEm: estado?.loteInicioEm ?? null, ultimoEm: estado?.loteUltimoEm ?? null },
      { chegaram: chegouSC + chegouRS, agora, silencioMin: aviso.silencioMin },
    );
    let loteSC = (estado?.loteQtdSC ?? 0) + chegouSC;
    let loteRS = (estado?.loteQtdRS ?? 0) + chegouRS;
    // Valores do dia AGORA, por estado, e a base do lote (o valor do envio é a diferença).
    const valoresAgora: ValoresPorEstado = { SC: valoresDaLinha(doSC.get(layout)), RS: valoresDaLinha(doRS.get(layout)) };
    const loteAbertoAntes = (estado?.loteQtd ?? 0) > 0;
    const base = baseDoLote(
      {
        loteAbertoAntes,
        loteAbertoAgora: loteAbertoAntes || lote.qtd > 0 || !!fechado,
        vistoDia: (vistoDia as DiaIso | null) ?? null,
        vistoValores: estado?.vistoValores ?? null,
        loteBase: estado?.loteBase ?? null,
      },
      hoje,
    );
    // Dia desmarcado: o lote fecha normalmente (e zera), mas a mensagem não sai.
    if (fechado && avisaNoDia(aviso.dias, agora)) {
      const vazio = { qtdTotal: 0, qtdPedidos: 0, qtdCortados: 0, valorPedido: 0, valorCortados: 0 };
      const payload = montarImagemRecebimento({
        layout,
        fechado,
        estados: [
          { uf: "SC", linha: doSC.get(layout) ?? null, envio: loteSC, envioValores: base && valoresDoEnvio(base.SC, valoresAgora.SC) },
          { uf: "RS", linha: doRS.get(layout) ?? null, envio: loteRS, envioValores: base && valoresDoEnvio(base.RS, valoresAgora.RS) },
        ],
        total: doTotal.get(layout) ?? vazio,
        geradoEm: agora,
      });
      const destinos = await enfileirarWhatsApp(aviso.destinoIds ?? [], JSON.stringify(payload), "recebimento");
      if (destinos > 0) enviados.push(layout);
    }
    if (fechado) {
      loteSC = 0;
      loteRS = 0;
    }
    const linha = {
      vistoDia: hoje,
      vistoQtdSC: qtdSC,
      vistoQtdRS: qtdRS,
      loteQtd: lote.qtd,
      loteQtdSC: loteSC,
      loteQtdRS: loteRS,
      loteInicioEm: lote.inicioEm,
      loteUltimoEm: lote.ultimoEm,
      vistoValores: valoresAgora,
      // Lote ainda aberto guarda a base; fechado ou sem lote, não há base a guardar.
      loteBase: lote.qtd > 0 ? base : null,
    };
    await db
      .insert(indicadoresPedidoAvisoLote)
      .values({ layout, ...linha })
      .onDuplicateKeyUpdate({ set: linha });
  }

  return { layouts: cobertos.length, enviados };
}

// ─── Resumo do dia (do PAINEL, todos os layouts) ───────────────────────────────

/**
 * RESUMO DO DIA do painel: UMA imagem com todos os layouts que tiveram pedido no dia, na hora e nos
 * dias marcados — independente dos avisos de recebimento (decisão do negócio, nov/2026: o aviso por
 * lote é para os layouts escolhidos; o fechamento do dia é de todos). Singleton `id = 1`; sem linha =
 * desligado, 20h de segunda a sexta, sem destinatário.
 */
const RESUMO_ID = 1;
const NOME_DO_RESUMO = "Pedidos por layout";

export interface ResumoConfig {
  ativo: boolean;
  hora: number;
  dias: number[];
  destinoIds: number[];
  ultimoDia: string | null;
}

export async function lerResumoConfig(): Promise<ResumoConfig> {
  const db = await banco();
  const [linha] = await db.select().from(indicadoresPedidoResumo).where(eq(indicadoresPedidoResumo.id, RESUMO_ID)).limit(1);
  return {
    ativo: linha?.ativo ?? false,
    hora: linha?.hora ?? RESUMO_HORA_PADRAO,
    dias: linha?.dias ?? RESUMO_DIAS_PADRAO,
    destinoIds: linha?.destinoIds ?? [],
    ultimoDia: linha?.ultimoDia ?? null,
  };
}

export async function salvarResumoConfig(input: { ativo: boolean; hora: number; dias: number[]; destinoIds: number[] }): Promise<void> {
  const db = await banco();
  const linha = {
    ativo: input.ativo,
    hora: Math.min(23, Math.max(0, Math.trunc(input.hora))),
    dias: Array.from(new Set(input.dias.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b),
    destinoIds: Array.from(new Set(input.destinoIds.filter((n) => Number.isInteger(n) && n > 0))),
  };
  if (linha.ativo && linha.dias.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Marque ao menos um dia para o resumo do dia." });
  if (linha.ativo && linha.destinoIds.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha ao menos um destinatário." });
  await db.insert(indicadoresPedidoResumo).values({ id: RESUMO_ID, ...linha }).onDuplicateKeyUpdate({ set: linha });
}

/** A imagem do resumo com os números de AGORA: todos os layouts com pedido hoje (o Unificado da tela). */
async function montarResumoAgora(agora: Date) {
  const dados = await carregarPedidosLayout();
  const linhaEm = (regiao: "SC" | "RS" | "UNIFICADO") => new Map(dados.regioes[regiao].linhas.map((l) => [l.layout, l]));
  const [doSC, doRS] = [linhaEm("SC"), linhaEm("RS")];
  return montarResumoDoDia({
    nome: NOME_DO_RESUMO,
    layouts: dados.regioes.UNIFICADO.linhas
      .filter((l) => l.layout.trim() !== "")
      .map((l) => ({ layout: l.layout, sc: doSC.get(l.layout) ?? null, rs: doRS.get(l.layout) ?? null, total: l })),
    geradoEm: agora,
  });
}

/**
 * Leitura do job: manda o resumo do dia quando é a hora. O dia enviado é gravado com UPDATE
 * condicional ANTES de enfileirar — duas leituras sobrepostas não mandam o resumo duas vezes.
 */
export async function enviarResumoDoDia(agora: Date = new Date()): Promise<boolean> {
  const cfg = await lerResumoConfig();
  const dia = diaDoResumo({ ativo: cfg.ativo, hora: cfg.hora, dias: cfg.dias, ultimoDia: (cfg.ultimoDia as DiaIso | null) ?? null }, agora);
  if (!dia) return false;
  const db = await banco();
  const marcado = await db
    .update(indicadoresPedidoResumo)
    .set({ ultimoDia: dia })
    .where(and(eq(indicadoresPedidoResumo.id, RESUMO_ID), or(isNull(indicadoresPedidoResumo.ultimoDia), ne(indicadoresPedidoResumo.ultimoDia, dia))));
  if (!linhasAfetadas(marcado)) return false;
  const payload = await montarResumoAgora(agora);
  return (await enfileirarWhatsApp(cfg.destinoIds, JSON.stringify(payload), "resumo_layouts")) > 0;
}

/** Linhas afetadas de um UPDATE do mysql2 (o Drizzle devolve `[ResultSetHeader, …]`). */
function linhasAfetadas(res: unknown): number {
  const cabecalho = Array.isArray(res) ? res[0] : res;
  return Number((cabecalho as { affectedRows?: number } | undefined)?.affectedRows ?? 0);
}

/** ENVIO DE TESTE do resumo: a imagem AGORA, para os destinatários marcados na tela — antes de salvar. */
export async function testarResumo(input: { destinoIds: number[] }): Promise<{ destinos: number }> {
  if (input.destinoIds.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha ao menos um destinatário para o teste." });
  const payload = await montarResumoAgora(new Date());
  payload.caption = `🧪 TESTE do resumo do dia — ${payload.caption}`;
  const destinos = await enfileirarWhatsApp(input.destinoIds, JSON.stringify(payload), "resumo_layouts");
  if (destinos === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nenhum dos destinatários marcados está ativo." });
  return { destinos };
}
