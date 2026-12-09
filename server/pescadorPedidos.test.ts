import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COLUNAS_TABELA_PEDIDOS,
  FILTROS_VAZIOS,
  STATUS_ITEM,
  recortaItens,
  statusDoPedido,
} from "../shared/pescadorPedidos";

const fonte = (caminho: string) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");

/** O corpo de uma função exportada do arquivo (até a próxima declaração de topo). */
function corpoDe(texto: string, nome: string): string {
  const i = texto.indexOf(`export async function ${nome}(`);
  expect(i, `${nome} sumiu`).toBeGreaterThanOrEqual(0);
  const fim = texto.indexOf("\nexport ", i + 1);
  return texto.slice(i, fim < 0 ? undefined : fim);
}

describe("aba Pedidos do Pescador — regras das duas pontas (shared/pescadorPedidos)", () => {
  it("status do pedido: sem rejeitado = aprovado; só rejeitado = rejeitado; misto = parcial", () => {
    expect(statusDoPedido(3, 0)).toBe("APROVADO");
    expect(statusDoPedido(0, 2)).toBe("REJEITADO TOTAL");
    expect(statusDoPedido(1, 1)).toBe("PARCIAL");
    /* Pedido só com itens parciais: nenhum rejeitado → aprovado (a régua de sempre). */
    expect(statusDoPedido(0, 0)).toBe("APROVADO");
  });

  it("'recortado' só com filtro de ITEM (status, motivo, busca) — loja, política e período pegam o pedido inteiro", () => {
    expect(recortaItens(FILTROS_VAZIOS)).toBe(false);
    expect(recortaItens({ ...FILTROS_VAZIOS, lojas: ["1"], politica: "P", de: "2026-10-01" })).toBe(false);
    expect(recortaItens({ ...FILTROS_VAZIOS, busca: "x" })).toBe(true);
    expect(recortaItens({ ...FILTROS_VAZIOS, status: ["PARCIAL"] })).toBe(true);
    expect(recortaItens({ ...FILTROS_VAZIOS, motivos: ["Estoque"] })).toBe(true);
  });

  it("rejeitado vem primeiro na ordem dos status", () => {
    expect(STATUS_ITEM[0]).toBe("REJEITADO TOTAL");
  });

  it("a visão Tabela da tela desenha exatamente as colunas que o servidor sabe ordenar", () => {
    const tela = fonte("client/src/components/pescador/pedidos/PedidosTabela.tsx");
    const chaves = Array.from(tela.matchAll(/\{ key: "(\w+)"/g), (m) => m[1]);
    expect(chaves.sort()).toEqual([...COLUNAS_TABELA_PEDIDOS].sort());
  });
});

describe("aba Pedidos do Pescador — o SQL (server/db/pescadorPedidos)", () => {
  const sqlPedidos = fonte("server/db/pescadorPedidos.ts");

  it("KPIs contam SKU DISTINTO (um produto rejeitado em 30 pedidos conta 1)", () => {
    const resumo = corpoDe(sqlPedidos, "resumoPedidos");
    for (const k of ["aprovados", "parciais", "rejeitados", "skus"]) {
      expect(resumo, k).toMatch(new RegExp(`${k}: somaSql\\(\\s*sql\`COUNT\\(DISTINCT`));
    }
  });

  it("chips de motivo seguem os filtros MENOS o próprio motivo — marcar um não some com os outros", () => {
    /* Contados sobre o recorte já filtrado por motivo, marcar um chip deixava só ele na lista e não
       havia como marcar o segundo: a multi-seleção virava seleção única, sem erro nenhum. */
    expect(corpoDe(sqlPedidos, "resumoPedidos")).toContain("condicoes(f, { semMotivo: true })");
  });

  it("opções dos filtros vêm do universo inteiro, nunca do recorte", () => {
    /* Lista que encolhe a cada marcação deixa o operador sem como voltar atrás. */
    expect(corpoDe(sqlPedidos, "opcoesPedidos")).not.toMatch(/condicoes\(/);
  });

  it("vazio numa coluna NUMÉRICA é só NULL — `= ''` converteria todo zero em vazio e o mandaria para o fim", () => {
    const ordem = sqlPedidos.slice(sqlPedidos.indexOf("function ordemTabela"));
    expect(ordem).toMatch(/numero \? sql`\(\$\{col\} IS NULL\)`/);
  });

  it("a aba nunca volta a receber a janela inteira", () => {
    /* Era o `getPedidosItens` com teto de 25 mil linhas, e a janela de duas políticas já tem 48 mil. */
    expect(fonte("server/routers/pescador.ts")).not.toMatch(/getPedidosItens|LIMITE_PEDIDOS_ITENS/);
  });
});
