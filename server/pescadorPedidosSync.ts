/**
 * Carga dos PEDIDOS do Pescador via API do ERP (consulta `pescador_pedidos`, codigoQuery 1038).
 *
 * Janela móvel de 15 dias úteis guardada no portal, dia a dia — as regras (quais dias buscar, o que
 * apagar, o motivo de rejeição herdado) são puras e testadas em `shared/pescadorPedidosCarga.ts`.
 * Aqui só se executa o plano:
 *
 *   1. lê da tabela de controle quais dias da rede já foram carregados COM AS POLÍTICAS de agora
 *      (dia carregado com outra lista conta como faltando — `diasCarregados`);
 *   2. pede à API, numa chamada, o intervalo do plano (o dia útil anterior + hoje, mais os buracos);
 *   3. numa TRANSAÇÃO: apaga os dias do intervalo, grava os pedidos e itens que vieram, marca os
 *      dias como carregados e apaga o que saiu da janela.
 *
 * A API é chamada ANTES de qualquer escrita, e a escrita é tudo-ou-nada: se a API falhar, ou o banco
 * falhar no meio, a aba segue com a carga anterior inteira — nunca com um dia pela metade.
 *
 * Rodam em paralelo o agendamento (07:45 e 15:15, endpoint `pescador-pedidos-sync`) e o botão
 * Atualizar; as cargas da MESMA rede são enfileiradas (`emSerie`) para duas transações não
 * regravarem os mesmos dias ao mesmo tempo. O portal roda num processo só, então a fila em memória
 * basta.
 */

import { and, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";

import { getDb } from "./db";
import { pescadorPedidos, pescadorPedidosDia, pescadorPedidosItens } from "../drizzle/schema";
import { erpApiConfigurada } from "./erpApi";
import { fetchPescadorPedidos } from "./erpQueries";
import { hojeSP, type DiaIso } from "@shared/datas";
import { emSerie, mensagem } from "./cargaEmSerie";
import {
  agruparEmPedidos,
  assinaturaPoliticas,
  diasCarregados,
  planoDaCarga,
  type PedidoAgrupado,
} from "@shared/pescadorPedidosCarga";

/**
 * Uma rede do Pescador e as políticas que a consulta filtra. Hoje só a ALFA; rede nova = 1 entrada
 * (e a consulta passa a receber layout/estabelecimento por parâmetro — hoje fixos em 22/1).
 */
export interface RedePescador {
  rede: string;
  idPolCom: string;
}

const LOTE = 500;

/** Corta texto no tamanho da coluna — um nome longo vindo do ERP não pode derrubar a transação. */
const corta = (s: string | null, n: number) => (s == null ? null : s.slice(0, n));

export interface ResultadoCargaPedidos {
  rede: string;
  de: DiaIso;
  ate: DiaIso;
  dias: number;
  linhasRecebidas: number;
  pedidos: number;
  itens: number;
  /** Linhas que a consulta trouxe e não puderam ser gravadas (sem chave, ou fora dos dias do plano). */
  descartadas: { semChave: number; foraDosDias: number };
}

async function carregarRede(r: RedePescador, hoje: DiaIso): Promise<ResultadoCargaPedidos> {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível para carregar os pedidos do Pescador.");

  const assinatura = assinaturaPoliticas(r.idPolCom);
  const controle = await db
    .select({ dia: pescadorPedidosDia.dia, politicas: pescadorPedidosDia.politicas })
    .from(pescadorPedidosDia)
    .where(eq(pescadorPedidosDia.rede, r.rede));
  const plano = planoDaCarga(hoje, diasCarregados(controle, assinatura));

  const linhas = await fetchPescadorPedidos({ dataIni: plano.de, dataFim: plano.ate, idPolCom: r.idPolCom });
  const { pedidos, semChave, foraDosDias } = agruparEmPedidos(linhas, plano.dias);

  let totalItens = 0;
  await db.transaction(async (tx) => {
    /* 1) Apaga os dias regravados. Itens primeiro: não depender do ON DELETE CASCADE, que nem toda
          instância do banco aplica igual. */
    const doIntervalo = and(
      eq(pescadorPedidos.rede, r.rede),
      gte(pescadorPedidos.dataPedido, plano.de),
      lte(pescadorPedidos.dataPedido, plano.ate),
    );
    await apagarPedidos(tx, doIntervalo!);

    /* 2) Um pedido que já exista com OUTRA data (ex.: linha antiga do seed) bateria no UNIQUE da chave
          natural e derrubaria a carga inteira: sai também, pela chave. */
    for (let i = 0; i < pedidos.length; i += LOTE) {
      const tuplas = pedidos
        .slice(i, i + LOTE)
        .filter((p) => p.cabecalho.cnpjCliente != null && p.cabecalho.codigoPedidoCliente != null)
        .map((p) => sql`(${p.cabecalho.cnpjCliente}, ${p.cabecalho.codigoPedidoCliente}, ${p.cabecalho.numeroDesdobramento})`);
      if (tuplas.length) {
        await apagarPedidos(
          tx,
          sql`(${pescadorPedidos.cnpjCliente}, ${pescadorPedidos.codigoPedidoCliente}, ${pescadorPedidos.numeroDesdobramento}) IN (${sql.join(tuplas, sql`, `)})`,
        );
      }
    }

    /* 3) Cabeçalhos. */
    for (let i = 0; i < pedidos.length; i += LOTE) {
      await tx.insert(pescadorPedidos).values(
        pedidos.slice(i, i + LOTE).map((p) => ({
          rede: r.rede,
          dataPedido: p.cabecalho.dataPedido,
          numeroPedidoVenda: corta(p.cabecalho.numeroPedidoVenda, 64) ?? "0",
          codigoPedidoCliente: corta(p.cabecalho.codigoPedidoCliente, 64),
          cnpjCliente: corta(p.cabecalho.cnpjCliente, 32),
          numeroDesdobramento: p.cabecalho.numeroDesdobramento,
          valorTotalPedido: p.cabecalho.valorTotalPedido,
          motivoRejeicaoPedido: corta(p.cabecalho.motivoRejeicaoPedido, 255),
        })),
      );
    }

    /* 4) Ids recém-criados, pela chave natural (o INSERT em lote não devolve um id por linha). */
    const gravados = await tx
      .select({
        id: pescadorPedidos.id,
        cnpjCliente: pescadorPedidos.cnpjCliente,
        codigoPedidoCliente: pescadorPedidos.codigoPedidoCliente,
        numeroDesdobramento: pescadorPedidos.numeroDesdobramento,
      })
      .from(pescadorPedidos)
      .where(doIntervalo);
    const idPorChave = new Map(
      gravados.map((g) => [`${g.cnpjCliente ?? ""}|${g.codigoPedidoCliente ?? ""}|${g.numeroDesdobramento ?? 0}`, g.id]),
    );

    /* 5) Itens. */
    const itens = pedidos.flatMap((p) => itensDoPedido(p, idPorChave.get(p.chave)));
    totalItens = itens.length;
    for (let i = 0; i < itens.length; i += LOTE) {
      await tx.insert(pescadorPedidosItens).values(itens.slice(i, i + LOTE));
    }

    /* 6) Controle: TODO dia do plano fica marcado, inclusive o que veio sem pedido (feriado). */
    const agora = new Date();
    await tx
      .insert(pescadorPedidosDia)
      .values(
        plano.dias.map((dia) => {
          const doDia = pedidos.filter((p) => p.cabecalho.dataPedido === dia);
          return {
            rede: r.rede,
            dia,
            pedidos: doDia.length,
            itens: doDia.reduce((s, p) => s + p.itens.length, 0),
            carregadoEm: agora,
            politicas: assinatura,
          };
        }),
      )
      .onDuplicateKeyUpdate({
        set: {
          pedidos: sql`VALUES(${pescadorPedidosDia.pedidos})`,
          itens: sql`VALUES(${pescadorPedidosDia.itens})`,
          carregadoEm: sql`VALUES(${pescadorPedidosDia.carregadoEm})`,
          politicas: sql`VALUES(${pescadorPedidosDia.politicas})`,
        },
      });

    /* 7) Retenção: sai o que ficou antes da janela (e linha sem data, que nenhum dia regravaria). */
    await apagarPedidos(
      tx,
      and(
        eq(pescadorPedidos.rede, r.rede),
        or(lt(pescadorPedidos.dataPedido, plano.inicioJanela), isNull(pescadorPedidos.dataPedido)),
      )!,
    );
    await tx
      .delete(pescadorPedidosDia)
      .where(and(eq(pescadorPedidosDia.rede, r.rede), lt(pescadorPedidosDia.dia, plano.inicioJanela)));
  });

  return {
    rede: r.rede,
    de: plano.de,
    ate: plano.ate,
    dias: plano.dias.length,
    linhasRecebidas: linhas.length,
    pedidos: pedidos.length,
    itens: totalItens,
    descartadas: { semChave, foraDosDias },
  };
}

type Tx = Parameters<Parameters<NonNullable<Awaited<ReturnType<typeof getDb>>>["transaction"]>[0]>[0];

/** Apaga pedidos (e os itens deles) que casem com a condição. */
async function apagarPedidos(tx: Tx, condicao: ReturnType<typeof sql> | NonNullable<ReturnType<typeof and>>) {
  const alvo = await tx.select({ id: pescadorPedidos.id }).from(pescadorPedidos).where(condicao);
  const ids = alvo.map((a) => a.id);
  for (let i = 0; i < ids.length; i += LOTE) {
    const lote = ids.slice(i, i + LOTE);
    await tx.delete(pescadorPedidosItens).where(inArray(pescadorPedidosItens.pedidoId, lote));
    await tx.delete(pescadorPedidos).where(inArray(pescadorPedidos.id, lote));
  }
}

function itensDoPedido(p: PedidoAgrupado, pedidoId: number | undefined) {
  /* Sem id não há onde pendurar o item; não acontece (o pedido acabou de ser gravado na mesma
     transação), mas falhar alto aqui desfaz a carga em vez de gravar item órfão. */
  if (pedidoId == null) throw new Error(`Pedido ${p.chave} não encontrado após a gravação.`);
  return p.itens.map((i) => ({
    pedidoId,
    codInterno: corta(i.codInterno, 32) ?? "",
    ean: corta(i.ean, 32),
    descricao: corta(i.descricao, 255),
    fabricante: corta(i.fabricante, 128),
    politica: corta(i.politica, 96),
    idPolCom: i.idPolCom,
    qtdSolicitada: i.qtdSolicitada,
    qtdAtendida: i.qtdAtendida,
    statusAtendimento: corta(i.statusAtendimento, 32),
    motivoRejeicaoItem: corta(i.motivoRejeicaoItem, 255),
    precoUnitarioPedido: i.precoUnitarioPedido,
    descontoPedidoPerc: i.descontoPedidoPerc,
    valorTotalItemPedido: i.valorTotalItemPedido,
    valorAtendidoItem: i.valorAtendidoItem,
    numeroNota: corta(i.numeroNota, 64),
    qtdFaturada: i.qtdFaturada,
  }));
}

/**
 * Carrega os pedidos de cada rede. Uma rede que falha não impede as outras — o erro volta no
 * resultado dela, e quem chama decide o que fazer (o handler agendado responde 500 se alguma falhar).
 */
export async function syncPescadorPedidos(redes: readonly RedePescador[], hoje: DiaIso = hojeSP()) {
  if (!erpApiConfigurada()) {
    throw new Error("API do ERP não configurada (defina ERP_API_URL, ERP_API_USER, ERP_API_SENHA).");
  }
  const resultados: Array<ResultadoCargaPedidos | { rede: string; erro: string }> = [];
  for (const r of redes) {
    try {
      resultados.push(await emSerie(r.rede, () => carregarRede(r, hoje)));
    } catch (e) {
      console.error(`[PescadorPedidos] ${r.rede}:`, e);
      resultados.push({ rede: r.rede, erro: mensagem(e) });
    }
  }
  return { ok: resultados.every((x) => !("erro" in x)), resultados };
}
