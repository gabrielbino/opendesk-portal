/**
 * Sync da TRIAGEM do Pescador via API do ERP (consulta "pescador_triagem", codigoQuery 15), e o
 * ponto de entrada `syncPescador`, que também chama as cargas dos Pedidos (`pescadorPedidosSync.ts`)
 * e do Histórico (`pescadorHistoricoSync.ts`).
 *
 * Fluxo da Triagem:
 *   1. fetchPescadorTriagem → universo de produtos, numa chamada com todas as políticas. ⚠️ Medido
 *      em out/2026 (88371 + 88372): separar uma chamada por política, em paralelo, dá o MESMO
 *      resultado campo a campo e NÃO é mais rápido — juntas 28–30 s, em paralelo 28–41 s. O custo
 *      da consulta 15 não soma por política, então separar só dobraria a carga no ERP. Uma
 *      medição isolada chegou a sugerir 31 s × 15 s; foi variação de carga do ERP. Meça em
 *      rodadas alternadas antes de mexer nisto;
 *   2. dedupe pela chave natural (ean, política);
 *   3. numa TRANSAÇÃO: replace total de `pescador_triagem` + registro em `pescador_meta`. A API é
 *      chamada antes de qualquer escrita; falhou no meio, a Triagem anterior fica inteira.
 *
 * Duas cargas da Triagem nunca se cruzam (`emSerie("triagem")`): a versão sem fila e sem transação
 * deixou a tabela pela metade em out/2026 (2.000 de 4.048) — apagava tudo e regravava em lotes.
 */

import { desc, eq, sql } from "drizzle-orm";

import { getDb } from "./db";
import { somaSql } from "./db/sqlAgregados";
import {
  parametros,
  pescadorHistorico,
  pescadorMeta,
  pescadorPedidos,
  pescadorTriagem,
} from "../drizzle/schema";
import { erpApiConfigurada } from "./erpApi";
import { fetchPescadorTriagem, type PescadorMCParams, type PescadorTriagemRow } from "./erpQueries";
import { emSerie, mensagem } from "./cargaEmSerie";
import { syncPescadorPedidos, type RedePescador } from "./pescadorPedidosSync";
import { assinaturaPoliticas } from "@shared/pescadorPedidosCarga";
import { politicaAtiva } from "@shared/pescadorPoliticas";
import { syncPescadorHistorico } from "./pescadorHistoricoSync";

/**
 * Premissas da MC (Margem de Contribuição) — parâmetros da consulta `pescador_triagem`.
 * Config ÚNICO do módulo (defaults definidos pela área). Gravados no `pescador_meta` a cada
 * carga e expostos pelo `getMeta` (a UI usa como base do what-if). idPolCom = a política em análise.
 */
export const MC_PARAMS: PescadorMCParams = {
  empresa: "ErpSC",
  /* Uma política por vez (`politicaAtiva`); trocada pelo seletor do painel. */
  idPolCom: "88372",
  regiaoTributaria: "200",
  varFrete: "0.04",
  varPerdasVencidos: "0.01",
  varContratos: "0.005",
  varInvestEmp: "0",
  varAssociativismo: "0",
  /* Vazio de propósito: sem premissa, cada produto usa a comissão da própria tabela (ver o tipo). */
  varComissao: "",
};

const BATCH = 500;

/** Chaves em `sys_parametros` (módulo "pescador") que persistem as premissas da MC. */
export const MC_PARAM_CHAVES: Record<keyof PescadorMCParams, string> = {
  empresa: "PESCADOR_MC_EMPRESA",
  idPolCom: "PESCADOR_MC_ID_POLCOM",
  regiaoTributaria: "PESCADOR_MC_REGIAO_TRIBUTARIA",
  varFrete: "PESCADOR_MC_VAR_FRETE",
  varPerdasVencidos: "PESCADOR_MC_VAR_PERDAS_VENCIDOS",
  varContratos: "PESCADOR_MC_VAR_CONTRATOS",
  varInvestEmp: "PESCADOR_MC_VAR_INVEST_EMP",
  varAssociativismo: "PESCADOR_MC_VAR_ASSOCIATIVISMO",
  varComissao: "PESCADOR_MC_VAR_COMISSAO",
};

/**
 * Premissas da MC efetivas: lê de `sys_parametros` (módulo "pescador"); o que não estiver
 * cadastrado cai no default (`MC_PARAMS`). Editável em Admin→Parâmetros — sem redeploy.
 */
export async function loadMcParams(): Promise<PescadorMCParams> {
  const db = await getDb();
  if (!db) return { ...MC_PARAMS };
  const rows = await db.select().from(parametros).where(eq(parametros.modulo, "pescador"));
  const porChave = new Map(rows.map((r) => [r.chave, r.valor]));
  const out = { ...MC_PARAMS };
  for (const k of Object.keys(MC_PARAM_CHAVES) as Array<keyof PescadorMCParams>) {
    const v = porChave.get(MC_PARAM_CHAVES[k]);
    if (v != null && String(v).trim() !== "") out[k] = String(v).trim();
  }
  /* UMA política por vez (`politicaAtiva`): mesmo que o parâmetro traga mais de uma (o formato
     antigo), a carga pede só a ativa — Triagem, Pedidos e Histórico falam sempre da mesma. */
  out.idPolCom = String(politicaAtiva(out.idPolCom).id);
  return out;
}

/**
 * Grava a política em análise — a próxima carga troca os dados das três abas por ela. Quem chama
 * dispara a atualização logo em seguida (`iniciarAtualizacao`).
 */
export async function salvarPoliticaAtiva(id: number, quem: string) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db
    .insert(parametros)
    .values({
      chave: MC_PARAM_CHAVES.idPolCom,
      valor: String(id),
      tipo: "string",
      modulo: "pescador",
      descricao: "Política em análise no Pescador (Id_PolCom) — uma por vez; trocada pelo seletor do painel",
      updatedBy: quem,
    })
    .onDuplicateKeyUpdate({ set: { valor: String(id), updatedBy: quem } });
}

/** Achata a janela de 15 dias nos campos dataD1..D15 / vendaD1..D15 do schema. */
function janelaParaColunas(janela: PescadorTriagemRow["janela"]) {
  const cols: Record<string, string | number | null> = {};
  for (let i = 0; i < 15; i++) {
    const d = janela[i] ?? { data: null, venda: 0 };
    cols[`dataD${i + 1}`] = d.data;
    cols[`vendaD${i + 1}`] = d.venda;
  }
  return cols;
}

async function contar(db: Conexao, table: any): Promise<number> {
  const [r] = await db.select({ n: somaSql(sql`count(*)`) }).from(table);
  return r?.n ?? 0;
}

export function syncPescadorTriagem() {
  return emSerie("triagem", carregarTriagem);
}

async function carregarTriagem() {
  if (!erpApiConfigurada()) {
    throw new Error("API do ERP não configurada (defina ERP_API_URL, ERP_API_USER, ERP_API_SENHA).");
  }
  const db = await getDb();
  if (!db) {
    throw new Error("Banco de dados indisponível para sincronizar a Triagem do Pescador.");
  }

  const mcParams = await loadMcParams();
  const linhas = await fetchPescadorTriagem(mcParams);

  // Dedupe pela chave natural (ean, política) — mesma regra do seed.
  const porChave = new Map<string, PescadorTriagemRow>();
  for (const l of linhas) {
    const k = `${l.ean}::${l.politica}`;
    if (!porChave.has(k)) porChave.set(k, l);
  }
  const unicas = Array.from(porChave.values());

  const values = unicas.map((l) => ({
    estabelecimento: l.estabelecimento,
    ean: l.ean,
    codInterno: l.codInterno,
    descricao: l.descricao,
    fabricante: l.fabricante,
    fornecedor: l.fornecedor,
    politica: l.politica,
    estoqueSc: l.estoqueSc,
    curvaAbc: l.curvaAbc,
    precoUnitario: l.precoUnitario,
    precoPraticado: l.precoPraticado,
    margem: l.margem,
    markup: l.markup,
    valorUltimaCompraIpi: l.valorUltimaCompraIpi,
    mc: l.mc,
    percMc: l.percMc,
    giroEstoque: l.giroEstoque,
    vlrCustoMedio: l.vlrCustoMedio,
    percIcms: l.percIcms,
    percPis: l.percPis,
    percCofins: l.percCofins,
    percComissao: l.percComissao,
    percFrete: l.percFrete,
    percInvestEmp: l.percInvestEmp,
    percAssociativismo: l.percAssociativismo,
    percPerdasVencidos: l.percPerdasVencidos,
    percContratos: l.percContratos,
    percRepasse: l.percRepasse,
    qtdVendidaMes: l.qtdVendidaMes,
    qtdVendidaMesAnterior: l.qtdVendidaMesAnterior,
    acompanhamento: l.acompanhamento,
    codLote: l.codLote,
    loteEstoque: l.loteEstoque,
    loteVencimento: l.loteVencimento,
    statusValidadeLote: l.statusValidadeLote,
    embalagem: l.embalagem,
    ...janelaParaColunas(l.janela),
  }));

  /* Replace total + meta numa transação: quem abre o painel no meio da carga vê a Triagem anterior
     inteira, e uma falha no meio desfaz tudo em vez de deixar a tabela pela metade. */
  await db.transaction(async (tx) => {
    await tx.delete(pescadorTriagem);
    for (let i = 0; i < values.length; i += BATCH) {
      await tx.insert(pescadorTriagem).values(values.slice(i, i + BATCH) as any);
    }
    await tx.insert(pescadorMeta).values({
      geradoEm: new Date(),
      estabelecimento: "SC",
      cliente: "ALFA",
      janela: "15 dias úteis",
      totalTriagem: values.length,
      ...(await totaisPedidosHistorico(tx)),
      fonte: "api",
      /* De qual política é a Triagem gravada — a tela compara com a política ativa. */
      idPolCom: assinaturaPoliticas(mcParams.idPolCom),
      // Premissas da MC usadas nesta carga (a UI lê daqui p/ o what-if).
      mcEmpresa: mcParams.empresa,
      mcRegiaoTributaria: mcParams.regiaoTributaria,
      mcVarFrete: Number(mcParams.varFrete),
      mcVarPerdasVencidos: Number(mcParams.varPerdasVencidos),
      mcVarContratos: Number(mcParams.varContratos),
      mcVarInvestEmp: Number(mcParams.varInvestEmp),
      mcVarAssociativismo: Number(mcParams.varAssociativismo),
      /* null = comissão por produto (a tela mostra "por produto" em vez de um número). */
      mcVarComissao: mcParams.varComissao.trim() === "" ? null : Number(mcParams.varComissao),
    });
  });

  return { ok: true, triagem: { recebidas: linhas.length, gravadas: values.length } };
}

type Conexao = Pick<NonNullable<Awaited<ReturnType<typeof getDb>>>, "select">;

async function totaisPedidosHistorico(db: Conexao) {
  const [totalPedidos, totalHistorico] = await Promise.all([contar(db, pescadorPedidos), contar(db, pescadorHistorico)]);
  return { totalPedidos, totalHistorico };
}

/**
 * Os totais de Pedidos e Histórico na meta mais recente. Com as três cargas em paralelo, a Triagem
 * grava a meta antes de as outras duas terminarem — o total que ela contou seria o da carga anterior.
 */
async function atualizarTotaisDaMeta() {
  const db = await getDb();
  if (!db) return;
  const [ultima] = await db.select({ id: pescadorMeta.id }).from(pescadorMeta).orderBy(desc(pescadorMeta.geradoEm)).limit(1);
  if (ultima) await db.update(pescadorMeta).set(await totaisPedidosHistorico(db)).where(eq(pescadorMeta.id, ultima.id));
}

/**
 * Redes do Pescador e as políticas de cada uma. Hoje só a ALFA, com as MESMAS políticas da
 * Triagem (`PESCADOR_MC_ID_POLCOM`) — as duas abas têm de falar do mesmo universo.
 */
export function redesDoPescador(mc: PescadorMCParams): RedePescador[] {
  return [{ rede: "ALFA", idPolCom: mc.idPolCom }];
}

/**
 * Ponto de entrada do sync do Pescador. O botão Atualizar roda as três partes; cada agendamento roda
 * as suas (Triagem 4×/dia em `pescador-sync`; Pedidos e Histórico 07:45/15:15 em
 * `pescador-pedidos-sync` — as duas cargas seguem o mesmo plano de dias).
 *
 * As partes rodam EM PARALELO: são consultas e tabelas independentes, e em fila o botão esperava a
 * soma das três. Uma parte que falha não impede as outras: o erro volta em `erros` e `ok` fica falso.
 */
export async function syncPescador(
  partes: { triagem: boolean; pedidos: boolean; historico: boolean } = { triagem: true, pedidos: true, historico: true },
) {
  const erros: string[] = [];
  const redes = partes.pedidos || partes.historico ? redesDoPescador(await loadMcParams()) : [];

  const [pedidos, historico, triagem] = await Promise.all([
    partes.pedidos
      ? syncPescadorPedidos(redes).catch((e) => (erros.push(`Pedidos: ${mensagem(e)}`), null))
      : null,
    partes.historico
      ? syncPescadorHistorico(redes).catch((e) => (erros.push(`Histórico: ${mensagem(e)}`), null))
      : null,
    partes.triagem
      ? syncPescadorTriagem().catch((e) => {
          console.error("[PescadorTriagem]", e);
          erros.push(`Triagem: ${mensagem(e)}`);
          return null;
        })
      : null,
  ]);
  for (const r of pedidos?.resultados ?? []) if ("erro" in r) erros.push(`Pedidos (${r.rede}): ${r.erro}`);
  for (const r of historico?.resultados ?? []) if ("erro" in r) erros.push(`Histórico (${r.rede}): ${r.erro}`);
  /* Também quando só Pedidos/Histórico rodam (agendamento próprio): senão a meta fica com os
     totais da carga anterior até alguém clicar em Atualizar. */
  if (pedidos || historico) await atualizarTotaisDaMeta().catch(() => undefined);

  return { ok: erros.length === 0, triagem, pedidos, historico, erros };
}

/* ─── Atualização em segundo plano (o botão Atualizar) ─────────────────────────────────────── */

export type ResultadoSyncPescador = Awaited<ReturnType<typeof syncPescador>>;

export interface EstadoAtualizacao {
  rodando: boolean;
  iniciadaEm: Date | null;
  terminadaEm: Date | null;
  resultado: ResultadoSyncPescador | null;
  /** Erro que derrubou a atualização inteira (as falhas de uma parte vão em `resultado.erros`). */
  falha: string | null;
}

let estado: EstadoAtualizacao = { rodando: false, iniciadaEm: null, terminadaEm: null, resultado: null, falha: null };

/**
 * Dispara a atualização completa SEM esperar por ela: a carga leva dezenas de segundos, e um pedido
 * HTTP aberto esse tempo todo prende a tela e convida a clicar de novo (duas cargas cruzadas foram o
 * que deixou a Triagem pela metade em out/2026). Clique com uma atualização em andamento não dispara
 * outra — junta-se a ela. O estado vive em memória: o portal roda num processo só.
 */
export function iniciarAtualizacao(): { jaRodando: boolean } {
  if (estado.rodando) return { jaRodando: true };
  estado = { rodando: true, iniciadaEm: new Date(), terminadaEm: null, resultado: null, falha: null };
  syncPescador().then(
    (resultado) => {
      estado = { ...estado, rodando: false, terminadaEm: new Date(), resultado };
      /* No log também o SUCESSO (o agendado já registrava): sem isto, conferir na VM se o Atualizar
         rodou dava busca vazia, que não distingue "deu certo" de "nem rodou". */
      console.log(
        "[PescadorAtualizacao]",
        JSON.stringify({ ok: resultado.ok, triagem: resultado.triagem?.triagem ?? null, erros: resultado.erros }),
      );
    },
    (e) => {
      console.error("[PescadorAtualizacao]", e);
      estado = { ...estado, rodando: false, terminadaEm: new Date(), falha: mensagem(e) };
    },
  );
  return { jaRodando: false };
}

export function estadoDaAtualizacao(): EstadoAtualizacao {
  return estado;
}
