/**
 * **Relatórios → Estoque Disponível × Quarentena** — regras puras.
 *
 * Fonte: consulta **1048** da API do ERP (`fetchEstoqueQuarentena`, em `server/erpQueries.ts`),
 * sem parâmetro: uma linha por produto **por empresa** (SC e RS juntos na mesma resposta). Tudo aqui
 * roda nas duas pontas: a tela calcula os cards e a tabela, e o export do servidor sai das MESMAS
 * funções — senão a planilha e a tela poderiam discordar sobre o mesmo recorte.
 *
 * ─── O que a 1048 devolve (medido em 19/10/2026: 11.274 linhas, 2,9 MB, ~1,9s) ───────────────────
 * `empresa` ("SC"/"RS") · `codigo` · `descricao` · `fantasia` (fabricante, 250 distintos) ·
 * `Cod_EAN` · TRÊS quantidades — `qt_total`, `qt_disponivel` (apto à venda) e `qt_quarentena` — e,
 * para cada uma, o valor **já totalizado** a CUSTO médio (`vl_total_cm`/`vl_disp_cm`/`vl_quar_cm`) e
 * a PREÇO DE VENDA (`vl_total_vv`/`vl_disp_vv`/`vl_quar_vv`).
 *
 * ⚠️ **Tudo é lido como a consulta manda — a tela não multiplica nem subtrai nada.** Conferido nas
 * 11.274 linhas: `qt_disponivel + qt_quarentena = qt_total` e `vl_disp + vl_quar = vl_total` em 100%,
 * e o custo por unidade do disponível e da quarentena coincide em 3.773/3.773 produtos que têm os dois.
 * Antes de a consulta mandar `qt_disponivel`, ele era `qt_total − qt_quarentena` — o que a medição
 * acima confirma —, e ler `qt_total` como disponível contaria a quarentena duas vezes.
 */

import { parseNumeroBr } from "./numeroBr";
import type { ItemTop } from "./relatoriosVendas";

export type Estabelecimento = "SC" | "RS";

/**
 * Os nove números de estoque — três situações × (quantidade, custo, venda). Registro único: tudo que
 * soma, arredonda ou consolida percorre esta lista, então número novo = 1 entrada aqui.
 */
export const CAMPOS_VALOR = [
  "qtdTotal",
  "qtdDisponivel",
  "qtdQuarentena",
  "custoTotal",
  "custoDisponivel",
  "custoQuarentena",
  "vendaTotal",
  "vendaDisponivel",
  "vendaQuarentena",
] as const;
export type CampoValor = (typeof CAMPOS_VALOR)[number];
export type ValoresEstoque = Record<CampoValor, number>;

/** Campos de dinheiro (arredondados em centavos); os `qtd*` não são. */
const CAMPOS_DINHEIRO = CAMPOS_VALOR.filter((c) => !c.startsWith("qtd"));

const valoresZerados = (): ValoresEstoque =>
  Object.fromEntries(CAMPOS_VALOR.map((c) => [c, 0])) as ValoresEstoque;

/** Uma linha da 1048, já normalizada. Valores TOTAIS, como a consulta manda. */
export interface LinhaEstoqueApi extends ValoresEstoque {
  estabelecimento: Estabelecimento;
  codigo: number;
  produto: string;
  /** Fabricante (nome fantasia, coluna `fantasia`). */
  fabricante: string;
  ean: string;
}

/** A parte de um estabelecimento num produto — o que a modal do produto abre, linha a linha. */
export interface ParcelaEstoque extends ValoresEstoque {
  estabelecimento: Estabelecimento;
}

/** Um produto na tela (por estabelecimento, ou consolidado no Unificado). */
export interface ItemEstoque extends ValoresEstoque {
  codigo: number;
  produto: string;
  fabricante: string;
  ean: string;
  /** Estabelecimentos em que o produto aparece — "SC", "RS" ou os dois no Unificado. */
  estabelecimentos: Estabelecimento[];
  /** Cada estabelecimento separado (no Unificado, SC e RS lado a lado), em ordem alfabética. */
  porEstabelecimento: ParcelaEstoque[];
  /** Unitários de referência = valor total ÷ quantidade total (só exibição); `null` sem quantidade. */
  custoUnitario: number | null;
  precoVendaUnitario: number | null;
}

export interface TotaisEstoque extends ValoresEstoque {
  produtos: number;
  /** Produtos com alguma quantidade em quarentena. */
  produtosEmQuarentena: number;
}

/* ─────────────────────────────── Leitura da linha da API ─────────────────────────────── */

/**
 * Coluna da 1048 para cada campo. A leitura **ignora caixa, acento, espaço e `_`** — coluna
 * renomeada na consulta = 1 nome a mais na lista dela.
 */
export const CAMPOS_1048 = {
  estabelecimento: ["empresa"],
  codigo: ["codigo"],
  produto: ["descricao"],
  fabricante: ["fantasia", "fabricante"],
  ean: ["Cod_EAN", "ean"],
  qtdTotal: ["qt_total"],
  qtdDisponivel: ["qt_disponivel"],
  qtdQuarentena: ["qt_quarentena"],
  custoTotal: ["vl_total_cm"],
  custoDisponivel: ["vl_disp_cm"],
  custoQuarentena: ["vl_quar_cm"],
  vendaTotal: ["vl_total_vv"],
  vendaDisponivel: ["vl_disp_vv"],
  vendaQuarentena: ["vl_quar_vv"],
} as const;

type CampoApi = keyof typeof CAMPOS_1048;

/**
 * Sem estes, o relatório não tem o que mostrar — inclusive os de VALOR: coluna de valor faltando
 * zeraria um card inteiro com a tela respondendo normalmente.
 */
const OBRIGATORIOS: CampoApi[] = ["estabelecimento", "codigo", ...CAMPOS_VALOR];

/** "Qtd Disponível" → "qtddisponivel". Remove também o BOM que a API prefixa na 1ª coluna. */
export function normalizarNomeColuna(nome: string): string {
  return nome
    .replace(/^﻿/, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Estabelecimento da linha: a 1048 manda "SC"/"RS" em `empresa`; o código (`1` = SC, `2` = RS, o
 * mesmo `COD_ESTABELECIMENTO` do servidor) também vale. Não reconhecido → `null`, e quem chama
 * transforma em erro: linha sem estabelecimento não pode sumir calada nem cair num dos lados.
 */
export function estabelecimentoDaApi(v: unknown): Estabelecimento | null {
  const s = normalizarNomeColuna(String(v ?? ""));
  if (s === "sc" || s === "1" || s === "01") return "SC";
  if (s === "rs" || s === "2" || s === "02") return "RS";
  return null;
}

/**
 * Decide, uma vez por resposta, qual coluna da API alimenta cada campo. Devolve também os
 * obrigatórios que não foram achados — quem chama transforma isso em ERRO, nunca em zero.
 *
 * ⚠️ Esse é o ponto: com o nome de coluna errado, uma leitura "tolerante" devolveria 0 em todas as
 * linhas e a tela mostraria cards zerados com cara de estoque vazio. Relatório que mente em vez de
 * falhar é pior que relatório quebrado.
 */
export function mapearColunas(colunas: string[]): {
  mapa: Partial<Record<CampoApi, string>>;
  faltando: CampoApi[];
} {
  const porNome = new Map(colunas.map((c) => [normalizarNomeColuna(c), c]));
  const mapa: Partial<Record<CampoApi, string>> = {};
  for (const campo of Object.keys(CAMPOS_1048) as CampoApi[]) {
    for (const candidato of CAMPOS_1048[campo]) {
      const original = porNome.get(normalizarNomeColuna(candidato));
      if (original) {
        mapa[campo] = original;
        break;
      }
    }
  }
  return { mapa, faltando: OBRIGATORIOS.filter((c) => !mapa[c]) };
}

/** Número da API ("1234.5" ou "1.234,50"); vazio/"NULL"/inválido → 0. */
export function numeroDaApi(v: unknown): number {
  return parseNumeroBr(v) ?? 0;
}

function textoDaApi(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  return s.toUpperCase() === "NULL" ? "" : s;
}

/**
 * Converte as linhas cruas da 1048. Linha sem código válido é descartada. Os valores de
 * estabelecimento não reconhecidos voltam em `estabelecimentosDesconhecidos` (distintos) para quem
 * chama transformar em erro — descartá-los calado tiraria estoque do relatório sem aviso.
 */
export function lerLinhasEstoque(
  linhas: Record<string, unknown>[],
  mapa: Partial<Record<CampoApi, string>>,
): { linhas: LinhaEstoqueApi[]; estabelecimentosDesconhecidos: string[] } {
  const ler = (linha: Record<string, unknown>, campo: CampoApi) => {
    const coluna = mapa[campo];
    return coluna ? linha[coluna] : undefined;
  };
  const saida: LinhaEstoqueApi[] = [];
  const desconhecidos = new Set<string>();
  for (const linha of linhas) {
    const codigo = Math.trunc(numeroDaApi(ler(linha, "codigo")));
    if (!Number.isFinite(codigo) || codigo <= 0) continue;
    const bruto = ler(linha, "estabelecimento");
    const estabelecimento = estabelecimentoDaApi(bruto);
    if (!estabelecimento) {
      desconhecidos.add(textoDaApi(bruto) || "(vazio)");
      continue;
    }
    const valores = valoresZerados();
    for (const c of CAMPOS_VALOR) valores[c] = numeroDaApi(ler(linha, c));
    saida.push({
      estabelecimento,
      codigo,
      produto: textoDaApi(ler(linha, "produto")),
      fabricante: textoDaApi(ler(linha, "fabricante")),
      ean: textoDaApi(ler(linha, "ean")),
      ...valores,
    });
  }
  return { linhas: saida, estabelecimentosDesconhecidos: Array.from(desconhecidos) };
}

/* ─────────────────────────────── Consolidação e totais ─────────────────────────────── */

/** Duas casas, para a soma de milhares de linhas não carregar resíduo de ponto flutuante. */
const centavos = (v: number) => Math.round(v * 100) / 100;

function somar(alvo: ValoresEstoque, origem: ValoresEstoque) {
  for (const c of CAMPOS_VALOR) alvo[c] += origem[c];
}
function arredondar(alvo: ValoresEstoque) {
  for (const c of CAMPOS_DINHEIRO) alvo[c] = centavos(alvo[c]);
}

/**
 * Consolida por produto: na aba de um estabelecimento é 1 linha por produto; no Unificado, SC + RS
 * do mesmo código viram uma linha com as quantidades e os VALORES somados — cada lado com o seu
 * custo, nunca a quantidade somada × um custo só.
 *
 * `estabelecimentos` é a visão: `["SC"]`, `["RS"]` ou os dois. Linha sem estoque nenhum (total zero)
 * não entra: não é estoque a relatar.
 */
export function consolidarEstoque(linhas: LinhaEstoqueApi[], estabelecimentos: Estabelecimento[]): ItemEstoque[] {
  const porCodigo = new Map<number, ItemEstoque>();
  for (const l of linhas) {
    if (!estabelecimentos.includes(l.estabelecimento)) continue;
    if (l.qtdTotal === 0 && l.qtdDisponivel === 0 && l.qtdQuarentena === 0) continue;
    let item = porCodigo.get(l.codigo);
    if (!item) {
      item = {
        codigo: l.codigo,
        produto: l.produto,
        fabricante: l.fabricante,
        ean: l.ean,
        estabelecimentos: [],
        porEstabelecimento: [],
        custoUnitario: null,
        precoVendaUnitario: null,
        ...valoresZerados(),
      };
      porCodigo.set(l.codigo, item);
    }
    if (!item.produto && l.produto) item.produto = l.produto;
    if (!item.fabricante && l.fabricante) item.fabricante = l.fabricante;
    if (!item.ean && l.ean) item.ean = l.ean;
    if (!item.estabelecimentos.includes(l.estabelecimento)) item.estabelecimentos.push(l.estabelecimento);
    /* Hoje a 1048 tem uma linha por (empresa, produto); se um dia vier por lote, a parcela soma. */
    let parcela = item.porEstabelecimento.find((p) => p.estabelecimento === l.estabelecimento);
    if (!parcela) {
      parcela = { estabelecimento: l.estabelecimento, ...valoresZerados() };
      item.porEstabelecimento.push(parcela);
    }
    somar(item, l);
    somar(parcela, l);
  }

  const itens = Array.from(porCodigo.values());
  for (const item of itens) {
    item.custoUnitario = item.qtdTotal > 0 ? centavos(item.custoTotal / item.qtdTotal) : null;
    item.precoVendaUnitario = item.qtdTotal > 0 ? centavos(item.vendaTotal / item.qtdTotal) : null;
    arredondar(item);
    item.porEstabelecimento.forEach(arredondar);
    item.estabelecimentos.sort();
    item.porEstabelecimento.sort((a, b) => a.estabelecimento.localeCompare(b.estabelecimento));
  }
  return itens.sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR") || a.codigo - b.codigo);
}

/** Quanto do estoque total (em unidades) está em quarentena, 0–100; `null` sem estoque. */
export function percentualQuarentena(p: { qtdTotal: number; qtdQuarentena: number }): number | null {
  return p.qtdTotal > 0 ? (p.qtdQuarentena / p.qtdTotal) * 100 : null;
}

/** Valor ÷ quantidade, para os unitários da modal; `null` quando não há quantidade. */
export function unitario(valor: number, qtd: number): number | null {
  return qtd > 0 ? valor / qtd : null;
}

/** Totais dos cards — sempre sobre o conjunto que está em tela (filtros incluídos). */
export function totalizarEstoque(itens: ItemEstoque[]): TotaisEstoque {
  const t: TotaisEstoque = { produtos: itens.length, produtosEmQuarentena: 0, ...valoresZerados() };
  for (const i of itens) {
    if (i.qtdQuarentena > 0) t.produtosEmQuarentena++;
    somar(t, i);
  }
  arredondar(t);
  return t;
}

/**
 * Top N da **quarentena**, por produto ou por fabricante, no formato dos tops de Vendas por
 * Fabricante (`ItemTop`: a barra é o valor, a quantidade vai no tooltip). O critério é o **custo** em
 * quarentena — é dinheiro parado, que é a pergunta do gráfico; quantidade sozinha empataria uma caixa
 * de comprimido com uma de antibiótico. Empate desempata pelo rótulo, para a ordem não dançar.
 * Produto/fabricante sem quarentena não entra.
 */
export function topQuarentena(itens: ItemEstoque[], por: "produto" | "fabricante", n = 5): ItemTop[] {
  const grupos = new Map<string, ItemTop>();
  for (const i of itens) {
    if (i.qtdQuarentena <= 0) continue;
    const chave = por === "produto" ? String(i.codigo) : i.fabricante || "(sem fabricante)";
    const rotulo = por === "produto" ? i.produto : chave;
    const g = grupos.get(chave) ?? { chave, rotulo, valor: 0, qtd: 0 };
    g.valor += i.custoQuarentena;
    g.qtd += i.qtdQuarentena;
    grupos.set(chave, g);
  }
  return Array.from(grupos.values())
    .map((g) => ({ ...g, valor: centavos(g.valor) }))
    .sort((a, b) => b.valor - a.valor || a.rotulo.localeCompare(b.rotulo, "pt-BR"))
    .slice(0, n);
}

/** A quarentena de um estabelecimento, para a pizza SC × RS. */
export interface FatiaQuarentena {
  estabelecimento: Estabelecimento;
  qtd: number;
  custo: number;
  venda: number;
  /** Participação no CUSTO em quarentena do recorte, 0–100 (mesmo critério dos Top 10). */
  percentual: number;
}

/**
 * Quarentena do recorte em tela dividida por estabelecimento, das parcelas de cada produto — no
 * Unificado é a mesma conta da linha consolidada, só que sem juntar SC e RS. Estabelecimento sem
 * quarentena fica de fora (fatia de 0% não desenha nada e só ocupa a legenda).
 */
export function quarentenaPorEstabelecimento(itens: ItemEstoque[]): FatiaQuarentena[] {
  const por = new Map<Estabelecimento, FatiaQuarentena>();
  for (const i of itens) {
    for (const p of i.porEstabelecimento) {
      if (p.qtdQuarentena <= 0) continue;
      const f = por.get(p.estabelecimento) ?? { estabelecimento: p.estabelecimento, qtd: 0, custo: 0, venda: 0, percentual: 0 };
      f.qtd += p.qtdQuarentena;
      f.custo += p.custoQuarentena;
      f.venda += p.vendaQuarentena;
      por.set(p.estabelecimento, f);
    }
  }
  const fatias = Array.from(por.values()).sort((a, b) => a.estabelecimento.localeCompare(b.estabelecimento));
  const total = fatias.reduce((s, f) => s + f.custo, 0);
  return fatias.map((f) => ({
    ...f,
    custo: centavos(f.custo),
    venda: centavos(f.venda),
    percentual: total > 0 ? (f.custo / total) * 100 : 0,
  }));
}

/** "SC", "RS" ou "SC + RS" — como o estabelecimento aparece na tabela e na planilha. */
export function rotuloEstabelecimentos(estabs: Estabelecimento[]): string {
  return estabs.join(" + ");
}

/** Situação para o filtro rápido da tela. */
export const SITUACOES_ESTOQUE = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "disponivel", rotulo: "Com disponível" },
  { valor: "quarentena", rotulo: "Com quarentena" },
] as const;
export type SituacaoEstoque = (typeof SITUACOES_ESTOQUE)[number]["valor"];

export function filtrarPorSituacao(itens: ItemEstoque[], situacao: SituacaoEstoque): ItemEstoque[] {
  if (situacao === "disponivel") return itens.filter((i) => i.qtdDisponivel > 0);
  if (situacao === "quarentena") return itens.filter((i) => i.qtdQuarentena > 0);
  return itens;
}

/* ─────────────────────────────── Export ─────────────────────────────── */

/**
 * Colunas da planilha — registro único (coluna nova = 1 linha). `valor` lê do item consolidado,
 * então a planilha mostra exatamente os números da tela.
 */
export const COLUNAS_EXPORT_ESTOQUE: { rotulo: string; valor: (i: ItemEstoque) => string | number | null }[] = [
  { rotulo: "Estabelecimento", valor: (i) => rotuloEstabelecimentos(i.estabelecimentos) },
  { rotulo: "Código", valor: (i) => i.codigo },
  { rotulo: "Produto", valor: (i) => i.produto },
  { rotulo: "Fabricante", valor: (i) => i.fabricante },
  /* Texto, não número: EAN tem zero à esquerda e 13 dígitos, que o Excel mostraria em notação científica. */
  { rotulo: "EAN", valor: (i) => i.ean },
  { rotulo: "Custo unitário", valor: (i) => i.custoUnitario },
  { rotulo: "Preço de venda unitário", valor: (i) => i.precoVendaUnitario },
  { rotulo: "Qtd. total", valor: (i) => i.qtdTotal },
  { rotulo: "Custo total", valor: (i) => i.custoTotal },
  { rotulo: "Venda total", valor: (i) => i.vendaTotal },
  { rotulo: "Qtd. disponível", valor: (i) => i.qtdDisponivel },
  { rotulo: "Custo disponível", valor: (i) => i.custoDisponivel },
  { rotulo: "Venda disponível", valor: (i) => i.vendaDisponivel },
  { rotulo: "Qtd. quarentena", valor: (i) => i.qtdQuarentena },
  { rotulo: "Custo quarentena", valor: (i) => i.custoQuarentena },
  { rotulo: "Venda quarentena", valor: (i) => i.vendaQuarentena },
];

/** Linhas da aba "Resumo" da planilha — as mesmas dos cards. */
export function linhasResumo(t: TotaisEstoque): (string | number)[][] {
  return [
    ["", "Quantidade", "Custo", "Preço de venda"],
    ["Total", t.qtdTotal, t.custoTotal, t.vendaTotal],
    ["Disponível (apto à venda)", t.qtdDisponivel, t.custoDisponivel, t.vendaDisponivel],
    ["Quarentena", t.qtdQuarentena, t.custoQuarentena, t.vendaQuarentena],
  ];
}
