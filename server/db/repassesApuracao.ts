/**
 * Apuração do repasse (nov/2026, passo 2): busca compras e devoluções do escopo no ERP, classifica os
 * produtos (Classificação de Fornecedores), passa pelo motor (`apurarPeriodo`) e GRAVA o resultado com
 * a memória inteira. As regras puras estão em shared/repassesApuracao.ts; ver docs/repasses-handoff.md.
 */
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { contratosRepasse, contratosRepasseLog, repassesApuracao, repassesRegras } from "../../drizzle/schema";
import { hojeSP, type DiaIso } from "@shared/datas";
import {
  avisosDaApuracao,
  devolucoesNovas,
  LEITURAS_DA_APURACAO,
  montarItens,
  periodoDoMes,
  periodoEncerrado,
  periodosDoContrato,
  type ApuracaoGravada,
  type PeriodoApuracao,
  type ProdutoClassificado,
} from "@shared/repassesApuracao";
import { apurarPeriodo, classeDoProduto, regrasDocumentoSchema, type RegrasDocumento } from "@shared/repassesRegras";
import { getDb } from "../db";
import { montarPainel } from "../fornecedoresClassificacao";
import { fetchRepassesCompras, fetchRepassesDevolucoes } from "../erpQueries";
import type { Ator } from "./repasses";

async function banco() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Banco indisponível." });
  return db;
}

/** Até 4 chamadas ao ERP ao mesmo tempo, como as outras cargas por CNPJ. */
async function emLotes<T, R>(itens: T[], fn: (t: T) => Promise<R>, limite = 4): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let proximo = 0;
  await Promise.all(
    Array.from({ length: Math.min(limite, itens.length) }, async () => {
      while (proximo < itens.length) {
        const i = proximo++;
        saida[i] = await fn(itens[i]);
      }
    }),
  );
  return saida;
}

interface ContratoComRegra {
  id: number;
  parceiro: string;
  cnpj: string;
  estado: "SC" | "RS";
  vigenciaInicio: DiaIso;
  vigenciaFim: DiaIso;
  regra: RegrasDocumento;
  revisao: "a_revisar" | "conferida";
}

async function contratosComRegra(ids?: number[]): Promise<ContratoComRegra[]> {
  const db = await banco();
  const linhas = await db
    .select({
      id: contratosRepasse.id,
      parceiro: contratosRepasse.parceiro,
      cnpj: contratosRepasse.cnpj,
      estado: contratosRepasse.estado,
      vigenciaInicio: contratosRepasse.vigenciaInicio,
      vigenciaFim: contratosRepasse.vigenciaFim,
      documento: repassesRegras.documento,
      revisao: repassesRegras.revisao,
    })
    .from(repassesRegras)
    .innerJoin(contratosRepasse, eq(contratosRepasse.id, repassesRegras.contratoId))
    .where(
      ids
        ? and(isNull(contratosRepasse.excluidoEm), isNull(contratosRepasse.exclusaoSolicitadaEm), inArray(contratosRepasse.id, ids))
        : and(isNull(contratosRepasse.excluidoEm), isNull(contratosRepasse.exclusaoSolicitadaEm)),
    );
  return linhas.flatMap((l) => {
    const p = regrasDocumentoSchema.safeParse(typeof l.documento === "string" ? JSON.parse(l.documento) : l.documento);
    if (!p.success) return [];
    return [{ ...l, vigenciaInicio: l.vigenciaInicio.slice(0, 10), vigenciaFim: l.vigenciaFim.slice(0, 10), regra: p.data }];
  });
}

const periodosDe = (c: ContratoComRegra) => periodosDoContrato(c.vigenciaInicio, c.vigenciaFim, c.regra.pagamento.apuracao);

/** Linhas gravadas de um contrato, a mais recente primeiro (o banco devolve `dados` como objeto). */
async function apuracoesDoContrato(contratoId: number) {
  const db = await banco();
  return db
    .select()
    .from(repassesApuracao)
    .where(eq(repassesApuracao.contratoId, contratoId))
    .orderBy(desc(repassesApuracao.apuradoEm));
}

const lerDados = (bruto: unknown) => (typeof bruto === "string" ? JSON.parse(bruto) : bruto) as ApuracaoGravada;
const diaDoBanco = (d: string) => d.slice(0, 10);

/** Classificação de cada produto, a mesma da tela de Classificação de Fornecedores. */
async function classificador(): Promise<(cod: number) => ProdutoClassificado | null> {
  const painel = await montarPainel();
  const mapa = new Map<number, ProdutoClassificado>(
    painel.produtos.map((p) => [
      p.codigo,
      { classe: classeDoProduto(p.categoria, p.genericoSimilar), codFabricante: p.codFabricante, descricao: p.descricao },
    ]),
  );
  return (cod) => mapa.get(cod) ?? null;
}

/**
 * Apura o período que contém o mês, para UM contrato, e grava. Período FECHADO não é reapurado. As
 * devoluções que surgiram depois do fechamento de períodos anteriores entram como ACERTO.
 */
export async function apurarContrato(contratoId: number, mes: string, ator: Ator): Promise<{ id: number }> {
  const [contrato] = await contratosComRegra([contratoId]);
  if (!contrato) throw new TRPCError({ code: "NOT_FOUND", message: "Contrato sem regras estruturadas." });
  const periodos = periodosDe(contrato);
  const periodo = periodoDoMes(periodos, mes);
  if (!periodo) throw new TRPCError({ code: "BAD_REQUEST", message: "Esse mês está fora da vigência do contrato." });

  const gravadas = await apuracoesDoContrato(contratoId);
  const atualDoPeriodo = gravadas.find((g) => diaDoBanco(g.periodoInicio) === periodo.inicio);
  if (atualDoPeriodo?.fechadaEm) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `O período ${periodo.rotulo} já foi fechado. Devoluções novas dele entram no próximo período aberto.`,
    });
  }

  const cnpjs = contrato.regra.escopo.cnpjs.map((c) => c.cnpj);

  /* Acerto: devolução com entrada num período FECHADO que nenhuma apuração usou. */
  const ultimaDe = new Map<string, (typeof gravadas)[number]>();
  for (const g of gravadas) if (!ultimaDe.has(diaDoBanco(g.periodoInicio))) ultimaDe.set(diaDoBanco(g.periodoInicio), g);
  const usados = new Set<number>();
  for (const [inicio, g] of Array.from(ultimaDe)) {
    if (inicio === periodo.inicio) continue;
    for (const d of lerDados(g.dados).devolucoes) usados.add(d.protocolo);
  }
  const fechadosAntes = Array.from(ultimaDe.values()).filter((g) => g.fechadaEm && diaDoBanco(g.periodoFim) < periodo.inicio);

  const [compras, devolucoes, acertos, produto] = await Promise.all([
    emLotes(cnpjs, (cnpj) => fetchRepassesCompras({ cnpj, de: periodo.inicio, ate: periodo.fim })).then((l) => l.flat()),
    emLotes(cnpjs, (cnpj) => fetchRepassesDevolucoes({ cnpj, de: periodo.inicio, ate: periodo.fim })).then((l) => l.flat()),
    emLotes(
      fechadosAntes.flatMap((g) => cnpjs.map((cnpj) => ({ g, cnpj }))),
      async ({ g, cnpj }) => {
        const janela = { inicio: diaDoBanco(g.periodoInicio), fim: diaDoBanco(g.periodoFim) };
        const atuais = await fetchRepassesDevolucoes({ cnpj, de: janela.inicio, ate: janela.fim });
        const rotulo = lerDados(g.dados).periodo.rotulo;
        return devolucoesNovas(Array.from(usados), atuais, janela).map((d) => ({ ...d, acertoDe: rotulo }));
      },
    ).then((l) => l.flat()),
    classificador(),
  ]);

  const { meses, devolucoes: apuradas } = montarItens(periodo, compras, [...devolucoes, ...acertos], produto);
  const resultado = apurarPeriodo(contrato.regra, meses, { debitosPendentes: null });
  const parcial = !periodoEncerrado(periodo, hojeSP());
  const dados: ApuracaoGravada = {
    versao: 1,
    periodo,
    regra: contrato.regra,
    revisaoRegra: contrato.revisao,
    resultado,
    meses,
    devolucoes: apuradas,
    leituras: LEITURAS_DA_APURACAO,
    avisos: avisosDaApuracao({ regra: contrato.regra, revisaoRegra: contrato.revisao, meses, devolucoes: apuradas, parcial }),
    parcial,
  };

  const db = await banco();
  const [r] = await db.insert(repassesApuracao).values({
    contratoId,
    periodoInicio: periodo.inicio,
    periodoFim: periodo.fim,
    meta: resultado.meta.toFixed(2),
    total: resultado.total.toFixed(2),
    status: resultado.status,
    ambiguos: resultado.ambiguosUsados.length + LEITURAS_DA_APURACAO.length,
    dados,
    apuradoPorId: ator.id,
    apuradoPorNome: ator.name,
    apuradoEm: Date.now(),
  });
  return { id: Number(r.insertId) };
}

/* ────────────────────────────── Leitura ────────────────────────────── */

export interface LinhaApuracaoDoMes {
  contratoId: number;
  parceiro: string;
  cnpj: string;
  estado: "SC" | "RS";
  periodo: PeriodoApuracao;
  /** O período já terminou (dá para fechar). */
  encerrado: boolean;
  revisaoRegra: "a_revisar" | "conferida";
  apuracao: null | {
    id: number;
    meta: number;
    total: number;
    status: "devido" | "zero" | "suspenso";
    ambiguos: number;
    avisos: number;
    apuradoPorNome: string | null;
    apuradoEm: number;
    fechadaEm: number | null;
  };
}

/** Os contratos com vigência no mês, cada um com o período que contém o mês e a apuração em vigor. */
export async function listarApuracoesDoMes(mes: string): Promise<LinhaApuracaoDoMes[]> {
  const contratos = await contratosComRegra();
  const hoje = hojeSP();
  const doMes = contratos.flatMap((c) => {
    const periodo = periodoDoMes(periodosDe(c), mes);
    return periodo ? [{ c, periodo }] : [];
  });
  if (doMes.length === 0) return [];

  const db = await banco();
  const linhas = await db
    .select({
      id: repassesApuracao.id,
      contratoId: repassesApuracao.contratoId,
      periodoInicio: repassesApuracao.periodoInicio,
      meta: repassesApuracao.meta,
      total: repassesApuracao.total,
      status: repassesApuracao.status,
      ambiguos: repassesApuracao.ambiguos,
      dados: repassesApuracao.dados,
      apuradoPorNome: repassesApuracao.apuradoPorNome,
      apuradoEm: repassesApuracao.apuradoEm,
      fechadaEm: repassesApuracao.fechadaEm,
    })
    .from(repassesApuracao)
    .where(
      and(
        inArray(repassesApuracao.contratoId, doMes.map((x) => x.c.id)),
        inArray(repassesApuracao.periodoInicio, Array.from(new Set(doMes.map((x) => x.periodo.inicio)))),
      ),
    )
    .orderBy(desc(repassesApuracao.apuradoEm));

  return doMes
    .map(({ c, periodo }) => {
      const a = linhas.find((l) => l.contratoId === c.id && diaDoBanco(l.periodoInicio) === periodo.inicio);
      return {
        contratoId: c.id,
        parceiro: c.parceiro,
        cnpj: c.cnpj,
        estado: c.estado,
        periodo,
        encerrado: periodoEncerrado(periodo, hoje),
        revisaoRegra: c.revisao,
        apuracao: a
          ? {
              id: a.id,
              meta: Number(a.meta),
              total: Number(a.total),
              status: a.status,
              ambiguos: a.ambiguos,
              avisos: lerDados(a.dados).avisos.length,
              apuradoPorNome: a.apuradoPorNome,
              apuradoEm: a.apuradoEm,
              fechadaEm: a.fechadaEm,
            }
          : null,
      } satisfies LinhaApuracaoDoMes;
    })
    .sort((a, b) => a.parceiro.localeCompare(b.parceiro, "pt-BR"));
}

export interface ApuracaoDetalhe {
  id: number;
  contratoId: number;
  parceiro: string;
  cnpj: string;
  dados: ApuracaoGravada;
  apuradoPorNome: string | null;
  apuradoEm: number;
  fechadaEm: number | null;
  fechadaPorNome: string | null;
  /** É a apuração em vigor do período (a mais recente)? */
  vigente: boolean;
  encerrado: boolean;
  /** As outras apurações do mesmo período, a mais recente primeiro. */
  historico: { id: number; total: number; status: string; apuradoPorNome: string | null; apuradoEm: number }[];
}

export async function getApuracao(id: number): Promise<ApuracaoDetalhe> {
  const db = await banco();
  const [a] = await db
    .select({ apuracao: repassesApuracao, parceiro: contratosRepasse.parceiro, cnpj: contratosRepasse.cnpj })
    .from(repassesApuracao)
    .innerJoin(contratosRepasse, eq(contratosRepasse.id, repassesApuracao.contratoId))
    .where(eq(repassesApuracao.id, id));
  if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "Apuração não encontrada." });
  const doPeriodo = (await apuracoesDoContrato(a.apuracao.contratoId)).filter(
    (g) => diaDoBanco(g.periodoInicio) === diaDoBanco(a.apuracao.periodoInicio),
  );
  const dados = lerDados(a.apuracao.dados);
  return {
    id,
    contratoId: a.apuracao.contratoId,
    parceiro: a.parceiro,
    cnpj: a.cnpj,
    dados,
    apuradoPorNome: a.apuracao.apuradoPorNome,
    apuradoEm: a.apuracao.apuradoEm,
    fechadaEm: a.apuracao.fechadaEm,
    fechadaPorNome: a.apuracao.fechadaPorNome,
    vigente: doPeriodo[0]?.id === id,
    encerrado: periodoEncerrado(dados.periodo, hojeSP()),
    historico: doPeriodo
      .filter((g) => g.id !== id)
      .map((g) => ({ id: g.id, total: Number(g.total), status: g.status, apuradoPorNome: g.apuradoPorNome, apuradoEm: g.apuradoEm })),
  };
}

/**
 * Fecha o período: a apuração em vigor vira a definitiva. Só depois do fim do período, e entra no
 * histórico do contrato. Devolução que aparecer depois abate no próximo período aberto.
 */
export async function fecharApuracao(id: number, ator: Ator): Promise<void> {
  const detalhe = await getApuracao(id);
  if (!detalhe.vigente) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Há uma apuração mais recente deste período." });
  if (detalhe.fechadaEm) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Este período já está fechado." });
  if (!detalhe.encerrado) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "O período ainda não terminou: só dá para fechar depois do último dia." });
  }
  const db = await banco();
  const agora = Date.now();
  await db.transaction(async (tx) => {
    await tx
      .update(repassesApuracao)
      .set({ fechadaEm: agora, fechadaPorId: ator.id, fechadaPorNome: ator.name })
      .where(and(eq(repassesApuracao.id, id), isNull(repassesApuracao.fechadaEm)));
    await tx.insert(contratosRepasseLog).values({
      contratoId: detalhe.contratoId,
      acao: "apuracao",
      motivo: `Apuração de ${detalhe.dados.periodo.rotulo} fechada: ${detalhe.dados.resultado.total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} (${detalhe.dados.resultado.status}).`,
      dadosAnteriores: null,
      userId: ator.id,
      userName: ator.name,
      createdAt: agora,
    });
  });
}
