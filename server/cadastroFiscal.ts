import { TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";

import {
  AGENDA_ALERTA_PADRAO,
  CAMINHO_PAINEL,
  mensagemDeTesteSemPendencias,
  mensagemDoAlerta,
  type ProdutoFiscal,
} from "@shared/cadastroFiscal";
import { baseUrlUtilizavel } from "@shared/recuperacaoSenha";
import { ENV } from "./_core/env";
import { getDb } from "./db";
import { erpApiConfigurada } from "./erpApi";
import { fetchProdutosFarmaciaPopularSemPreco } from "./erpQueries";
import { monarqDestino, monarqWaOutbox, relatoriosCadastroFiscalAlerta } from "../drizzle/schema";

/**
 * Fontes do relatório **Cadastro Fiscal - Produto** — servem o router (tela/export/teste) e o
 * disparo agendado do WhatsApp, para os dois lerem a MESMA lista e a MESMA mensagem.
 */

/* Curto de propósito: quem corrige o cadastro no ERP quer ver o produto sumir ao clicar em
   Atualizar, e a consulta é pequena (uma linha por produto com problema). */
const TTL_MS = 60_000;
let cache: { at: number; dados: ProdutoFiscal[] } | null = null;

/** Conta WhatsApp do gateway em produção — a mesma do Monitor e do alerta CFV. */
const WA_CONTA = "monitor";

export function exigirApi(): void {
  if (!erpApiConfigurada()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "A API do ERP não está configurada neste ambiente.",
    });
  }
}

/** Lista da consulta 1040 com cache curto. `forcar` = botão Atualizar. */
export async function listarProdutosFiscais(forcar = false): Promise<{ produtos: ProdutoFiscal[]; atualizadoEm: number }> {
  exigirApi();
  const agora = Date.now();
  if (!forcar && cache && agora - cache.at < TTL_MS) {
    return { produtos: cache.dados, atualizadoEm: cache.at };
  }
  const dados = await fetchProdutosFarmaciaPopularSemPreco();
  cache = { at: agora, dados };
  return { produtos: dados, atualizadoEm: agora };
}

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

/**
 * Configuração do alerta. Sem linha (schema aplicado num banco que já tinha a tabela vazia, ou
 * apagada à mão) volta o PADRÃO sem destino — ou seja, não envia nada até alguém configurar.
 */
export async function lerConfigAlerta() {
  const conn = await db();
  const [linha] = await conn.select().from(relatoriosCadastroFiscalAlerta).limit(1);
  if (linha) return linha;
  return {
    id: null as number | null,
    ativo: true,
    destinoIds: [] as number[],
    diasSemana: AGENDA_ALERTA_PADRAO.diasSemana,
    horaInicio: AGENDA_ALERTA_PADRAO.horaInicio,
    horaFim: AGENDA_ALERTA_PADRAO.horaFim,
    ultimaHoraEnviada: null as string | null,
    ultimoEnvioEm: null as Date | null,
    ultimoEnvioQtd: null as number | null,
    atualizadoPor: null as number | null,
    atualizadoEm: null as Date | null,
  };
}

export interface ConfigAlertaEntrada {
  ativo: boolean;
  destinoIds: number[];
  diasSemana: number[];
  horaInicio: number;
  horaFim: number;
}

export async function salvarConfigAlerta(entrada: ConfigAlertaEntrada, userId: number) {
  const conn = await db();
  const atual = await lerConfigAlerta();
  const valores = { ...entrada, atualizadoPor: userId };
  if (atual.id == null) {
    await conn.insert(relatoriosCadastroFiscalAlerta).values(valores);
  } else {
    await conn.update(relatoriosCadastroFiscalAlerta).set(valores).where(eq(relatoriosCadastroFiscalAlerta.id, atual.id));
  }
}

/** Registra o envio desta hora — é o que impede a mesma hora de mandar duas vezes. */
export async function marcarEnvio(id: number, chaveHora: string, qtd: number) {
  const conn = await db();
  await conn
    .update(relatoriosCadastroFiscalAlerta)
    .set({ ultimaHoraEnviada: chaveHora, ultimoEnvioEm: new Date(), ultimoEnvioQtd: qtd })
    .where(eq(relatoriosCadastroFiscalAlerta.id, id));
}

/** Link do painel para a mensagem — só com `PUBLIC_BASE_URL` válida, senão a mensagem sai sem link. */
function linkDoPainel(): string | null {
  return baseUrlUtilizavel(ENV.publicBaseUrl) ? `${ENV.publicBaseUrl}${CAMINHO_PAINEL}` : null;
}

/**
 * Enfileira o alerta para os destinos ATIVOS da base compartilhada (`monarq_destino`). Lista
 * vazia não enfileira nada. Devolve quantos destinos receberam.
 */
export async function enfileirarAlerta(
  produtos: readonly ProdutoFiscal[],
  destinoIds: readonly number[],
  teste = false,
): Promise<number> {
  const mensagem = mensagemDoAlerta(produtos, linkDoPainel(), teste);
  if (!mensagem) return 0;
  return enfileirarMensagem(mensagem, destinoIds);
}

/**
 * "Enviar teste": SEMPRE manda algo — a mensagem real marcada como teste quando há produto, ou o
 * aviso de canal OK quando a lista está vazia.
 */
export async function enfileirarTeste(
  produtos: readonly ProdutoFiscal[],
  destinoIds: readonly number[],
): Promise<number> {
  const mensagem =
    mensagemDoAlerta(produtos, linkDoPainel(), true) ?? mensagemDeTesteSemPendencias(linkDoPainel());
  return enfileirarMensagem(mensagem, destinoIds);
}

async function enfileirarMensagem(mensagem: string, destinoIds: readonly number[]): Promise<number> {
  if (destinoIds.length === 0) return 0;
  const conn = await db();
  const destinos = await conn
    .select({ tipo: monarqDestino.tipo, identificador: monarqDestino.identificador })
    .from(monarqDestino)
    .where(and(inArray(monarqDestino.id, [...destinoIds]), eq(monarqDestino.ativo, true)));
  if (destinos.length === 0) return 0;
  await conn.insert(monarqWaOutbox).values(
    destinos.map((d) => ({
      waContaId: WA_CONTA,
      tipo: d.tipo,
      identificador: d.identificador,
      mensagem,
      categoria: "alerta",
    })),
  );
  return destinos.length;
}
