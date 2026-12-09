/**
 * **Relatórios → Produtos ERP** — regras puras (nov/2026).
 *
 * Fonte: consulta **1064** da API do ERP (`produto_erp`, sem parâmetro), o cadastro de produtos do
 * ERP — uma linha por produto. Roda nas duas pontas: o servidor lê e normaliza, a tela filtra,
 * ordena e arruma as colunas, e as exportações (Excel e PDF) saem do MESMO registro de colunas.
 *
 * ─── O que a 1064 devolve (medido em 30/11/2026: 4.988 produtos, 54 colunas, ~5,5 MB, ~3 s) ───
 * ⚠️ `Fabricante` vem só como CÓDIGO (ex.: 22) — o nome sai do cadastro de fabricantes da API
 *    (`fabricante`, o mesmo do Vendas por Fabricante): 160/160 códigos casaram.
 * ⚠️ Não há campo "medicamento × alimento": isso está na `Linha` ("MEDICAMENTOS GRP 60", "ALIMENTO GRP
 *    63", "PERFUMARIA GRP 28"…), e a `categoriaDaLinha` deriva a categoria do começo do nome.
 * Preços: `Prc_FabricNN` = preço fábrica (PF) e `Prc_MaxConNN` = preço máximo ao consumidor (PMC) por
 * alíquota de ICMS (12, 17, 17,5 … 23). Lidos como vêm (0 é o que o cadastro tem).
 */

export interface ProdutoERP {
  codigo: number;
  descricao: string;
  descricaoComercial: string;
  descricaoGenerica: string;
  principio: string;
  fabricanteCodigo: number | null;
  fabricante: string;
  linha: string;
  sublinha: string;
  categoria: CategoriaProduto;
  ean: string;
  dun14: string;
  ncm: string;
  cest: string;
  unidade: string;
  caixa: number | null;
  qtdUnidadeVenda: number | null;
  precoVenda: number | null;
  curvaUnidade: string;
  curvaValor: string;
  controlado: boolean;
  controlePreco: string;
  tipo: string;
  listaPis: string;
  classificacao: string;
  classeTributaria: string;
  origem: string;
  grupoPreco: string;
  /** Preço fábrica e PMC por alíquota de ICMS (chave = alíquota como vem no nome da coluna). */
  pf: Record<string, number | null>;
  pmc: Record<string, number | null>;
  /** Estoque total do produto em cada estado (consulta 1048, a do Estoque × Quarentena); `null` = sem
      estoque naquele estado (a 1048 só traz produto com saldo). Preenchido por `aplicarEstoque`. */
  estoqueSC: number | null;
  estoqueRS: number | null;
}

/** Alíquotas de ICMS com coluna de PF e PMC na 1064 (`Prc_Fabric175` = 17,5%). */
export const ALIQUOTAS = ["12", "17", "175", "18", "19", "195", "20", "205", "21", "22", "225", "23"] as const;
const rotuloAliquota = (a: string) => (a.length === 3 ? `${a.slice(0, 2)},${a.slice(2)}` : a);

/* ─────────────────────────────── Categoria (pela Linha) ─────────────────────────────── */

export const CATEGORIAS_PRODUTO = ["Medicamento", "Alimento", "Perfumaria", "Acessórios", "Outros", "Sem linha"] as const;
export type CategoriaProduto = (typeof CATEGORIAS_PRODUTO)[number];

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

/**
 * Categoria do produto pelo COMEÇO do nome da linha (o "GRP 60"/"GRP 28" é o grupo de preço, não muda
 * a categoria). Medido em 30/11/2026: MEDICAMENTOS (1.994), ALIMENTO (1.025), PERFUMARIA (1.234),
 * ACESSORIOS (478); BRINDE, AMOSTRA e USO E CONSUMO caem em "Outros"; linha vazia (108) = "Sem linha".
 */
export function categoriaDaLinha(linha: string | null | undefined): CategoriaProduto {
  const l = semAcento(linha ?? "");
  if (!l) return "Sem linha";
  if (l.startsWith("MEDICAMENTO")) return "Medicamento";
  if (l.startsWith("ALIMENTO")) return "Alimento";
  if (l.startsWith("PERFUMARIA")) return "Perfumaria";
  if (l.startsWith("ACESSORIO")) return "Acessórios";
  return "Outros";
}

/* ─────────────────────────────── Leitura da linha da API ─────────────────────────────── */

const txt = (v: unknown) => (v == null ? "" : String(v).trim());
const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Normaliza as linhas da 1064; `nomes` = código do fabricante → nome (cadastro de fabricantes). */
export function lerProdutosERP(
  linhas: readonly Record<string, unknown>[],
  nomes: ReadonlyMap<number, string>,
): ProdutoERP[] {
  const saida: ProdutoERP[] = [];
  for (const l of linhas) {
    const codigo = num(l.Cod_Produto);
    if (codigo == null) continue;
    const fabricanteCodigo = num(l.Fabricante);
    const linha = txt(l.Linha);
    const pf: Record<string, number | null> = {};
    const pmc: Record<string, number | null> = {};
    for (const a of ALIQUOTAS) {
      pf[a] = num(l[`Prc_Fabric${a}`]);
      pmc[a] = num(l[`Prc_MaxCon${a}`]);
    }
    saida.push({
      codigo,
      descricao: txt(l.Descricao) || txt(l.Descricao_Item_1),
      descricaoComercial: txt(l.Des_Comercial),
      descricaoGenerica: txt(l.Des_Generica),
      principio: txt(l.Principio),
      fabricanteCodigo,
      fabricante: (fabricanteCodigo != null && nomes.get(fabricanteCodigo)) || (fabricanteCodigo != null ? `Fabricante ${fabricanteCodigo}` : ""),
      linha,
      sublinha: txt(l.SubLinha),
      categoria: categoriaDaLinha(linha),
      ean: txt(l.Cod_Barra),
      dun14: txt(l.Dun14),
      ncm: txt(l.Cod_NCM),
      cest: txt(l.Cod_CEST),
      unidade: txt(l.Unidade_Venda),
      caixa: num(l.Caixa_Fechada),
      qtdUnidadeVenda: num(l.Qtd_UndVen),
      precoVenda: num(l.Preco_Venda),
      curvaUnidade: txt(l.Sta_AbcUniVen),
      curvaValor: txt(l.Sta_AbcValFat),
      controlado: Number(l.Controlado) === 1 || l.Controlado === true,
      controlePreco: txt(l.Ctrl_Preco),
      tipo: txt(l.Tipo),
      listaPis: txt(l.Tip_LisPis),
      classificacao: txt(l.Cod_Classif),
      classeTributaria: txt(l.Cod_ClaTri),
      origem: txt(l.Cod_OriMer),
      grupoPreco: txt(l.Cod_GrpPrc),
      pf,
      pmc,
      estoqueSC: null,
      estoqueRS: null,
    });
  }
  return saida;
}

/* ─────────────────────────────── SC × RS (pelo estoque) ─────────────────────────────── */

/**
 * A 1064 é o cadastro ÚNICO — não diz de que estado é o produto. A separação SC × RS é pelo
 * **estoque** (decisão do negócio, 30/11/2026): a 1048 traz só produto com saldo em cada estado, então
 * "aparece em SC" = tem estoque em SC. Medido no mesmo dia, dos 4.988: só SC 1.290 · só RS 536 · nos
 * dois 2.141 · sem estoque 1.021 (estes só no Unificado). ⚠️ Não é "cadastrado para o estado": produto
 * do RS com estoque zerado não aparece na aba RS.
 */
export const ABAS_PRODUTOS = [
  { valor: "UNIFICADO", rotulo: "Unificado" },
  { valor: "SC", rotulo: "SC" },
  { valor: "RS", rotulo: "RS" },
] as const;
export type AbaProdutos = (typeof ABAS_PRODUTOS)[number]["valor"];

/** Põe o estoque de cada estado nos produtos (`sc`/`rs` = código → quantidade total). */
export function aplicarEstoque(
  produtos: readonly ProdutoERP[],
  sc: ReadonlyMap<number, number>,
  rs: ReadonlyMap<number, number>,
): ProdutoERP[] {
  return produtos.map((p) => ({ ...p, estoqueSC: sc.get(p.codigo) ?? null, estoqueRS: rs.get(p.codigo) ?? null }));
}

/** 🔒 SC = com estoque em SC; RS = com estoque no RS; Unificado = todos, inclusive sem estoque. */
export function naAba(p: Pick<ProdutoERP, "estoqueSC" | "estoqueRS">, aba: AbaProdutos): boolean {
  if (aba === "SC") return (p.estoqueSC ?? 0) > 0;
  if (aba === "RS") return (p.estoqueRS ?? 0) > 0;
  return true;
}

/* ─────────────────────────────── Filtros da tela ─────────────────────────────── */

export interface FiltroProdutos {
  fabricantes: string[];
  linhas: string[];
  categorias: string[];
}

/** Fabricante E linha E categoria; dentro de cada um, qualquer marcado. Vazio = não filtra. */
export function aplicarFiltroProdutos<T extends Pick<ProdutoERP, "fabricante" | "linha" | "categoria">>(
  produtos: readonly T[],
  f: FiltroProdutos,
): T[] {
  const fab = new Set(f.fabricantes);
  const lin = new Set(f.linhas);
  const cat = new Set(f.categorias);
  return produtos.filter(
    (p) =>
      (fab.size === 0 || fab.has(p.fabricante)) &&
      (lin.size === 0 || lin.has(p.linha || SEM_LINHA)) &&
      (cat.size === 0 || cat.has(p.categoria)),
  );
}

/** Rótulo da opção "linha vazia" no filtro (108 produtos sem linha no cadastro). */
export const SEM_LINHA = "(sem linha)";

/** Busca livre por código, descrição, princípio, fabricante ou EAN (sem acento, sem caixa). */
export function casaBuscaProduto(p: ProdutoERP, busca: string): boolean {
  const q = semAcento(busca);
  if (!q) return true;
  return [String(p.codigo), p.descricao, p.principio, p.fabricante, p.ean].some((v) => semAcento(v).includes(q));
}

/* ─────────────────────────────── Colunas (tela, Excel e PDF) ─────────────────────────────── */

const NUM = new Intl.NumberFormat("pt-BR");
const MOEDA = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtNum = (v: number | null) => (v == null ? "" : NUM.format(v));
const fmtMoeda = (v: number | null) => (v == null ? "" : MOEDA.format(v));

export interface ColunaProduto {
  key: string;
  rotulo: string;
  largura: number;
  align?: "right" | "center";
  /** Funil por coluna (só categórica: lista de checkbox). */
  filtravel?: boolean;
  /** Texto exibido (tela, funil, ordenação de texto, PDF). */
  texto: (p: ProdutoERP) => string;
  /** Valor da célula no Excel (número como número). */
  planilha: (p: ProdutoERP) => string | number;
  /** Ordenação numérica. */
  numero?: (p: ProdutoERP) => number | null;
}

const col = (
  key: string,
  rotulo: string,
  largura: number,
  ler: (p: ProdutoERP) => string,
  extra: Partial<ColunaProduto> = {},
): ColunaProduto => ({ key, rotulo, largura, texto: ler, planilha: ler, ...extra });

const colNum = (key: string, rotulo: string, largura: number, ler: (p: ProdutoERP) => number | null, moeda = false): ColunaProduto => ({
  key,
  rotulo,
  largura,
  align: "right",
  texto: (p) => (moeda ? fmtMoeda(ler(p)) : fmtNum(ler(p))),
  planilha: (p) => ler(p) ?? "",
  numero: ler,
});

/**
 * Registro ÚNICO das colunas: a ordem aqui é o PADRÃO da tela para todos (os primeiros 16 visíveis,
 * os demais nascem ocultos — `COLUNAS_OCULTAS_PADRAO` — e aparecem pelo botão "Colunas"). A planilha e o
 * PDF saem na ordem e com as colunas que a tela mostra (`colunasParaExportar`).
 */
export const COLUNAS_PRODUTOS: ColunaProduto[] = [
  colNum("codigo", "Código", 80, (p) => p.codigo),
  col("descricao", "Descrição", 320, (p) => p.descricao),
  col("fabricante", "Fabricante", 170, (p) => p.fabricante, { filtravel: true }),
  col("linha", "Linha", 170, (p) => p.linha, { filtravel: true }),
  col("sublinha", "Sub-linha", 120, (p) => p.sublinha, { filtravel: true }),
  col("categoria", "Categoria", 110, (p) => p.categoria, { filtravel: true }),
  col("principio", "Princípio ativo", 180, (p) => p.principio),
  col("ean", "EAN", 120, (p) => p.ean),
  col("ncm", "NCM", 90, (p) => p.ncm, { filtravel: true }),
  col("unidade", "Unidade", 80, (p) => p.unidade, { filtravel: true }),
  colNum("caixa", "Caixa", 70, (p) => p.caixa),
  colNum("precoVenda", "Preço venda", 100, (p) => p.precoVenda, true),
  col("curvaValor", "Curva (valor)", 90, (p) => p.curvaValor, { filtravel: true, align: "center" }),
  col("controlado", "Controlado", 90, (p) => (p.controlado ? "Sim" : "Não"), { filtravel: true, align: "center" }),
  colNum("estoqueSC", "Estoque SC", 90, (p) => p.estoqueSC),
  colNum("estoqueRS", "Estoque RS", 90, (p) => p.estoqueRS),
  /* ── nascem ocultos ── */
  col("curvaUnidade", "Curva (unid.)", 90, (p) => p.curvaUnidade, { filtravel: true, align: "center" }),
  col("descricaoComercial", "Nome comercial", 160, (p) => p.descricaoComercial),
  col("descricaoGenerica", "Descrição genérica", 220, (p) => p.descricaoGenerica),
  colNum("fabricanteCodigo", "Cód. fabricante", 90, (p) => p.fabricanteCodigo),
  col("dun14", "DUN-14", 130, (p) => p.dun14),
  col("cest", "CEST", 90, (p) => p.cest),
  colNum("qtdUnidadeVenda", "Qtd. un. venda", 90, (p) => p.qtdUnidadeVenda),
  col("controlePreco", "Controle de preço", 100, (p) => p.controlePreco, { filtravel: true, align: "center" }),
  col("tipo", "Tipo", 60, (p) => p.tipo, { filtravel: true, align: "center" }),
  col("listaPis", "Lista PIS", 70, (p) => p.listaPis, { filtravel: true, align: "center" }),
  col("classificacao", "Classificação", 90, (p) => p.classificacao, { filtravel: true }),
  col("classeTributaria", "Classe tributária", 100, (p) => p.classeTributaria, { filtravel: true }),
  col("origem", "Origem", 60, (p) => p.origem, { filtravel: true, align: "center" }),
  col("grupoPreco", "Grupo de preço", 80, (p) => p.grupoPreco, { filtravel: true, align: "center" }),
  ...ALIQUOTAS.map((a) => colNum(`pf${a}`, `PF ${rotuloAliquota(a)}%`, 90, (p) => p.pf[a] ?? null, true)),
  ...ALIQUOTAS.map((a) => colNum(`pmc${a}`, `PMC ${rotuloAliquota(a)}%`, 90, (p) => p.pmc[a] ?? null, true)),
];

const VISIVEIS_PADRAO = 16;
export const COLUNAS_OCULTAS_PADRAO: readonly string[] = COLUNAS_PRODUTOS.slice(VISIVEIS_PADRAO).map((c) => c.key);

/** Texto exibido de uma coluna pela chave — funil e ordenação. */
export function textoDaColunaProduto(p: ProdutoERP, key: string): string {
  return COLUNAS_PRODUTOS.find((c) => c.key === key)?.texto(p) ?? "";
}

/**
 * Colunas das exportações = as da tela, na ordem e sem as ocultas. Chave desconhecida ou repetida é
 * ignorada; sem coluna válida volta às visíveis por padrão (exportação sem coluna não serve a ninguém).
 */
export function colunasParaExportar(chaves?: readonly string[]): ColunaProduto[] {
  const porChave = new Map<string, ColunaProduto>(COLUNAS_PRODUTOS.map((c) => [c.key, c]));
  const escolhidas = Array.from(new Set(chaves ?? [])).flatMap((k) => porChave.get(k) ?? []);
  return escolhidas.length > 0 ? escolhidas : COLUNAS_PRODUTOS.slice(0, VISIVEIS_PADRAO);
}

/** Resumo para os cartões da tela. */
export function resumoProdutos(produtos: readonly ProdutoERP[]) {
  const porCategoria = new Map<CategoriaProduto, number>();
  for (const p of produtos) porCategoria.set(p.categoria, (porCategoria.get(p.categoria) ?? 0) + 1);
  return {
    produtos: produtos.length,
    fabricantes: new Set(produtos.map((p) => p.fabricante)).size,
    medicamentos: porCategoria.get("Medicamento") ?? 0,
    alimentos: porCategoria.get("Alimento") ?? 0,
    controlados: produtos.filter((p) => p.controlado).length,
  };
}

/** Linha de texto dos filtros aplicados, para o cabeçalho do PDF. */
export function descreverFiltros(f: FiltroProdutos & { busca?: string; aba?: AbaProdutos }): string {
  const partes: string[] = [];
  if (f.aba === "SC" || f.aba === "RS") partes.push(`Com estoque em ${f.aba}`);
  const lista = (rotulo: string, v: string[]) => {
    if (v.length === 0) return;
    partes.push(`${rotulo}: ${v.length <= 3 ? v.join(", ") : `${v.slice(0, 3).join(", ")} e mais ${v.length - 3}`}`);
  };
  lista("Fabricante", f.fabricantes);
  lista("Linha", f.linhas);
  lista("Categoria", f.categorias);
  if (f.busca?.trim()) partes.push(`Busca: "${f.busca.trim()}"`);
  return partes.length ? partes.join(" · ") : "Sem filtros — todos os produtos";
}
