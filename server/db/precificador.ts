/**
 * Camada de dados do **Precificador** (Gestão de Negócios).
 *
 * Uma função por operação; nada de SQL espalhado pelo router. As regras (exclusividade
 * valor/percentual, etapa atual, retenção) moram em `shared/precificador.ts` — aqui só persistimos.
 *
 * ⚠️ `decimal` no MySQL volta como **string** pelo driver; toda leitura passa por `num()` para o
 * domínio receber `number | null`.
 */

import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import { somaSql } from "./sqlAgregados";
import { itemDoBanco, itemParaBanco } from "./precificadorItem";

import {
  precificadorContaCorrente,
  precificadorItem,
  precificadorParametros,
  precificadorPrecificacao,
} from "../../drizzle/schema";
import { getDb } from "../db";
import {
  RETENCAO_DIAS,
  dataLimiteRetencao,
  deColunas,
  limparParametrosNaoAplicaveis,
  paraColunas,
  proximaEtapa,
  type EtapaId,
  type ItemPrecificacao,
  type PrecificacaoResumo,
  type ParametrosValores,
  type PrecificacaoStatus,
  type ContextoEtapas,
  type TipoAplicacao,
  type Uf,
  type ValorOuPercentual,
} from "@shared/precificador";

/**
 * Conexão do drizzle (o projeto a cria sob demanda). Diferente das leituras de painel, aqui uma
 * escrita NUNCA pode virar no-op silencioso — então falta de banco é erro explícito.
 */
async function conn() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados não configurado (DATABASE_URL ausente).");
  return db;
}

/** DECIMAL/qualquer numérico do driver → number | null (sem NaN silencioso). */
function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Cabeçalho
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

export interface ContaCorrenteSalva {
  cdContaCorrente: number;
  verba: ValorOuPercentual | null;
}

/** Alias da forma compartilhada — evita a definição andar em paralelo com o formulário/API. */
export type ParametrosSalvos = ParametrosValores;

export interface PrecificacaoDetalhe extends PrecificacaoResumo {
  dtPrecificacao: string;
  idUsuario: number;
  contas: ContaCorrenteSalva[];
  parametros: ParametrosSalvos | null;
  itens: ItemPrecificacao[];
  qtdItens: number;
}

/**
 * Cria a precificação no clique em "Começar": grava usuário, data/hora e a UF (que fica travada).
 * Devolve o id gerado — daí em diante o wizard só faz updates incrementais.
 */
export async function criarPrecificacao(input: { ufOrigem: Uf; idUsuario: number }): Promise<number> {
  const db = await conn();
  const [res] = await db.insert(precificadorPrecificacao).values({
    dtPrecificacao: new Date(),
    ufOrigem: input.ufOrigem,
    idUsuario: input.idUsuario,
    status: "rascunho" satisfies PrecificacaoStatus,
    // O tipo (precificação/cotação) é a 1ª pergunta do wizard.
    etapa: "tipo" satisfies EtapaId,
  });
  return Number((res as { insertId: number }).insertId);
}

/**
 * Avança o progresso para a etapa seguinte. Chamado ao concluir OU pular uma etapa — é o que permite
 * ter etapas opcionais sem confundir "não passei ainda" com "passei e deixei vazio".
 */
export async function avancarEtapa(idPrecificacao: number, de: EtapaId): Promise<void> {
  const db = await conn();
  /* O progresso salvo tem de pular a mesma etapa que a tela pula (SC/precificação não pergunta o
     Destino), senão retomar um rascunho jogaria o operador numa etapa que não existe no fluxo. */
  const [cab] = await db
    .select({ tipo: precificadorPrecificacao.tipo, ufOrigem: precificadorPrecificacao.ufOrigem })
    .from(precificadorPrecificacao)
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao))
    .limit(1);
  const proxima = proximaEtapa(de, {
    tipo: (cab?.tipo as TipoAplicacao | null) ?? null,
    uf: (cab?.ufOrigem as Uf) ?? "SC",
  });
  if (!proxima) return;
  await db
    .update(precificadorPrecificacao)
    .set({ etapa: proxima })
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/** Volta o progresso para uma etapa anterior (botão Voltar do wizard). */
export async function definirEtapa(idPrecificacao: number, etapa: EtapaId): Promise<void> {
  const db = await conn();
  await db
    .update(precificadorPrecificacao)
    .set({ etapa })
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/** Etapa 1 — precificação ou cotação. */
export async function definirTipo(idPrecificacao: number, tipo: TipoAplicacao): Promise<void> {
  const db = await conn();
  await db
    .update(precificadorPrecificacao)
    .set({ tipo })
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/**
 * Aplicação **e região** do registro (1 linha, PK) — barato o suficiente para consultar numa
 * gravação, ao contrário do `getPrecificacao`, que monta o detalhe com as filhas.
 *
 * É o contexto que decide quais etapas, parâmetros e colunas se aplicam. Substituiu o antigo
 * `getTipo` em set/2026, quando a taxa extra sobre o ST passou a existir só no RS: até então
 * bastava a aplicação para responder "este campo vale aqui?".
 */
export async function getContexto(idPrecificacao: number): Promise<ContextoEtapas | null> {
  const db = await conn();
  const [row] = await db
    .select({ tipo: precificadorPrecificacao.tipo, uf: precificadorPrecificacao.ufOrigem })
    .from(precificadorPrecificacao)
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao))
    .limit(1);
  if (!row) return null;
  return { tipo: (row.tipo as TipoAplicacao | null) ?? null, uf: row.uf as Uf };
}

/** Cabeçalho + filhas de uma precificação (para retomar o wizard). `null` se não existir. */
export async function getPrecificacao(idPrecificacao: number): Promise<PrecificacaoDetalhe | null> {
  const db = await conn();
  const [cab] = await db
    .select()
    .from(precificadorPrecificacao)
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao))
    .limit(1);
  if (!cab) return null;

  const [contasRows, paramRows, itensRows] = await Promise.all([
    db
      .select()
      .from(precificadorContaCorrente)
      .where(eq(precificadorContaCorrente.idPrecificacao, idPrecificacao))
      .orderBy(asc(precificadorContaCorrente.cdContaCorrente)),
    db
      .select()
      .from(precificadorParametros)
      .where(eq(precificadorParametros.idPrecificacao, idPrecificacao))
      .limit(1),
    listarItens(idPrecificacao),
  ]);

  const param = paramRows[0];
  const contas: ContaCorrenteSalva[] = contasRows.map((c) => ({
    cdContaCorrente: c.cdContaCorrente,
    verba: deColunas(num(c.pcVerba), num(c.vlVerba)),
  }));

  return {
    idPrecificacao: cab.idPrecificacao,
    dtPrecificacao: (cab.dtPrecificacao instanceof Date
      ? cab.dtPrecificacao
      : new Date(cab.dtPrecificacao as unknown as string)
    ).toISOString(),
    ufOrigem: cab.ufOrigem as Uf,
    tipo: (cab.tipo as TipoAplicacao | null) ?? null,
    etapa: (cab.etapa as EtapaId | null) ?? null,
    status: cab.status as PrecificacaoStatus,
    cdSolicitante: cab.cdSolicitante ?? null,
    cdCliente: cab.cdCliente ?? null,
    rgTributaria: cab.rgTributaria ?? null,
    idUsuario: cab.idUsuario,
    contas,
    parametros: param
      ? {
          pcComissao: num(param.pcComissao),
          pcExtra: num(param.pcExtra),
          pcFrete: num(param.pcFrete),
          pcTxStExtra: num(param.pcTxStExtra),
          investimento: deColunas(num(param.pcInvestimento), num(param.vlInvestimento)),
        }
      : null,
    itens: itensRows,
    qtdItens: itensRows.length,
    temContas: contas.length > 0,
    temParametros: !!param,
  };
}

/** Etapa 1 — solicitante. */
export async function definirSolicitante(idPrecificacao: number, cdSolicitante: number): Promise<void> {
  const db = await conn();
  await db
    .update(precificadorPrecificacao)
    .set({ cdSolicitante })
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/**
 * Etapa 2 — alvo: região tributária OU cliente. Grava um e **zera o outro**, garantindo a
 * exclusividade mesmo se o operador voltar e trocar a decisão.
 */
export async function definirAlvo(
  idPrecificacao: number,
  destino: { alvo: "regra" | "cliente"; codigo: number },
): Promise<void> {
  const db = await conn();
  await db
    .update(precificadorPrecificacao)
    .set(
      destino.alvo === "regra"
        ? { rgTributaria: destino.codigo, cdCliente: null }
        : { cdCliente: destino.codigo, rgTributaria: null },
    )
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/**
 * Etapa 3 — contas correntes. Substitui o conjunto inteiro (o operador edita a lista na tela): a PK
 * composta já impede repetir a mesma conta na mesma precificação.
 */
export async function salvarContas(idPrecificacao: number, contas: ContaCorrenteSalva[]): Promise<void> {
  const db = await conn();
  await db.delete(precificadorContaCorrente).where(eq(precificadorContaCorrente.idPrecificacao, idPrecificacao));
  if (contas.length === 0) return;
  await db.insert(precificadorContaCorrente).values(
    contas.map((c) => {
      const { pc, vl } = paraColunas(c.verba);
      return {
        idPrecificacao,
        cdContaCorrente: c.cdContaCorrente,
        pcVerba: pc === null ? null : String(pc),
        vlVerba: vl === null ? null : String(vl),
      };
    }),
  );
  await tocar(idPrecificacao);
}

/**
 * Etapa 5 — parâmetros (upsert 1:1).
 *
 * Descarta o que não se aplica à **aplicação** do registro (investimento só vale em cotação, ver
 * `PARAMETROS_POR_TIPO`). A limpeza mora aqui, e não no router, para valer em qualquer chamador —
 * a UI esconder o campo é conveniência, não garantia.
 */
export async function salvarParametros(idPrecificacao: number, entrada: ParametrosSalvos): Promise<void> {
  const db = await conn();
  const p = limparParametrosNaoAplicaveis(await getContexto(idPrecificacao), entrada);
  const { pc: pcInvestimento, vl: vlInvestimento } = paraColunas(p.investimento);
  const valores = {
    pcComissao: p.pcComissao === null ? null : String(p.pcComissao),
    pcExtra: p.pcExtra === null ? null : String(p.pcExtra),
    pcFrete: p.pcFrete === null ? null : String(p.pcFrete),
    pcTxStExtra: p.pcTxStExtra === null ? null : String(p.pcTxStExtra),
    pcInvestimento: pcInvestimento === null ? null : String(pcInvestimento),
    vlInvestimento: vlInvestimento === null ? null : String(vlInvestimento),
  };
  await db
    .insert(precificadorParametros)
    .values({ idPrecificacao, ...valores })
    .onDuplicateKeyUpdate({ set: valores });
  await tocar(idPrecificacao);
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Itens
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/** Itens já salvos (para retomar a etapa de produtos). */
export async function listarItens(idPrecificacao: number): Promise<ItemPrecificacao[]> {
  const db = await conn();
  const rows = await db
    .select()
    .from(precificadorItem)
    .where(eq(precificadorItem.idPrecificacao, idPrecificacao))
    .orderBy(asc(precificadorItem.cdProduto));

  return rows.map(itemDoBanco);
}

/**
 * Substitui o conjunto de itens (o operador edita a tabela inteira na tela e salva de uma vez —
 * evita uma requisição por célula). A PK composta impede o mesmo produto duas vezes.
 */
export async function salvarItens(idPrecificacao: number, itens: ItemPrecificacao[]): Promise<void> {
  const db = await conn();
  const linhas = itens.map((i) => itemParaBanco(idPrecificacao, i));

  await db.transaction(async (tx) => {
    await tx.delete(precificadorItem).where(eq(precificadorItem.idPrecificacao, idPrecificacao));
    for (let i = 0; i < linhas.length; i += LINHAS_POR_INSERT) {
      await tx.insert(precificadorItem).values(linhas.slice(i, i + LINHAS_POR_INSERT));
    }
  });

  await tocar(idPrecificacao);
}

/**
 * Linhas por `INSERT`. **Não é micro-otimização: sem o lote, o salvamento quebra.**
 *
 * O protocolo preparado do MySQL aceita **65.535 placeholders por statement**, e cada item ocupa uma
 * coluna por campo de `itemSchema` (~24). Um único `INSERT` com os ~4 mil itens de uma importação por
 * planilha pediria ~96 mil e falharia inteiro — o teto real fica perto de 2.730 linhas, longe de
 * óbvio para quem só olha o código. Mil linhas dão folga larga mesmo se o registro ganhar colunas.
 *
 * ⚠️ O `DELETE` e os lotes ficam na MESMA transação: em vários `INSERT`, uma falha no meio deixaria a
 * precificação com parte dos itens — pior que não salvar, porque o operador veria uma lista plausível.
 */
const LINHAS_POR_INSERT = 1_000;

/** Marca a precificação como concluída. */
export async function finalizar(idPrecificacao: number): Promise<void> {
  const db = await conn();
  await db
    .update(precificadorPrecificacao)
    .set({ status: "finalizada" satisfies PrecificacaoStatus })
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/** Descarta a precificação (as filhas saem por ON DELETE CASCADE). */
export async function excluirPrecificacao(idPrecificacao: number): Promise<void> {
  const db = await conn();
  await db.delete(precificadorPrecificacao).where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/** Atualiza o `atualizadoEm` do cabeçalho quando só as filhas mudaram. */
async function tocar(idPrecificacao: number): Promise<void> {
  const db = await conn();
  await db
    .update(precificadorPrecificacao)
    .set({ atualizadoEm: new Date() })
    .where(eq(precificadorPrecificacao.idPrecificacao, idPrecificacao));
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Listagem (histórico dos últimos 60 dias)
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

export interface PrecificacaoLinha {
  idPrecificacao: number;
  dtPrecificacao: string;
  ufOrigem: Uf;
  tipo: TipoAplicacao | null;
  status: PrecificacaoStatus;
  cdSolicitante: number | null;
  cdCliente: number | null;
  rgTributaria: number | null;
  idUsuario: number;
  qtdItens: number;
}

/** Precificações da UF, mais recentes primeiro (a retenção garante a janela de 60 dias). */
export async function listarPrecificacoes(input: {
  ufOrigem: Uf;
  limite?: number;
}): Promise<PrecificacaoLinha[]> {
  const db = await conn();
  const rows = await db
    .select({
      idPrecificacao: precificadorPrecificacao.idPrecificacao,
      dtPrecificacao: precificadorPrecificacao.dtPrecificacao,
      ufOrigem: precificadorPrecificacao.ufOrigem,
      tipo: precificadorPrecificacao.tipo,
      status: precificadorPrecificacao.status,
      cdSolicitante: precificadorPrecificacao.cdSolicitante,
      cdCliente: precificadorPrecificacao.cdCliente,
      rgTributaria: precificadorPrecificacao.rgTributaria,
      idUsuario: precificadorPrecificacao.idUsuario,
      qtdItens: somaSql(sql`(
        select count(*) from ${precificadorItem}
        where ${precificadorItem.idPrecificacao} = ${precificadorPrecificacao.idPrecificacao}
      )`),
    })
    .from(precificadorPrecificacao)
    .where(eq(precificadorPrecificacao.ufOrigem, input.ufOrigem))
    .orderBy(desc(precificadorPrecificacao.dtPrecificacao))
    .limit(input.limite ?? 50);

  return rows.map((r) => ({
    idPrecificacao: r.idPrecificacao,
    dtPrecificacao: (r.dtPrecificacao instanceof Date
      ? r.dtPrecificacao
      : new Date(r.dtPrecificacao as unknown as string)
    ).toISOString(),
    ufOrigem: r.ufOrigem as Uf,
    tipo: (r.tipo as TipoAplicacao | null) ?? null,
    status: r.status as PrecificacaoStatus,
    cdSolicitante: r.cdSolicitante ?? null,
    cdCliente: r.cdCliente ?? null,
    rgTributaria: r.rgTributaria ?? null,
    idUsuario: r.idUsuario,
    qtdItens: Number(r.qtdItens ?? 0),
  }));
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Retenção — só os últimos 60 dias de operação
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Apaga precificações anteriores à janela de retenção. Um DELETE no cabeçalho basta: contas,
 * parâmetros e itens saem por ON DELETE CASCADE. Devolve quantos cabeçalhos saíram.
 */
export async function aplicarRetencao(hoje: Date = new Date(), dias: number = RETENCAO_DIAS): Promise<{
  limite: string;
  removidas: number;
}> {
  const db = await conn();
  const limite = dataLimiteRetencao(hoje, dias);
  const [res] = await db
    .delete(precificadorPrecificacao)
    .where(lt(precificadorPrecificacao.dtPrecificacao, sql`${limite}`));
  return { limite, removidas: Number((res as { affectedRows?: number }).affectedRows ?? 0) };
}

/** Precificação pertence ao usuário? (o wizard só deixa editar o próprio rascunho). */
export async function ehDoUsuario(idPrecificacao: number, idUsuario: number): Promise<boolean> {
  const db = await conn();
  const [row] = await db
    .select({ id: precificadorPrecificacao.idPrecificacao })
    .from(precificadorPrecificacao)
    .where(
      and(
        eq(precificadorPrecificacao.idPrecificacao, idPrecificacao),
        eq(precificadorPrecificacao.idUsuario, idUsuario),
      ),
    )
    .limit(1);
  return !!row;
}
