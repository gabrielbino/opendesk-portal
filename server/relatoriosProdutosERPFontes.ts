/**
 * **Relatórios → Produtos Cadastrados** (chave técnica `produtos-erp`) — fonte de dados:
 * pass-through AO VIVO da consulta 1064, sem tabela. O cadastro inteiro vem numa chamada (~5,5 MB,
 * ~3 s) e vale para todos que abrem a tela, então fica em cache por 10 min; o botão Atualizar busca de
 * novo (com piso, para clique repetido não virar uma consulta por clique). O nome do fabricante sai
 * do cadastro de fabricantes do Vendas por Fabricante (`listarFabricantes`, com o cache dele).
 *
 * SC × RS sai do ESTOQUE (consulta 1048, a do Estoque × Quarentena, com o cache dela): a 1064 é o
 * cadastro único e não diz de que estado é o produto. Se a 1048 falhar, o relatório abre do mesmo jeito,
 * só sem as abas de estado (`estoqueDisponivel: false`). Ver docs/relatorios-handoff.md.
 */

import { TRPCError } from "@trpc/server";

import { aplicarEstoque, type ProdutoERP } from "@shared/produtosERP";
import { erpApiConfigurada } from "./erpApi";
import { fetchProdutosERP } from "./erpQueries";
import { montarEstoque } from "./relatoriosEstoqueFontes";
import { listarFabricantes } from "./relatoriosVendasFontes";

const TTL_MS = 10 * 60_000;
const PISO_FORCAR_MS = 30_000;

type Foto = { produtos: ProdutoERP[]; atualizadoEm: number };
let cache: Foto | null = null;
let emAndamento: Promise<Foto> | null = null;

async function cadastro(forcar: boolean): Promise<Foto> {
  if (!erpApiConfigurada()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "A API do ERP não está configurada neste servidor." });
  }
  const idade = cache ? Date.now() - cache.atualizadoEm : Infinity;
  if (cache && idade < (forcar ? PISO_FORCAR_MS : TTL_MS)) return cache;
  if (emAndamento) return emAndamento;
  emAndamento = (async () => {
    const fabricantes = await listarFabricantes();
    const produtos = await fetchProdutosERP(new Map(fabricantes.map((f) => [f.codigo, f.nome])));
    return (cache = { produtos, atualizadoEm: Date.now() });
  })().finally(() => (emAndamento = null));
  return emAndamento;
}

/** Cadastro (1064) com o estoque de SC e RS (1048) aplicado. */
export async function carregarProdutosERP(
  forcar = false,
): Promise<Foto & { estoqueDisponivel: boolean }> {
  const [foto, estoque] = await Promise.all([
    cadastro(forcar),
    Promise.all([montarEstoque("SC", forcar), montarEstoque("RS", forcar)]).catch((e) => {
      console.warn("[ProdutosCadastrados] estoque (1048) indisponível:", e instanceof Error ? e.message : e);
      return null;
    }),
  ]);
  if (!estoque) return { ...foto, estoqueDisponivel: false };
  const [sc, rs] = estoque.map((e) => new Map(e.itens.map((i) => [i.codigo, i.qtdTotal])));
  return { ...foto, produtos: aplicarEstoque(foto.produtos, sc, rs), estoqueDisponivel: true };
}
