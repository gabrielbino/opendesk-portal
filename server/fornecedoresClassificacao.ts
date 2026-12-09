import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, inArray, type SQL } from "drizzle-orm";

import {
  AGENDA_ALERTA_PADRAO,
  CAMINHO_PAINEL,
  INTERVALO_MIN,
  assinaturaDoProduto,
  classificarProduto,
  compararImportacao,
  ehCategoriaFornecedor,
  ehCategoriaProduto,
  mensagemDoAlerta,
  mensagemResolvido,
  type CategoriaFornecedor,
  type CategoriaProduto,
  type Classificacao,
  type ConfigAlerta,
  type DecisaoProduto,
  type Pendencias,
  type ProdutoErp,
  type ResumoFornecedor,
} from "@shared/fornecedoresClassificacao";
import { baseUrlUtilizavel } from "@shared/recuperacaoSenha";
import { ENV } from "./_core/env";
import { enfileirarWhatsApp } from "./contatosStore";
import { getDb } from "./db";
import { erpApiConfigurada } from "./erpApi";
import { fetchProdutosClassificacao } from "./erpQueries";
import {
  gnClassificacaoAlerta,
  gnClassificacaoHistorico,
  gnFornecedorCategoria,
  gnProdutoDecisao,
  users,
} from "../drizzle/schema";

/**
 * Fontes da **Classificação de Fornecedores** — servem o router (tela, importação, curadoria) e o
 * disparo agendado do WhatsApp, para os dois lerem a MESMA classificação (`classificarProduto`).
 * Ver docs/fornecedores-classificacao-handoff.md.
 */

/* A consulta leva ~6 s no ERP (a venda de 90 dias pesa). O cadastro de produto muda devagar; o que
   muda a cada clique (categoria, decisão) vem do banco do portal, sempre fresco. */
const TTL_MS = 30 * 60_000;
let cache: { at: number; dados: ProdutoErp[] } | null = null;
let emVoo: Promise<ProdutoErp[]> | null = null;

function exigirApi(): void {
  if (!erpApiConfigurada()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A API do ERP não está configurada neste ambiente." });
  }
}

/** Produtos ativos do ERP, com cache. Chamadas simultâneas dividem a mesma consulta. */
export async function produtosErp(forcar = false): Promise<{ produtos: ProdutoErp[]; atualizadoEm: number }> {
  exigirApi();
  if (!forcar && cache && Date.now() - cache.at < TTL_MS) return { produtos: cache.dados, atualizadoEm: cache.at };
  emVoo ??= fetchProdutosClassificacao().finally(() => {
    emVoo = null;
  });
  const dados = await emVoo;
  cache = { at: Date.now(), dados };
  return { produtos: dados, atualizadoEm: cache.at };
}

async function db() {
  const conn = await getDb();
  if (!conn) throw new Error("Banco de dados indisponível.");
  return conn;
}

/* ─────────────────────────────── Leitura ─────────────────────────────── */

async function lerCategorias(): Promise<Map<number, CategoriaFornecedor>> {
  const conn = await db();
  const linhas = await conn
    .select({ cod: gnFornecedorCategoria.codFabricante, categoria: gnFornecedorCategoria.categoria })
    .from(gnFornecedorCategoria);
  const m = new Map<number, CategoriaFornecedor>();
  for (const l of linhas) if (ehCategoriaFornecedor(l.categoria)) m.set(l.cod, l.categoria);
  return m;
}

interface DecisaoGravada extends DecisaoProduto {
  decididoPor: string | null;
  decididoEm: number;
}

async function lerDecisoes(): Promise<Map<number, DecisaoGravada>> {
  const conn = await db();
  const linhas = await conn
    .select({
      cod: gnProdutoDecisao.codProduto,
      categoria: gnProdutoDecisao.categoria,
      genericoSimilar: gnProdutoDecisao.genericoSimilar,
      assinatura: gnProdutoDecisao.assinatura,
      decididoPor: users.name,
      decididoEm: gnProdutoDecisao.decididoEm,
    })
    .from(gnProdutoDecisao)
    .leftJoin(users, eq(users.id, gnProdutoDecisao.decididoPor));
  const m = new Map<number, DecisaoGravada>();
  for (const l of linhas) {
    if (!ehCategoriaProduto(l.categoria)) continue;
    m.set(l.cod, {
      categoria: l.categoria,
      genericoSimilar: l.genericoSimilar,
      assinatura: l.assinatura,
      decididoPor: l.decididoPor,
      decididoEm: new Date(l.decididoEm).getTime(),
    });
  }
  return m;
}

export interface ProdutoClassificado extends ProdutoErp, Classificacao {
  decididoPor: string | null;
  decididoEm: number | null;
}

export interface Painel {
  produtos: ProdutoClassificado[];
  fornecedores: ResumoFornecedor[];
  atualizadoEm: number;
}

/**
 * Tudo o que a tela mostra, numa leitura: cada produto com a categoria em vigor e o que falta
 * decidir, e o resumo por fornecedor. A regra é uma só (`classificarProduto`) — tela, importação e
 * alerta leem a mesma coisa.
 */
export async function montarPainel(forcar = false): Promise<Painel> {
  const [{ produtos, atualizadoEm }, categorias, decisoes] = await Promise.all([
    produtosErp(forcar),
    lerCategorias(),
    lerDecisoes(),
  ]);

  const porFabricante = new Map<number, ResumoFornecedor>();
  const classificados: ProdutoClassificado[] = produtos.map((p) => {
    const cat = p.codFabricante != null ? (categorias.get(p.codFabricante) ?? null) : null;
    const dec = decisoes.get(p.codigo) ?? null;
    const c = classificarProduto(p, cat, dec);

    if (p.codFabricante != null) {
      const r =
        porFabricante.get(p.codFabricante) ??
        ({
          codFabricante: p.codFabricante,
          fabricante: p.fabricante,
          fornecedor: p.fornecedor,
          categoria: cat,
          produtos: 0,
          venda90d: 0,
          porSugestao: {},
          pendentes: 0,
        } satisfies ResumoFornecedor);
      r.produtos++;
      r.venda90d += p.venda90d;
      const k = c.sugestao.categoria ?? "SEM";
      const s = (r.porSugestao[k] ??= { produtos: 0, venda: 0 });
      s.produtos++;
      s.venda += p.venda90d;
      /* "Na curadoria" = decisão a tomar sobre o PRODUTO. O que só espera a categoria do
         fornecedor se resolve classificando o fornecedor e não conta aqui (é o mesmo recorte da
         aba Curadoria e do alerta). */
      if (c.pendencias.some((m) => m !== "fornecedor_sem_categoria")) r.pendentes++;
      porFabricante.set(p.codFabricante, r);
    }
    return { ...p, ...c, decididoPor: dec?.decididoPor ?? null, decididoEm: dec?.decididoEm ?? null };
  });

  const fornecedores = Array.from(porFabricante.values()).sort((a, b) => b.venda90d - a.venda90d);
  return { produtos: classificados, fornecedores, atualizadoEm };
}

/** Pendências para o alerta: fornecedores sem categoria (por venda) e produtos para a curadoria. */
export function pendenciasDoPainel(p: Painel): Pendencias {
  return {
    fornecedores: p.fornecedores.filter((f) => f.categoria == null).map((f) => f.fabricante),
    produtos: p.produtos.filter((x) => x.pendencias.some((m) => m !== "fornecedor_sem_categoria")).length,
  };
}

/* ─────────────────────────────── Escrita ─────────────────────────────── */

type Origem = "manual" | "planilha" | "curadoria";

export interface ItemCategoria {
  codFabricante: number;
  categoria: CategoriaFornecedor;
}

/**
 * Grava categorias de fornecedor (tela ou planilha) numa transação, com uma linha de histórico por
 * alteração. Só grava o que muda; código que não é de fabricante com produto ativo é recusado — a
 * mesma `compararImportacao` da prévia, refeita aqui (a prévia do navegador não é garantia).
 */
export async function definirCategorias(
  itens: readonly ItemCategoria[],
  userId: number,
  origem: Origem,
  arquivo: string | null = null,
): Promise<{ alterados: number; iguais: number; desconhecidos: number[] }> {
  const { produtos } = await produtosErp();
  const nomes = new Map<number, { fabricante: string; fornecedor: string }>();
  for (const p of produtos) {
    if (p.codFabricante != null && !nomes.has(p.codFabricante))
      nomes.set(p.codFabricante, { fabricante: p.fabricante, fornecedor: p.fornecedor });
  }
  const atuais = await lerCategorias();
  const cmp = compararImportacao(itens, atuais, new Set(nomes.keys()));
  if (cmp.alterar.length === 0) return { alterados: 0, iguais: cmp.iguais, desconhecidos: cmp.desconhecidos };

  const conn = await db();
  await conn.transaction(async (tx) => {
    for (const a of cmp.alterar) {
      const n = nomes.get(a.codFabricante)!;
      const linha = {
        codFabricante: a.codFabricante,
        categoria: a.para,
        fabricante: n.fabricante.slice(0, 120),
        fornecedor: n.fornecedor.slice(0, 160),
        atualizadoPor: userId,
      };
      await tx.insert(gnFornecedorCategoria).values(linha).onDuplicateKeyUpdate({ set: linha });
    }
    await tx.insert(gnClassificacaoHistorico).values(
      cmp.alterar.map((a) => ({
        alvo: "fornecedor",
        chave: a.codFabricante,
        nome: nomes.get(a.codFabricante)!.fabricante.slice(0, 200),
        campo: "categoria",
        antes: a.de,
        depois: a.para,
        origem,
        arquivo: arquivo?.slice(0, 200) ?? null,
        userId,
      })),
    );
  });
  return { alterados: cmp.alterar.length, iguais: cmp.iguais, desconhecidos: cmp.desconhecidos };
}

/** Tira a categoria de um fornecedor (gesto explícito, permissão de Excluir). */
export async function removerCategoria(codFabricante: number, userId: number): Promise<boolean> {
  const conn = await db();
  const [atual] = await conn.select().from(gnFornecedorCategoria).where(eq(gnFornecedorCategoria.codFabricante, codFabricante));
  if (!atual) return false;
  await conn.transaction(async (tx) => {
    await tx.delete(gnFornecedorCategoria).where(eq(gnFornecedorCategoria.codFabricante, codFabricante));
    await tx.insert(gnClassificacaoHistorico).values({
      alvo: "fornecedor",
      chave: codFabricante,
      nome: atual.fabricante,
      campo: "categoria",
      antes: atual.categoria,
      depois: null,
      origem: "manual",
      userId,
    });
  });
  return true;
}

export interface ItemDecisao {
  codProduto: number;
  categoria: CategoriaProduto;
  /** Só para medicamento; ignorado nas demais categorias. */
  genericoSimilar: boolean | null;
}

/**
 * Grava decisões da curadoria. A assinatura (NCM + classe tributária) sai do ERP AGORA, no servidor
 * — não do navegador —, para a decisão valer exatamente para o cadastro que a pessoa viu. Produto
 * fora da lista de ativos é ignorado. Decidir de novo é sempre uma pessoa (`decididoPor`).
 */
export async function gravarDecisoes(itens: readonly ItemDecisao[], userId: number): Promise<{ gravados: number; ignorados: number }> {
  const { produtos } = await produtosErp();
  const porCodigo = new Map(produtos.map((p) => [p.codigo, p]));
  const [anteriores, categorias] = await Promise.all([lerDecisoes(), lerCategorias()]);
  const conn = await db();

  const historico: (typeof gnClassificacaoHistorico.$inferInsert)[] = [];
  const linhas: (typeof gnProdutoDecisao.$inferInsert)[] = [];
  let ignorados = 0;
  const simNao = (v: boolean | null) => (v == null ? null : v ? "SIM" : "NAO");
  for (const it of itens) {
    const p = porCodigo.get(it.codProduto);
    if (!p) {
      ignorados++;
      continue;
    }
    const genericoSimilar = it.categoria === "MEDICAMENTO" ? it.genericoSimilar : null;
    const assinatura = assinaturaDoProduto(p).slice(0, 255);
    const ant = anteriores.get(it.codProduto) ?? null;
    if (ant && ant.categoria === it.categoria && ant.genericoSimilar === genericoSimilar && ant.assinatura === assinatura) continue;

    /* "Antes" do histórico = o que estava EM VIGOR (decisão anterior, ou o que vinha do fornecedor
       e da sugestão), para a linha dizer o que a pessoa de fato mudou. */
    const cat = p.codFabricante != null ? (categorias.get(p.codFabricante) ?? null) : null;
    const vigor = classificarProduto(p, cat, ant);
    linhas.push({
      codProduto: p.codigo,
      categoria: it.categoria,
      genericoSimilar,
      assinatura,
      codFabricante: p.codFabricante,
      descricao: p.descricao.slice(0, 200),
      decididoPor: userId,
    });
    const base = { alvo: "produto", chave: p.codigo, nome: p.descricao.slice(0, 200), origem: "curadoria", userId };
    const mudouCategoria = vigor.categoria !== it.categoria;
    const mudouGenSim = genericoSimilar != null && vigor.genericoSimilar !== genericoSimilar;
    if (mudouCategoria) historico.push({ ...base, campo: "categoria", antes: vigor.categoria, depois: it.categoria });
    if (mudouGenSim)
      historico.push({ ...base, campo: "genericoSimilar", antes: simNao(vigor.genericoSimilar), depois: simNao(genericoSimilar) });
    /* Nada mudou no valor: a pessoa CONFIRMOU o que estava em vigor (sugestão divergente, "Outros",
       NCM que mudou). Fica registrado também — é o que tira o produto da fila. */
    if (!mudouCategoria && !mudouGenSim)
      historico.push({ ...base, campo: "confirmacao", antes: null, depois: it.categoria });
  }
  if (linhas.length === 0) return { gravados: 0, ignorados };

  await conn.transaction(async (tx) => {
    for (const l of linhas) {
      await tx
        .insert(gnProdutoDecisao)
        .values({ ...l, decididoPor: userId })
        .onDuplicateKeyUpdate({
          set: { categoria: l.categoria, genericoSimilar: l.genericoSimilar, assinatura: l.assinatura, codFabricante: l.codFabricante, descricao: l.descricao, decididoPor: userId },
        });
    }
    if (historico.length) await tx.insert(gnClassificacaoHistorico).values(historico);
  });
  return { gravados: linhas.length, ignorados };
}

/** Desfaz decisões: o produto volta a seguir o fornecedor e a sugestão. */
export async function desfazerDecisoes(codProdutos: readonly number[], userId: number): Promise<number> {
  if (codProdutos.length === 0) return 0;
  const conn = await db();
  const atuais = await conn.select().from(gnProdutoDecisao).where(inArray(gnProdutoDecisao.codProduto, [...codProdutos]));
  if (atuais.length === 0) return 0;
  await conn.transaction(async (tx) => {
    await tx.delete(gnProdutoDecisao).where(inArray(gnProdutoDecisao.codProduto, atuais.map((a) => a.codProduto)));
    await tx.insert(gnClassificacaoHistorico).values(
      atuais.map((a) => ({
        alvo: "produto",
        chave: a.codProduto,
        nome: a.descricao,
        campo: "categoria",
        antes: a.categoria,
        depois: null,
        origem: "curadoria" as const,
        userId,
      })),
    );
  });
  return atuais.length;
}

/* ─────────────────────────────── Histórico ─────────────────────────────── */

export async function listarHistorico(filtro: {
  alvo?: "fornecedor" | "produto";
  chave?: number;
  page: number;
  pageSize: number;
}) {
  const conn = await db();
  const conds: SQL[] = [];
  if (filtro.alvo) conds.push(eq(gnClassificacaoHistorico.alvo, filtro.alvo));
  if (filtro.chave != null) conds.push(eq(gnClassificacaoHistorico.chave, filtro.chave));
  const onde = conds.length ? and(...conds) : undefined;
  const [linhas, [{ total }]] = await Promise.all([
    conn
      .select({
        id: gnClassificacaoHistorico.id,
        alvo: gnClassificacaoHistorico.alvo,
        chave: gnClassificacaoHistorico.chave,
        nome: gnClassificacaoHistorico.nome,
        campo: gnClassificacaoHistorico.campo,
        antes: gnClassificacaoHistorico.antes,
        depois: gnClassificacaoHistorico.depois,
        origem: gnClassificacaoHistorico.origem,
        arquivo: gnClassificacaoHistorico.arquivo,
        usuario: users.name,
        em: gnClassificacaoHistorico.em,
      })
      .from(gnClassificacaoHistorico)
      .leftJoin(users, eq(users.id, gnClassificacaoHistorico.userId))
      .where(onde)
      .orderBy(desc(gnClassificacaoHistorico.id))
      .limit(filtro.pageSize)
      .offset((filtro.page - 1) * filtro.pageSize),
    conn.select({ total: count() }).from(gnClassificacaoHistorico).where(onde),
  ]);
  return { linhas: linhas.map((l) => ({ ...l, em: new Date(l.em).getTime() })), total };
}

/* ─────────────────────────────── Alerta ─────────────────────────────── */

export async function lerConfigAlerta() {
  const conn = await db();
  const [linha] = await conn.select().from(gnClassificacaoAlerta).limit(1);
  if (linha) return linha;
  return {
    id: null as number | null,
    ativo: false,
    destinoIds: [] as number[],
    diasSemana: AGENDA_ALERTA_PADRAO.diasSemana,
    horaInicio: AGENDA_ALERTA_PADRAO.horaInicio,
    horaFim: AGENDA_ALERTA_PADRAO.horaFim,
    intervaloMin: INTERVALO_MIN.padrao,
    avisarFornecedores: true,
    avisarCuradoria: false,
    avisarResolvido: true,
    avisadoEm: null as Date | null,
    ultimoEnvioEm: null as Date | null,
    ultimoEnvioQtd: null as number | null,
    atualizadoPor: null as number | null,
    atualizadoEm: null as Date | null,
  };
}

/** A configuração salva no formato da regra pura. */
export function configDaLinha(c: Awaited<ReturnType<typeof lerConfigAlerta>>): ConfigAlerta {
  return {
    ativo: c.ativo,
    destinoIds: Array.isArray(c.destinoIds) ? c.destinoIds : [],
    diasSemana: Array.isArray(c.diasSemana) ? c.diasSemana : [],
    horaInicio: c.horaInicio,
    horaFim: c.horaFim,
    intervaloMin: c.intervaloMin,
    avisarFornecedores: c.avisarFornecedores,
    avisarCuradoria: c.avisarCuradoria,
    avisarResolvido: c.avisarResolvido,
  };
}

export async function salvarConfigAlerta(entrada: ConfigAlerta, userId: number) {
  const conn = await db();
  const atual = await lerConfigAlerta();
  const valores = { ...entrada, destinoIds: [...entrada.destinoIds], atualizadoPor: userId };
  if (atual.id == null) await conn.insert(gnClassificacaoAlerta).values(valores);
  else await conn.update(gnClassificacaoAlerta).set(valores).where(eq(gnClassificacaoAlerta.id, atual.id));
}

/** Grava o estado do episódio (`null` limpa). */
export async function gravarEstadoAlerta(
  id: number,
  estado: { avisadoEm: Date | null; ultimoEnvioEm: Date | null; ultimoEnvioQtd?: number | null },
) {
  const conn = await db();
  await conn.update(gnClassificacaoAlerta).set(estado).where(eq(gnClassificacaoAlerta.id, id));
}

function linkDoPainel(): string | null {
  return baseUrlUtilizavel(ENV.publicBaseUrl) ? `${ENV.publicBaseUrl}${CAMINHO_PAINEL}` : null;
}

export async function enfileirarAviso(
  cfg: ConfigAlerta,
  p: Pendencias,
  opcoes: { teste?: boolean; repeticao?: boolean } = {},
  destinoIds: readonly number[] = cfg.destinoIds,
): Promise<number> {
  const msg = mensagemDoAlerta(cfg, p, linkDoPainel(), opcoes);
  if (!msg) return 0;
  return enfileirarWhatsApp(destinoIds, msg, opcoes.repeticao ? "realerta" : "alerta");
}

export async function enfileirarResolvido(destinoIds: readonly number[], teste = false): Promise<number> {
  return enfileirarWhatsApp(destinoIds, mensagemResolvido(linkDoPainel(), teste));
}
