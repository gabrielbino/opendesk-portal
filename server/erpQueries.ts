/**
 * Wrappers TIPADOS de queries nomeadas da API Erp — camada compartilhada
 * entre módulos (Superestocados, Pescador, ...).
 *
 * Camadas:
 *   erpApi.ts     → transporte (login/token/executarQuery)
 *   erpQueries.ts → uma função por query nomeada, devolvendo linhas normalizadas
 *   <módulo>         → mapeia para o seu formato de domínio + persiste
 *
 * Assim, reaproveitar uma query em outro módulo é só chamar a função daqui — sem
 * reescrever a chamada nem o parse das colunas.
 */

import { canonizarMarca, loadMarcaAliases } from "./db/marcaAliases";
import { executarQuery, erpApiPost } from "./erpApi";
import { parseNumeroBr } from "@shared/numeroBr";
import { UFS_COM_ST, type ProdutoCatalogo, type TipoAplicacao, type Uf } from "@shared/precificador";
import type { ProdutoFiscal } from "@shared/cadastroFiscal";
import type { LoteQuarentena, ZonaArmazem } from "@shared/quarentenaERP";
import type { ProdutoErp } from "@shared/fornecedoresClassificacao";
import { fimDoDia, formatarDataBr, inicioDoDia, paraDiaIso, type DiaIso } from "@shared/datas";
import type { PedidoApiLinha } from "@shared/pescadorPedidosCarga";
import type { HistoricoApiLinha } from "@shared/pescadorHistorico";
import type { EntradaMapa, ProdutoMapa } from "@shared/mapaCompras";
import type { ItemPedido } from "@shared/pedidosCortados";
import type { StatusAtendimento } from "@shared/pedidosEletronicos";
import { lerLinhasEstoque, mapearColunas, type LinhaEstoqueApi } from "@shared/relatoriosEstoque";
import { lerLayouts, mapearColunas1051, type LayoutIntegracao } from "@shared/layoutsIntegracao";
import { lerProdutosERP, type ProdutoERP } from "@shared/produtosERP";
import { lerCadastroCliente, lojasDoPagador, type CadastroCliente } from "@shared/portalCliente";
import { lerDadosBoleto, type DadosBoleto } from "@shared/portalClienteBoleto";
import { lerNota, lerTitulo, type Nota, type Titulo } from "@shared/portalClienteFinanceiro";
import {
  fatiarJanela,
  type VendaLinha,
} from "@shared/relatoriosVendas";
import { lerCompra, lerDevolucao, type CompraErp, type DevolucaoErp } from "@shared/repassesApuracao";

/** Linha da query "venda_por_dia" (movimentação dos últimos 15 dias úteis por produto). */
export type VendaPorDiaRow = {
  codEstabe: number;
  codProduto: number;
  descricaoProduto: string;
  /** Data no formato YYYY-MM-DD. */
  data: string;
  /** Venda limpa (sem transferência/bonificação). */
  qtdVenda: number;
  quantidadeSaida: number;
  quantidadeEntrada: number;
};

/**
 * Executa a query "venda_por_dia". Reutilizável por qualquer módulo.
 *
 * @param codEstabe estabelecimento do ERP (ex.: 1 = SC, 2 = RS)
 * @param listaProdutos códigos de produto a consultar
 */
export async function fetchVendaPorDia(
  codEstabe: string | number,
  listaProdutos: Array<string | number>,
): Promise<VendaPorDiaRow[]> {
  if (!listaProdutos.length) return [];

  const dados = await executarQuery("venda_por_dia", {
    cod_estabe: String(codEstabe),
    lista_produtos: listaProdutos.join(","),
  });

  return dados.map((r) => ({
    codEstabe: Number(r.cod_estabe),
    codProduto: Number(r.cod_produto),
    descricaoProduto: String(r.descricao_produto ?? ""),
    data: String(r.data),
    qtdVenda: Number(r.qtd_venda) || 0,
    quantidadeSaida: Number(r.quantidade_saida) || 0,
    quantidadeEntrada: Number(r.quantidade_entrada) || 0,
  }));
}

/* ─────────────────────────── dia_estoque (produtos) ─────────────────────────── */

/**
 * Linha normalizada da query de produtos/estoque (`dia_estoque_sc` / `dia_estoque_rs`).
 * É o universo COMPLETO de produtos ativos da região (com dias de estoque, fornecedor,
 * venda média, custo) — fonte do painel de Rupturas e, no futuro, da migração de
 * produtos do Superestocados (hoje via CSV do conector).
 */
export type ProdutoEstoqueRow = {
  codigo: number;
  /** "Fornecedor" (razão social). */
  fornecedor: string;
  nomeProduto: string;
  tipoProduto: "medicamento" | "nao_medicamento";
  /** Pode ser fracionário (ex.: 192.63). */
  diasEstoque: number;
  estoqueAtual: number;
  vendaMedia: number;
  /** "Custo Medio Liquido" (custo UNITÁRIO) — usado pelo Rupturas e como custo unitário do Superestocados. */
  valorCusto: number | null;
  /** "Valor Estoque Custo" (valor TOTAL do estoque a custo) — Vlr. Custo do painel Superestocados. */
  valorEstoqueCusto: number | null;
  /** "Data Última Compra" (ISO YYYY-MM-DD) — Superestocados (regra dos 90 dias). */
  dataUltimaCompra: string | null;
  /** Lote de vencimento mais próximo. */
  codLote: string | null;
  vencimentoLote: string | null;
  estoqueLote: number | null;
  dataUltimaTransferencia: string | null;
  qtdVendaMesAtual: number;
  qtdVendaMesAnterior: number;
  qtdVenda2MesesAnterior: number;
  qtdProjetadoMesAtual: number;
  precoPolitica: number | null;
  /** "EAN" — código de barras, como TEXTO (preserva zero à esquerda). Cadastro, não estoque. */
  ean: string | null;
};

/** Normaliza uma data da API para ISO YYYY-MM-DD (aceita ISO ou DD/MM/YYYY[ HH:MM]); vazio → null. */
function normalizaDataIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const ddmm = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (ddmm) return `${ddmm[3]}-${ddmm[2]}-${ddmm[1]}`;
  return null;
}

/** Mapeia a região para a `chave` cadastrada na API (a região vai embutida na chave). */
function chaveDiaEstoque(region: "SC" | "RS"): string {
  return `dia_estoque_${region.toLowerCase()}`;
}

/**
 * Remove o BOM UTF-8 (﻿) que a API prefixa na 1ª coluna (ex.: "﻿Código").
 * Devolve uma cópia do objeto com as chaves limpas.
 */
function stripBomKeys(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(row)) {
    out[key.replace(/^﻿/, "")] = row[key];
  }
  return out;
}

/* `parseNumeroBr` nasceu aqui e foi para `shared/numeroBr.ts` (set/2026): a leitura da planilha de
   preços do Precificador é regra pura e roda nas duas pontas, e `shared` não importa de `server`.
   Segue reexportado daqui porque este é o ponto de entrada natural de quem já lê a API. */
export { parseNumeroBr };

/**
 * Executa a query de produtos/estoque da região e devolve o universo de produtos ativos
 * já normalizado. A query NÃO recebe parâmetros — a região está embutida na `chave`.
 *
 * @param region "SC" → chave "dia_estoque_sc" · "RS" → "dia_estoque_rs"
 */
export async function fetchProdutosEstoque(region: "SC" | "RS"): Promise<ProdutoEstoqueRow[]> {
  const dados = await executarQuery(chaveDiaEstoque(region));
  // De/para de marca (variante → razão canônica), definido pelo comercial. Aplicado aqui,
  // no ponto único da regra de marca, então vale p/ o catálogo de compradores e todos os painéis.
  const aliases = await loadMarcaAliases();

  const rows: ProdutoEstoqueRow[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);

    const codigo = Math.trunc(parseNumeroBr(r["Código"]) ?? NaN);
    if (!Number.isFinite(codigo) || codigo <= 0) continue; // descarta linhas sem código válido

    const categoriaRaw = String(r["Categoria"] ?? "").toLowerCase().trim();
    const tipoProduto: ProdutoEstoqueRow["tipoProduto"] =
      categoriaRaw === "medicamentos" ? "medicamento" : "nao_medicamento";

    const codLote = String(r["Lote"] ?? "").trim() || null;
    // Marca = razão social ("Fornecedor"); só cai pro fantasia ("Fabricante") quando a
    // razão social vem vazia. Regra única, vale pro catálogo de compradores e todos os painéis.
    const razaoSocial = String(r["Fornecedor"] ?? "").trim();
    const fantasia = String(r["Fabricante"] ?? "").trim();
    rows.push({
      codigo,
      nomeProduto: String(r["Nome Produto"] ?? "").trim(),
      fornecedor: canonizarMarca(razaoSocial || fantasia, aliases),
      tipoProduto,
      diasEstoque: parseNumeroBr(r["Dias de Estoque (Unidades)"]) ?? 0,
      estoqueAtual: Math.round(parseNumeroBr(r["Qtd em Estoque"]) ?? 0),
      vendaMedia: parseNumeroBr(r["Qtd Venda Média Mês"]) ?? 0,
      valorCusto: parseNumeroBr(r["Custo Medio Liquido"]),
      valorEstoqueCusto: parseNumeroBr(r["Valor Estoque Custo"]),
      dataUltimaCompra: normalizaDataIso(r["Data Última Compra"] ?? r["Data Ultima Compra"]),
      codLote,
      vencimentoLote: codLote ? normalizaDataIso(r["Validade Lote"]) : null,
      estoqueLote: codLote ? Math.round(parseNumeroBr(r["Estoque Lote"]) ?? 0) : null,
      dataUltimaTransferencia: normalizaDataIso(r["Data Ultima Transferencia"]),
      qtdVendaMesAtual: Math.round(parseNumeroBr(r["Qtd Venda Mes Atual"]) ?? 0),
      qtdVendaMesAnterior: Math.round(parseNumeroBr(r["Qtd Venda Mes Anterior"]) ?? 0),
      qtdVenda2MesesAnterior: Math.round(parseNumeroBr(r["Qtd Venda 2 Meses Anterior"]) ?? 0),
      qtdProjetadoMesAtual: Math.round(parseNumeroBr(r["Qtd Projetado Mes Atual"]) ?? 0),
      precoPolitica: parseNumeroBr(r["Preço Politica"] ?? r["Preco Politica"]),
      ean: String(r["EAN"] ?? "").replace(/\D/g, "") || null,
    });
  }
  return rows;
}

/* ─────────────── Indicadores — Pedidos por layout (codigoQuery 16, "qtd_pedido_layout") ─────────────── */

/**
 * Normaliza um carimbo de data/hora ("YYYY-MM-DD HH:MM:SS.s" ou ISO) para ISO
 * "YYYY-MM-DDTHH:MM:SS" (comparável e parseável no front). Cai pra data-only se não bater.
 */
function normalizaDataHoraIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}`;
  return normalizaDataIso(s);
}

/**
 * Linha normalizada da consulta "qtd_pedido_layout" — foto do DIA dos pedidos agregados por
 * rede/cliente (campo "Layout") dentro de cada estado. Sem parâmetros. Volume pequeno (poucas
 * dezenas de linhas). `dtHora` é o horário do último pedido daquela rede (varia por linha).
 */
export type PedidoPorLayoutRow = {
  /** UF do estabelecimento ("SC" | "RS"). */
  estado: string;
  /** Rede/cliente (API: "Layout", ex.: "ALFA"). */
  layout: string;
  /** Quantidade de pedidos (API: "Qt_Ped"). */
  qtdPedidos: number;
  /** Valor total dos pedidos em R$ (API: "Vl_pedido"). */
  valorPedido: number;
  /** Horário do último pedido da rede, ISO "YYYY-MM-DDTHH:MM:SS" (API: "DT_HORA"). */
  dtHora: string | null;
};

/** Executa a query "qtd_pedido_layout" (pedidos do dia por rede). Reutilizável por qualquer módulo. */
export async function fetchPedidosPorLayout(): Promise<PedidoPorLayoutRow[]> {
  const dados = await executarQuery("qtd_pedido_layout");
  const rows: PedidoPorLayoutRow[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const layout = String(r["Layout"] ?? "").trim();
    const estado = String(r["estado"] ?? r["Estado"] ?? "").trim().toUpperCase();
    if (!layout || !estado) continue; // descarta linhas sem rede/UF
    rows.push({
      estado,
      layout,
      qtdPedidos: Math.round(parseNumeroBr(r["Qt_Ped"]) ?? 0),
      valorPedido: parseNumeroBr(r["Vl_pedido"] ?? r["VALOR"]) ?? 0,
      dtHora: normalizaDataHoraIso(r["DT_HORA"]),
    });
  }
  return rows;
}

/**
 * Executa a query "qtd_pedido_cortado_layout" (codigoQuery 1016) — pedidos CORTADOS do dia
 * por layout. Mesma forma normalizada da `fetchPedidosPorLayout`, mas a origem usa outro casing
 * (`VALOR` / `Estado`) — tratado aqui de forma tolerante.
 */
export async function fetchPedidosCortadosPorLayout(): Promise<PedidoPorLayoutRow[]> {
  const dados = await executarQuery("qtd_pedido_cortado_layout");
  const rows: PedidoPorLayoutRow[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const layout = String(r["Layout"] ?? "").trim();
    const estado = String(r["Estado"] ?? r["estado"] ?? "").trim().toUpperCase();
    if (!layout || !estado) continue;
    rows.push({
      estado,
      layout,
      qtdPedidos: Math.round(parseNumeroBr(r["Qt_Ped"]) ?? 0),
      valorPedido: parseNumeroBr(r["VALOR"] ?? r["Vl_pedido"]) ?? 0,
      dtHora: normalizaDataHoraIso(r["DT_HORA"]),
    });
  }
  return rows;
}

/** Uma linha de total de pedidos do dia por layout (sem valor/hora). */
export type QtdPedidoDiaRow = { estado: string; layout: string; qtd: number };

/**
 * Executa a query "qtd_pedido_dia" (codigoQuery 1018) — TOTAL de pedidos do dia por layout
 * (todos os status), agregado por (estado, layout). Alimenta a coluna "Pedidos" do painel
 * (o total do dia), enquanto aceitos/cortados vêm das queries 16/1016.
 */
export async function fetchQtdPedidoDia(): Promise<QtdPedidoDiaRow[]> {
  const dados = await executarQuery("qtd_pedido_dia");
  const rows: QtdPedidoDiaRow[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const layout = String(r["Layout"] ?? "").trim();
    const estado = String(r["Estado"] ?? r["estado"] ?? "").trim().toUpperCase();
    if (!layout || !estado) continue;
    rows.push({ estado, layout, qtd: Math.round(parseNumeroBr(r["Qt_Ped"]) ?? 0) });
  }
  return rows;
}

/** Uma linha de cliente↔grupo de associativismo (1 grupo por cliente). */
export type GrupoClienteRow = { cnpj: string; codGrupo: number; desGrupo: string };

/**
 * Executa a query "grupo_clientes_cnpj" (codigoQuery 1019) — clientes de associativismo por CNPJ,
 * cada um no seu grupo (`Des_GrpCli`/`Cod_GrpCli`/`Cgc_Cpf`). É a base da conciliação do submódulo
 * Comercial → Associativismo. CNPJ normalizado (só dígitos, preserva zeros à esquerda).
 */
export async function fetchGrupoClientesCnpj(): Promise<GrupoClienteRow[]> {
  const dados = await executarQuery("grupo_clientes_cnpj");
  const rows: GrupoClienteRow[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const cnpj = String(r["Cgc_Cpf"] ?? "").replace(/\D/g, "");
    const codGrupo = Math.round(parseNumeroBr(r["Cod_GrpCli"]) ?? 0);
    const desGrupo = String(r["Des_GrpCli"] ?? "").trim();
    if (!cnpj || !codGrupo) continue;
    rows.push({ cnpj, codGrupo, desGrupo });
  }
  return rows;
}

/* ───────────────────── Pescador — Triagem / MC (codigoQuery 15, chave "pescador_triagem") ───────────────────── */

/** Uma posição da janela móvel de 15 dias úteis. */
export type JanelaDia = { data: string | null; venda: number };

/**
 * Parâmetros da MC (Margem de Contribuição) enviados à consulta `pescador_triagem`.
 * São a "premissa" do cálculo — defaults definidos pela área; ficam no config do módulo.
 * Os `var*` vão como FRAÇÃO (ex.: "0.04" = 4%).
 */
export type PescadorMCParams = {
  empresa: string;
  idPolCom: string;
  regiaoTributaria: string;
  varFrete: string;
  varPerdasVencidos: string;
  varContratos: string;
  varInvestEmp: string;
  varAssociativismo: string;
  /**
   * Comissão (fração, ex.: "0.04"). **Vazio = a comissão de CADA produto**, da tabela do vendedor
   * da política (`Per_ComNor` × redução da política) — a consulta faz `NULLIF(:varComissao, )`.
   * Medido em set/2026: vazio dá 6% em 2.800 produtos, 4% em 947, 2% em 135…; "0.04" dá 4% em todos.
   */
  varComissao: string;
};

/**
 * Linha normalizada da consulta de Triagem/MC do Pescador (chave "pescador_triagem", codigoQuery 15).
 * Superset da antiga `pescador`/9: traz a **MC** (R$ e %), o **Giro_Estoque** e os
 * **percentuais efetivos** de cada componente (sobre o Preço Líquido) — que permitem
 * recalcular a MC ao vivo quando o operador edita o Pç unitário ou as premissas.
 */
export type PescadorTriagemRow = {
  estabelecimento: string;
  ean: string;
  codInterno: string;
  descricao: string;
  /** Fabricante (fantasia, API "fantasia"). Mantido no dado; a coluna do painel usa fornecedor. */
  fabricante: string | null;
  /** Fornecedor (API "fornecedor" = fantasia do fornecedor; fallback p/ fabricante quando vazio). */
  fornecedor: string | null;
  politica: string;
  idPolCom: number | null;
  estoqueSc: number;
  curvaAbc: string | null;
  precoUnitario: number | null;
  precoPraticado: number | null;
  margem: number | null;
  markup: number | null;
  /** Custo da última compra c/ IPI. A `pescador_triagem` não retorna direto → derivado de preço/markup. */
  valorUltimaCompraIpi: number | null;
  /** MC em R$/unidade (API: "MC"). */
  mc: number | null;
  /** MC em % do preço líquido (API: "Perc_MC" × 100). */
  percMc: number | null;
  /** Giro de estoque (API: "Giro_Estoque"). Preenche a coluna Giro. */
  giroEstoque: number | null;
  /** Custo médio comercial em R$ (API: "Vlr_CustoMedio") — abatido integral na MC. */
  vlrCustoMedio: number | null;
  /** Percentuais efetivos sobre o preço líquido (já em %, ex.: ICMS = 12). */
  percIcms: number | null;
  percPis: number | null;
  percCofins: number | null;
  percComissao: number | null;
  percFrete: number | null;
  percInvestEmp: number | null;
  percAssociativismo: number | null;
  percPerdasVencidos: number | null;
  percContratos: number | null;
  /** Repasse: informativo (reduz a base na consulta; NÃO é abatido direto da MC). */
  percRepasse: number | null;
  qtdVendidaMes: number;
  qtdVendidaMesAnterior: number;
  acompanhamento: string | null;
  /** D1..D15 (índice 0 = D1). */
  janela: JanelaDia[];
  codLote: string | null;
  loteEstoque: number;
  loteVencimento: string | null;
  statusValidadeLote: string | null;
  embalagem: string | null;
};

// Helpers de parse para a resposta do Pescador (números JSON / strings ISO).
function pNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s || s.toUpperCase() === "NULL") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function pInt(v: unknown): number | null {
  const n = pNum(v);
  return n === null ? null : Math.trunc(n);
}
function pStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" || s.toUpperCase() === "NULL" ? null : s;
}
function pDate(v: unknown): string | null {
  const s = pStr(v);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

/**
 * Normaliza o status de venda que vem PRONTO da API (coluna "Caiu/ Subiu venda") para os
 * rótulos que a UI usa. A regra (inclusive excluir o dia corrente) é da consulta `pescador_triagem`
 * — aqui só padronizamos o texto (a API manda em caixa alta / sem acento).
 */
function normAcompanhamento(v: unknown): string | null {
  const s = pStr(v);
  if (!s) return null;
  if (/subiu/i.test(s)) return "Subiu";
  if (/caiu/i.test(s)) return "Caiu";
  if (/est[aá]vel/i.test(s)) return "Estável";
  if (/sem\s*movimento/i.test(s)) return "Sem movimento";
  if (/sem\s*venda/i.test(s)) return "Sem venda";
  return s;
}

/**
 * Executa a consulta de Triagem/MC do Pescador (`codigoQuery 15`, chave `pescador_triagem`).
 * Superset da antiga (9): além da Triagem, traz a MC e os percentuais que a alimentam.
 * A região/cliente está implícita na query; filtra-se pelas políticas (idPolCom) e recebe
 * os parâmetros da MC (frete, perdas, contratos, etc.).
 */
export async function fetchPescadorTriagem(params: PescadorMCParams): Promise<PescadorTriagemRow[]> {
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: 15,
    chave: "pescador_triagem",
    parametros: {
      empresa: params.empresa,
      idPolCom: params.idPolCom,
      regiaoTributaria: params.regiaoTributaria,
      varFrete: params.varFrete,
      varPerdasVencidos: params.varPerdasVencidos,
      varContratos: params.varContratos,
      varInvestEmp: params.varInvestEmp,
      varAssociativismo: params.varAssociativismo,
      varComissao: params.varComissao,
    },
  });
  const dados = Array.isArray(resp?.dados) ? resp.dados : [];

  const rows: PescadorTriagemRow[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);

    const ean = pStr(r["Cod_EAN"]);
    const politica = pStr(r["cod_polcom"]);
    if (!ean || !politica) continue; // chave natural (ean, política)

    const janela: JanelaDia[] = [];
    for (let d = 1; d <= 15; d++) {
      const k = String(d).padStart(2, "0");
      janela.push({ data: pDate(r[`Data_DU_${k}`]), venda: pInt(r[`Venda_DU_${k}`]) ?? 0 });
    }

    const precoPraticado = pNum(r["Preco Final"]);
    const markup = pNum(r["Markup"]);
    const percMcFrac = pNum(r["Perc_MC"]); // vem como fração (0.158413) → guardamos em %
    const qtdMes = pInt(r["Qtd_Vendida_Mes_Atual"]) ?? 0;
    const qtdMesAnt = pInt(r["Qtd_Vendida_Mes_Anterior"]) ?? 0;

    rows.push({
      estabelecimento: pStr(r["Estado_CliPag"]) ?? "SC",
      ean,
      codInterno: pStr(r["codigo"]) ?? "",
      descricao: pStr(r["descricao"]) ?? "",
      fabricante: pStr(r["fantasia"]),
      fornecedor: pStr(r["fornecedor"]) ?? pStr(r["fantasia"]),
      politica,
      idPolCom: pInt(r["id_polcom"]),
      estoqueSc: pInt(r["Estoque_Disponivel"]) ?? 0,
      curvaAbc: pStr(r["Curva_ABC"]),
      precoUnitario: pNum(r["Preco Liquido"]),
      precoPraticado,
      margem: pNum(r["Margem"]),
      markup,
      valorUltimaCompraIpi: pNum(r["ValorUltimaCompraComIPI"]), // legado (não vem na 15); o custo agora é Vlr_CustoMedio

      mc: pNum(r["MC"]),
      percMc: percMcFrac == null ? null : percMcFrac * 100,
      giroEstoque: pNum(r["Giro_Estoque"]),
      vlrCustoMedio: pNum(r["Vlr_CustoMedio"]),
      percIcms: pNum(r["Perc_ICMS_Aplicado"]),
      percPis: pNum(r["Perc_PIS_Aplicado"]),
      percCofins: pNum(r["Perc_COFINS_Aplicado"]),
      percComissao: pNum(r["Perc_Comissao_Aplicada"]),
      percFrete: pNum(r["Perc_Frete_Aplicado"]),
      percInvestEmp: pNum(r["Perc_Investimento_Empresa_Aplicado"]),
      percAssociativismo: pNum(r["Perc_Associativismo_Aplicado"]),
      percPerdasVencidos: pNum(r["Perc_Perdas_Vencidos_Aplicado"]),
      percContratos: pNum(r["Perc_Contratos_Aplicado"]),
      percRepasse: pNum(r["Perc_Repasse_Aplicado"]),
      qtdVendidaMes: qtdMes,
      qtdVendidaMesAnterior: qtdMesAnt,
      acompanhamento: normAcompanhamento(r["Caiu/ Subiu venda"]),
      janela,
      codLote: pStr(r["Cod_Lote_Venc_Proximo"]),
      loteEstoque: pInt(r["Qtd_Lote_Venc_Proximo"]) ?? 0,
      loteVencimento: pDate(r["Data_Venc_Proximo"]),
      statusValidadeLote: pStr(r["Status_Validade_Lote_Proximo"]),
      embalagem: pStr(r["Embalagem"]),
    });
  }
  return rows;
}

/* ───────────────────── Pescador — Pedidos (codigoQuery 1038, chave "pescador_pedidos") ───────────────────── */

/**
 * Pedidos eletrônicos × itens da rede, pela data de LEITURA do pedido (`Dat_LeiPed`), num intervalo
 * fechado de dias. Uma linha por item, com o cabeçalho do pedido repetido.
 *
 * Contrato dos valores (definido com a área em set/2026):
 *   - `PRECO_UNITARIO_PEDIDO` = preço LÍQUIDO (bruto × (1 − desconto da política), 2 casas);
 *   - `VALOR_TOTAL_ITEM_PEDIDO` = solicitado × líquido · `VALOR_ATENDIDO_ITEM` = atendido × líquido;
 *   - `VALOR_TOTAL_PEDIDO` = soma do solicitado líquido de todos os itens do pedido (mesma base dos
 *     itens — no seed antigo era o atendido, e a tela misturava as duas bases);
 *   - `DESCONTO_PEDIDO_PERC` em % (12 = 12%), só informativo: o preço já vem com ele.
 *
 * As datas vão como `dd/mm/aaaa` (a consulta lê com `CONVERT(DATE, :data_ini, 103)`, independente
 * do idioma do servidor). Layout (22) e estabelecimento (1) da ALFA estão fixos na consulta —
 * para outra rede, viram parâmetros (ver docs/pescador-consultas-pedidos-historico.md).
 */
export async function fetchPescadorPedidos(params: {
  dataIni: DiaIso;
  dataFim: DiaIso;
  idPolCom: string;
}): Promise<PedidoApiLinha[]> {
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: 1038,
    chave: "pescador_pedidos",
    parametros: {
      data_ini: formatarDataBr(params.dataIni),
      data_fim: formatarDataBr(params.dataFim),
      idPolCom: params.idPolCom,
    },
  });
  const dados = Array.isArray(resp?.dados) ? resp.dados : [];

  const rows: PedidoApiLinha[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codInterno = pStr(r["COD_INTERNO"]);
    if (!codInterno) continue;
    rows.push({
      dataPedido: pDate(r["DATA_PEDIDO"]),
      cnpjCliente: pStr(r["CNPJ_CLIENTE"]),
      codigoPedidoCliente: pStr(r["CODIGO_PEDIDO_CLIENTE"]),
      numeroDesdobramento: pInt(r["NUMERO_DESDOBRAMENTO"]) ?? 0,
      /* "0" quando o pedido não virou venda (rejeitado) — não é chave, só exibição. */
      numeroPedidoVenda: pStr(r["NUMERO_PEDIDO_VENDA"]) ?? "0",
      valorTotalPedido: pNum(r["VALOR_TOTAL_PEDIDO"]),
      motivoRejeicaoPedido: pStr(r["MOTIVO_REJEICAO_PEDIDO"]),
      codInterno,
      ean: pStr(r["EAN"]),
      descricao: pStr(r["DESCRICAO"]),
      fabricante: pStr(r["FABRICANTE"]),
      politica: pStr(r["POLITICA"]),
      idPolCom: pInt(r["ID_POLCOM"]),
      qtdSolicitada: pInt(r["QTD_SOLICITADA"]) ?? 0,
      qtdAtendida: pInt(r["QTD_ATENDIDA"]) ?? 0,
      statusAtendimento: pStr(r["STATUS_ATENDIMENTO"]),
      motivoRejeicaoItem: pStr(r["MOTIVO_REJEICAO_ITEM"]),
      precoUnitarioPedido: pNum(r["PRECO_UNITARIO_PEDIDO"]),
      descontoPedidoPerc: pNum(r["DESCONTO_PEDIDO_PERC"]),
      valorTotalItemPedido: pNum(r["VALOR_TOTAL_ITEM_PEDIDO"]),
      valorAtendidoItem: pNum(r["VALOR_ATENDIDO_ITEM"]),
      numeroNota: pStr(r["NUMERO_NOTA"]),
      qtdFaturada: pInt(r["QTD_FATURADA"]) ?? 0,
    });
  }
  return rows;
}

/**
 * Itens das notas de VENDA faturadas da ALFA (`codigoQuery 1047`, chave `pescador_historico`): uma
 * linha por item de nota, com o preço praticado e a política gravada na nota no dia da venda — a
 * aba Histórico do Pescador. Mesmos parâmetros da 1038 (`data_ini`/`data_fim` em `dd/mm/aaaa`, pela
 * data de EMISSÃO, e `idPolCom`); estabelecimento 1 fixo na consulta.
 *
 * Contrato medido em out/2026 (23.448 itens em 15 dias, ~5 s): `PRECO_LIQUIDO` = `Vlr_LiqItem` ÷
 * quantidade (bate com bruto × (1 − desconto) em 100% das linhas), `PRECO_POLITICA_VENDA` bate com
 * ele em 99,5%, sem duplicidade em nota + série + sequência. Ver
 * docs/pescador-consultas-pedidos-historico.md.
 */
export async function fetchPescadorHistorico(params: {
  dataIni: DiaIso;
  dataFim: DiaIso;
  idPolCom: string;
}): Promise<HistoricoApiLinha[]> {
  const dados = await executarQuery("pescador_historico", {
    data_ini: formatarDataBr(params.dataIni),
    data_fim: formatarDataBr(params.dataFim),
    idPolCom: params.idPolCom,
  });
  const rows: HistoricoApiLinha[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codInterno = pStr(r["COD_INTERNO"]);
    const numeroNota = pStr(r["NUMERO_NOTA"]);
    const seqItem = pInt(r["SEQ_ITEM"]);
    if (!codInterno || !numeroNota || seqItem == null) continue;
    rows.push({
      estabelecimento: pStr(r["ESTABELECIMENTO"]) ?? "1",
      numeroNota,
      serieNota: pStr(r["SERIE_NOTA"]) ?? "",
      seqItem,
      dataEmissao: pDate(r["DATA_EMISSAO"]),
      /* 0 quando a nota não veio de pedido — não é número de pedido. */
      pedidoVenda: pStr(r["PEDIDO_VENDA"]) === "0" ? null : pStr(r["PEDIDO_VENDA"]),
      cnpjCliente: pStr(r["CNPJ_CLIENTE"]),
      codigoPedidoCliente: pStr(r["CODIGO_PEDIDO_CLIENTE"]),
      codInterno,
      ean: pStr(r["EAN"]),
      descricao: pStr(r["DESCRICAO"]),
      fabricante: pStr(r["FABRICANTE"]),
      politica: pStr(r["POLITICA"]),
      idPolCom: pInt(r["ID_POLCOM"]),
      embalagem: pStr(r["EMBALAGEM"]),
      codLote: pStr(r["COD_LOTE"]),
      /* Como o cadastro manda: data nenhuma é reinterpretada (decisão do negócio, out/2026). */
      loteVencimento: pDate(r["LOTE_VENCIMENTO"]),
      qtdFaturada: pInt(r["QTD_FATURADA"]) ?? 0,
      precoBruto: pNum(r["PRECO_BRUTO"]),
      descontoPerc: pNum(r["DESCONTO_PERC"]),
      precoLiquido: pNum(r["PRECO_LIQUIDO"]),
      valorStUnitario: pNum(r["VALOR_ST_UNITARIO"]),
      precoFinal: pNum(r["PRECO_FINAL"]),
      valorTotalItem: pNum(r["VALOR_TOTAL_ITEM"]),
      precoPoliticaVenda: pNum(r["PRECO_POLITICA_VENDA"]),
      descontoPoliticaPerc: pNum(r["DESCONTO_POLITICA_PERC"]),
      precoPoliticaHoje: pNum(r["PRECO_POLITICA_HOJE"]),
    });
  }
  return rows;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Solicitantes (Formação de Preço) — uma consulta por região
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * **De qual cadastro do ERP cada região da Formação de Preço lê**: solicitantes, clientes, contas
 * correntes e o estabelecimento do catálogo (estoque).
 *
 * O **PR lê o de SC** (out/2026, definição do negócio): o estabelecimento 1 já engloba PR e MS, e o
 * ERP não tem cadastro próprio do PR. Só o CÁLCULO é do PR (`calc_precificacao_pr`, 1039 — ver
 * `CALCULO_QUERY`). Ponto único dessa equivalência: quando o PR ganhar cadastro próprio, é trocar
 * a entrada aqui e acrescentar as consultas dele nos mapas abaixo.
 */
const CADASTRO_DA_UF: Record<Uf, "SC" | "RS"> = { SC: "SC", RS: "RS", PR: "SC" };

/**
 * Consulta de solicitantes por cadastro. São duas queries distintas (não é parâmetro):
 * SC → `solicitante_sc` (1021) · RS → `solicitante_rs` (1020), ambas sem parâmetros.
 */
const SOLICITANTE_QUERY = {
  SC: { codigoQuery: 1021, chave: "solicitante_sc" },
  RS: { codigoQuery: 1020, chave: "solicitante_rs" },
} as const;

/** Linha "código + nome" — formato das listas de apoio (solicitantes, contas correntes, …). */
export interface CodigoNomeRow {
  codigo: number;
  nome: string;
}

/**
 * Lê um campo tentando vários nomes candidatos, **ignorando maiúsculas/minúsculas**.
 * A API mistura convenções entre consultas (`Codigo`/`Solicitante` numa, `codigo`/`nome` noutra),
 * então casar sem depender da caixa evita quebra silenciosa quando uma query nova chega.
 */
function pCampo(linha: Record<string, unknown>, candidatos: string[]): unknown {
  for (const c of candidatos) {
    if (linha[c] != null) return linha[c];
    const achado = Object.keys(linha).find((k) => k.toLowerCase() === c.toLowerCase());
    if (achado && linha[achado] != null) return linha[achado];
  }
  return null;
}

/**
 * Normaliza uma resposta "código + nome": descarta linha **sem nome** (nunca por `codigo > 0` —
 * código 0 é válido no ERP), deduplica por código e ordena alfabeticamente em pt-BR.
 */
function normalizarCodigoNome(
  dados: unknown[],
  campos: { codigo: string[]; nome: string[] },
): CodigoNomeRow[] {
  const porCodigo = new Map<number, CodigoNomeRow>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const nome = pStr(pCampo(r, campos.nome));
    const codigo = pInt(pCampo(r, campos.codigo));
    if (!nome || codigo == null) continue;
    if (!porCodigo.has(codigo)) porCodigo.set(codigo, { codigo, nome });
  }
  return Array.from(porCodigo.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Solicitantes disponíveis para precificar na região (campos `Codigo` e `Solicitante`).
 *
 * ⚠️ **Código 0 é válido** (é a própria OpenDesk) — a linha é descartada pelo NOME ausente, nunca por
 * `codigo > 0`.
 *
 * Ordenação: a **própria OpenDesk (código 0) vem primeiro** — é a escolha mais frequente e não faria
 * sentido caçá-la no meio da lista; os demais seguem em ordem alfabética pt-BR.
 */
export async function fetchSolicitantes(uf: Uf): Promise<CodigoNomeRow[]> {
  const { codigoQuery, chave } = SOLICITANTE_QUERY[CADASTRO_DA_UF[uf]];
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery,
    chave,
    parametros: {},
  });
  const linhas = normalizarCodigoNome(Array.isArray(resp?.dados) ? resp.dados : [], {
    codigo: ["Codigo"],
    nome: ["Solicitante"],
  });
  return linhas.sort((a, b) => {
    // Código 0 = a própria OpenDesk: fixa no topo, nas duas regiões.
    if (a.codigo === 0 !== (b.codigo === 0)) return a.codigo === 0 ? -1 : 1;
    return a.nome.localeCompare(b.nome, "pt-BR");
  });
}

/**
 * Contas correntes (verbas) disponíveis na região.
 *
 * Diferente dos solicitantes, aqui é **uma consulta só** (`conta_corrente`, 1022) com a região como
 * **parâmetro** `estado`. Campos: `codigo` e `nome`.
 */
export async function fetchContasCorrentes(uf: Uf): Promise<CodigoNomeRow[]> {
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: 1022,
    chave: "conta_corrente",
    parametros: { estado: CADASTRO_DA_UF[uf] },
  });
  return normalizarCodigoNome(Array.isArray(resp?.dados) ? resp.dados : [], {
    codigo: ["codigo"],
    nome: ["nome"],
  });
}

/**
 * Consulta de CLIENTES por UF de origem — duas queries distintas (não é parâmetro):
 * SC → `cliente_sc` (1025) · RS → `cliente_rs` (1024), ambas sem parâmetros.
 */
const CLIENTE_QUERY = {
  SC: { codigoQuery: 1025, chave: "cliente_sc" },
  RS: { codigoQuery: 1024, chave: "cliente_rs" },
} as const;

/**
 * Cliente para o seletor do Precificador.
 *
 * A consulta devolve 6 campos (`Cnpj`, `Codigo`, `Razaosocial`, `cod_regiao`, `Cidade`, `Estado`).
 * Ficamos com três, e só dois chegam à tela:
 *  - `codigo` + `nome` → o que é gravado e **exibido** no dropdown;
 *  - `cnpj` → **nunca vai ao front**: existe só para o operador conseguir localizar o cliente
 *    digitando o CNPJ (o filtro roda no servidor).
 * Descartados: `Estado` (redundante — a query já é por UF), `Cidade` (não usada) e `cod_regiao`
 * (a regra tributária do cliente; se o negócio quiser derivar a regra a partir do cliente, é só
 * mapear aqui).
 */
export interface ClienteRow {
  codigo: number;
  nome: string;
  /** Só dígitos. Uso interno do servidor (busca) — não trafega para o cliente. */
  cnpj: string;
}

/** Só os dígitos (CNPJ chega ora mascarado, ora limpo — guardamos sempre limpo). */
const soDigitos = (v: unknown): string => String(v ?? "").replace(/\D/g, "");

/**
 * Clientes da região. ⚠️ Retorna **mais de 10 mil linhas** — quem chama deve tratar como base de
 * consulta (cache + filtro no servidor), nunca mandar a lista inteira para o navegador.
 */
export async function fetchClientes(uf: Uf): Promise<ClienteRow[]> {
  const { codigoQuery, chave } = CLIENTE_QUERY[CADASTRO_DA_UF[uf]];
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery,
    chave,
    parametros: {},
  });
  const dados = Array.isArray(resp?.dados) ? resp.dados : [];

  const porCodigo = new Map<number, ClienteRow>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const nome = pStr(pCampo(r, ["Razaosocial", "razao_social", "nome"]));
    const codigo = pInt(pCampo(r, ["Codigo"]));
    if (!nome || codigo == null) continue;
    if (!porCodigo.has(codigo)) {
      porCodigo.set(codigo, { codigo, nome, cnpj: soDigitos(pCampo(r, ["Cnpj", "cnpj"])) });
    }
  }
  return Array.from(porCodigo.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Catálogo de produtos do Precificador
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Consulta do catálogo — **uma por aplicação e região**, porque as regras da cotação são diferentes
 * das da precificação (mesmo painel, catálogos distintos). Ausência da combinação = consulta ainda
 * não publicada: quem chama trata como fonte indisponível, nunca como lista vazia.
 *
 * Publicada uma consulta nova, é acrescentar a entrada aqui — nada mais no fluxo muda.
 */
/**
 * Estabelecimento do ERP por região — **1 = SC, 2 = RS** (mesma convenção do Superestocados e do
 * Envio de Parcial). Fica aqui, na camada que fala com o ERP, para não haver um terceiro lugar
 * repetindo o número.
 */
export const COD_ESTABELECIMENTO: Record<"SC" | "RS", string> = { SC: "1", RS: "2" };

const PRODUTO_QUERY: Record<
  TipoAplicacao,
  Partial<Record<Uf, { codigoQuery: number; chave: string }>>
> = {
  /* A chave perdeu o sufixo `_sc` em set/2026: **é a mesma consulta para as duas regiões**, e quem
     as separa é o parâmetro `cod_estabe`. Medido chamando a API nos dois estabelecimentos: mesmos
     4.637 produtos, nenhum exclusivo de um lado, e os 14 campos de cadastro (descrição, EAN, NCM,
     fornecedor, tipo…) **idênticos produto a produto**. O catálogo é corporativo.
     ⚠️ O que o parâmetro comanda é o **estoque**, e só ele: `qt_estoque` difere em 3.988 dos 4.637
     (produto 4109 = 44 em SC × 61 em RS; 537250 = 397 × 0). Por isso ele continua sendo enviado —
     sem ele a aba do RS mostraria o estoque de SC em 86% das linhas, número errado em tela e sem
     nada que o denuncie. */
  precificacao: {
    SC: { codigoQuery: 1027, chave: "prod_precificacao" },
    RS: { codigoQuery: 1027, chave: "prod_precificacao" },
    /* O PR usa o estabelecimento de SC (`CADASTRO_DA_UF`): mesmo catálogo, mesmo estoque. */
    PR: { codigoQuery: 1027, chave: "prod_precificacao" },
  },
  // Cotação: nenhuma consulta publicada ainda.
  cotacao: {},
};

/** A consulta do catálogo existe para esta aplicação e região? */
export function temQueryProduto(tipo: TipoAplicacao, uf: Uf): boolean {
  return PRODUTO_QUERY[tipo][uf] != null;
}

/** Alguma aplicação tem catálogo nesta região? (usado antes de o operador escolher a aplicação) */
export function temAlgumaQueryProduto(uf: Uf): boolean {
  return (Object.keys(PRODUTO_QUERY) as TipoAplicacao[]).some((t) => temQueryProduto(t, uf));
}

/**
 * Catálogo de produtos da aplicação/região.
 *
 * Normaliza **todos** os campos que ela devolve: os cinco usados no cálculo e na seleção, mais a
 * ficha do produto (NCM, CEST, EAN, princípio, unidade, caixa fechada…), que alimenta o detalhe do
 * item. Este é o único ponto a mexer quando a consulta ganhar um campo novo.
 *
 * ⚠️ Custo e impostos **não vêm daqui**: saem de uma segunda consulta, ligada por `cdProduto`.
 * Enquanto ela não entra, esses campos ficam nulos e a tabela mostra "—".
 *
 * Pode devolver muitas linhas: quem chama deve tratar como base de consulta (cache + filtro no
 * servidor), como é feito com clientes.
 */
export async function fetchProdutosCatalogo(
  tipo: TipoAplicacao,
  uf: Uf,
): Promise<ProdutoCatalogo[]> {
  const q = PRODUTO_QUERY[tipo][uf];
  if (!q) return [];
  /* `cod_estabe` FILTRA o catálogo pelo estabelecimento da região — sem ele a consulta varre a base
     inteira e a etapa demora a abrir. É o parâmetro que amarra a aba (SC/RS) ao dado. */
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: q.codigoQuery,
    chave: q.chave,
    parametros: { cod_estabe: COD_ESTABELECIMENTO[CADASTRO_DA_UF[uf]] },
  });
  const dados = Array.isArray(resp?.dados) ? resp.dados : [];

  /* Dedupe por código: o catálogo pode repetir a mesma linha e um produto duplicado viraria duas
     linhas na tabela de precificação (com a mesma PK composta no banco). */
  const porCodigo = new Map<number, ProdutoCatalogo>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const cdProduto = pInt(pCampo(r, ["Cod_Produto", "cod_produto", "cd_produto"]));
    const descricao = pStr(pCampo(r, ["Descricao", "descricao"]));
    if (cdProduto == null || cdProduto <= 0 || !descricao) continue;
    if (porCodigo.has(cdProduto)) continue;
    porCodigo.set(cdProduto, {
      cdProduto,
      descricao,
      tipoProduto: pStr(pCampo(r, ["tipo", "Tipo"])) ?? "",
      fornecedor: pStr(pCampo(r, ["Fornecedor", "fornecedor"])) ?? "",
      subLinha: pStr(pCampo(r, ["SubLinha", "sub_linha", "sublinha"])) ?? "",
      codClaTri: pStr(pCampo(r, ["Cod_ClaTri", "cod_clatri", "ct"])) ?? "",
      qtEstoque: parseNumeroBr(pCampo(r, ["qt_estoque", "Qt_Estoque", "qtEstoque"])),
      descricaoGenerica: pStr(pCampo(r, ["Des_Generica"])) ?? "",
      descricaoComercial: pStr(pCampo(r, ["Des_Comercial"])) ?? "",
      principio: pStr(pCampo(r, ["Principio"])) ?? "",
      unidadeVenda: pStr(pCampo(r, ["Unidade_Venda"])) ?? "",
      caixaFechada: parseNumeroBr(pCampo(r, ["Caixa_Fechada"])),
      codigoBarra: pStr(pCampo(r, ["Cod_Barra"])) ?? "",
      dun14: pStr(pCampo(r, ["Dun14"])) ?? "",
      ncm: pStr(pCampo(r, ["Cod_NCM"])) ?? "",
      cest: pStr(pCampo(r, ["Cod_CEST"])) ?? "",
      // Vêm da 2ª consulta (cálculo) e da 3ª (curva), ligadas por cdProduto — ver acima.
      curva: null,
      pcCurva: null,
      qtVendida: null,
      pcRedIcms: null,
      prcVendaAtual: null,
      vlCusto: null,
      pcIcms: null,
      pcPisCofins: null,
      prcSugerido: null,
      mcSugerida: null,
      mkSugerido: null,
      vlIcms: null,
      vlSt: null,
      vlComSt: null,
      pcIcmsNominal: null,
      pcDiferimento: null,
      vlPmpf: null,
      pcMva: null,
      pcRecBaseIcmsSt: null,
      pcDebIcms: null,
    });
  }
  return Array.from(porCodigo.values());
}

/**
 * Consulta de **cálculo** (custo e impostos) do Precificador — a irmã da do catálogo, também uma
 * por aplicação e região. Precificação: SC = `calc_precificacao_sc` (1026), RS =
 * `calc_precificacao_rs` (1032).
 *
 * Diferente do catálogo, esta é **por produto** e depende dos **parâmetros** do registro: recebe
 * `cod_produto` e os percentuais `comissao`/`extra`/`frete` (+ `txst_extra` onde há ST), estes em
 * **fração** ("0.06" = 6%) enquanto o painel guarda o número inteiro (6). A conversão é feita aqui,
 * num lugar só. Não recebe `cod_estabe`: ver a nota no mapa abaixo.
 */
const CALCULO_QUERY: Record<
  TipoAplicacao,
  Partial<Record<Uf, { codigoQuery: number; chave: string }>>
> = {
  /* ⚠️ **Uma consulta POR REGIÃO, e aqui a hipótese do catálogo não vale**: as duas fixam o
     estabelecimento dentro do SQL (`Cod_Estabe = 1` em SC, `= 2` no RS) e a regra tributária junto
     (`cod_rt` 200 × 51), então `cod_estabe` deixou de ser parâmetro — mandá-lo não separa nada.
     São regras fiscais diferentes, não a mesma conta com outro filtro: o RS tem substituição
     tributária, uma taxa extra sobre o ST e uma base de PIS/COFINS própria.
     O **PR** (out/2026) tem a sua, `calc_precificacao_pr` (1039): mesmos parâmetros e mesmo formato
     de resposta da 1032 — por ora é uma cópia dela, com a regra do RS (ver `UFS_COM_ST`). */
  precificacao: {
    SC: { codigoQuery: 1026, chave: "calc_precificacao_sc" },
    RS: { codigoQuery: 1032, chave: "calc_precificacao_rs" },
    PR: { codigoQuery: 1039, chave: "calc_precificacao_pr" },
  },
  cotacao: {},
};

/**
 * A consulta daquela região entrega `pc_icms` **já efetivo** ou **nominal**?
 *
 * Medido nas duas (set/2026): a 1026 tem um `CASE` que reduz a alíquota quando há PIS/COFINS e
 * devolve a nominal quando não há — assimetria que `icmsEfetivo` absorve; a 1032 devolve `vr.pc_icms`
 * cru, sempre nominal, e aplica a redução dentro da conta da MC.
 *
 * Declarar isto aqui, ao lado da consulta, é o que impede a pergunta "qual ICMS é este?" de
 * reaparecer em cada ponto que lê o campo.
 */
const ICMS_RECEBIDO: Record<Uf, "assimetrico" | "nominal"> = {
  SC: "assimetrico",
  RS: "nominal",
  // 1039 = cópia da 1032 (out/2026): devolve a nominal. Se a do PR mudar de forma, é aqui.
  PR: "nominal",
};

export function temQueryCalculo(tipo: TipoAplicacao, uf: Uf): boolean {
  return CALCULO_QUERY[tipo][uf] != null;
}

/**
 * Custo e impostos de UM produto.
 *
 * A consulta devolve mais do que isto — `prc_venda`, `mc`, `prc_fabric17`, `prc_fabric195`,
 * `pc_piscofins`, `cod_cst`, `cod_rt`, `ct`, `Cod_ClaFis`. Ainda **não** normalizamos esses campos
 * porque o negócio não definiu se viram coluna (ou se `prc_venda`/`mc` chegam como sugestão nos
 * campos editáveis). Quando definir, é acrescentar aqui e em `ITEM_COLUNAS`.
 */
export interface CalculoProdutoRow {
  cdProduto: number;
  /** `vl_cmc` — custo médio comercial (chamava-se `vl_customedio` antes de set/2026). */
  vlCusto: number | null;
  /**
   * `pc_icms` — alíquota **efetivamente aplicada** ao produto, e é assim que o portal a usa em
   * todo lugar: dedução da MC, coluna ICMS % e ICMS R$.
   *
   * ⚠️ Chega aqui sempre **efetiva**, nas duas regiões: a borda (`icmsEfetivo`) normaliza o que
   * cada consulta manda — assimétrico na 1026 (SC), nominal na 1032 (RS) — conforme `ICMS_RECEBIDO`.
   * A nominal do RS fica guardada à parte, em `pcIcmsNominal`.
   */
  pcIcms: number | null;
  /** `pc_piscofins` — 0 ou 9,25 conforme o CST do produto. */
  pcPisCofins: number | null;
  /**
   * `pc_redicms` — **redução da base de cálculo** do ICMS, em percentual (29,41 = 29,41%).
   *
   * ⚠️ **Descritivo, NÃO entra na conta**: reduzir a base é algebricamente idêntico a reduzir a
   * alíquota — `(P − P·red)·icms ≡ P·(icms·(1−red))` — e a consulta já devolve `pc_icms` com a
   * redução embutida. Serve para a **memória do cálculo** explicar por que a alíquota é 8,47% e não
   * 12%: sem isso o operador vê um ICMS que não bate com a tabela do estado.
   */
  pcRedIcms: number | null;
  /** `prc_venda` — preço de venda registrado hoje no ERP. */
  prcVendaAtual: number | null;
  /** `prc_fabric17` — preço sugerido, base da MC e do markup devolvidos. */
  prcSugerido: number | null;
  /** `mc` e `mkp` calculados pela consulta para o preço sugerido. */
  mcSugerida: number | null;
  mkSugerido: number | null;
  /* ─── Só a 1032 (RS) devolve daqui para baixo; em SC ficam nulos ───────────────────────────
     São os insumos da substituição tributária. Precisam chegar ao ITEM porque o ST **depende do
     preço**: o operador edita a Pç. venda e o ST tem de ser refeito na tela. */
  /** `pc_icms` cru da 1032 — a alíquota NOMINAL (a efetiva sai dela em `icmsEfetivo`). */
  pcIcmsNominal: number | null;
  /** `pc_diferimento` (%) — reduz a alíquota; ver `icmsEfetivo` e `fracaoPisCofins`. */
  pcDiferimento: number | null;
  /** `vl_pmpf` — Preço Médio Ponderado Final; > 0 escolhe o ramo PMPF do ST. */
  vlPmpf: number | null;
  /** `pc_mva` — Margem de Valor Agregado (%), base presumida quando não há PMPF. */
  pcMva: number | null;
  /** `pc_recbaseicmssst` — redução da base do ICMS-ST (%). */
  pcRecBaseIcmsSt: number | null;
  /** `pc_debicms` — alíquota de débito do ICMS (%), usada no ramo PMPF. */
  pcDebIcms: number | null;
  /* ⚠️ `vl_st` e `vl_comst` da consulta **não são lidos de propósito**: o portal os DERIVA de
     `stDoPreco`/`vlComStDePreco`, porque o ST depende do preço e é refeito a cada edição. Copiar o
     valor da consulta faria a linha nascer com um número e passar a mostrar outro no primeiro
     toque — foi o bug do produto 8559 (set/2026), em que o ST exibido não fechava com a própria
     Pç. c/ ST ao lado. Quem garante que a derivação bate com a consulta são as réguas em
     `server/precificador.test.ts`. */
}

/**
 * **Alíquota EFETIVA do ICMS** — a que realmente incide, já com a redução de base aplicada.
 *
 * A 1026 aplica o ICMS sobre a **base reduzida** (`(P − P·red)·icms`), o que é o mesmo que aplicar
 * a alíquota reduzida sobre o preço cheio: `(P − P·red)·icms ≡ P·(icms·(1−red))`. Conferido no
 * produto 52634 (ICMS 25% · redução 52% · P 41,29): a consulta devolve `mc = 62,18`, e é o que a
 * conta pela base reduzida dá — pela alíquota cheia daria 49,18%.
 *
 * ⚠️ **Normaliza uma assimetria da consulta**: o `CASE` do `SELECT` devolve `pc_icms` **já reduzido**
 * quando há PIS/COFINS, e a **nominal** quando não há — mas a MC aplica a redução nos dois ramos.
 * Sem esta normalização, produto sem PIS/COFINS e com redução ficava com a MC menor na tela do que
 * na consulta (13 p.p. no 52634). Daqui para dentro do sistema, `pcIcms` é **sempre a efetiva**:
 * dedução, coluna ICMS %, ICMS R$ e memória leem a mesma coisa.
 *
 * ✅ O **RS** (1032) é o caso limpo que a nota acima previa: ele devolve a nominal sempre, e a
 * normalização vira a multiplicação direta, sem o `if` do PIS/COFINS. É por isso que a forma da
 * consulta é declarada em `ICMS_RECEBIDO` em vez de inferida aqui — a função aplica a regra, não
 * adivinha qual delas vale.
 */
function icmsEfetivo(
  forma: "assimetrico" | "nominal",
  bruto: number | null,
  reducao: number | null,
  pisCofins: number | null,
  diferimento: number | null,
): number | null {
  if (bruto == null) return null;
  const red = reducao ?? 0;
  /* **Diferimento** (onde há ST — RS e PR): reduz a alíquota antes de tudo, com ou sem PIS/COFINS. Até out/2026 a
     1032 o aplicava só no ramo `pc_piscofins > 0`; a versão de 07/10/2026 passou a aplicá-lo nos
     dois ramos (medido: 10 produtos com diferimento e sem PIS/COFINS, ex. 53294 → MC 59,01). */
  const fatorDif = forma === "nominal" ? 1 - (diferimento ?? 0) / 100 : 1;
  /* Assimétrico (SC): com PIS/COFINS o `SELECT` já reduziu — reduzir de novo aplicaria o desconto
     duas vezes. Nominal (RS): a consulta nunca reduz no `SELECT`, então sempre reduzimos aqui. */
  const fatorRed = red > 0 && !(forma === "assimetrico" && (pisCofins ?? 0) > 0) ? 1 - red / 100 : 1;
  return Math.round(bruto * fatorRed * fatorDif * 10000) / 10000;
}

/** Percentual do painel (6) → fração que a consulta espera ("0.0600"). */
const paraFracao = (pc: number | null | undefined): string => ((pc ?? 0) / 100).toFixed(4);

/**
 * Códigos por chamada. A consulta aceita lista (`"820,821,822"`), então a seleção inteira vai de
 * uma vez — uma chamada por produto deixava a etapa lenta com fornecedor grande.
 *
 * O teto existe mesmo assim: um POST com milhares de códigos pode estourar limite da API e
 * falharia **tudo de uma vez**. Com 250, a seleção típica (dezenas a poucas centenas) sai em UMA
 * chamada, e uma seleção enorme vira poucas chamadas paralelas.
 */
const CODIGOS_POR_CHAMADA = 250;

/** Chamadas em voo ao mesmo tempo: paraleliza sem virar enxurrada na API. */
const CONCORRENCIA = 4;

/**
 * Até onde dividir ao isolar um erro: **1**, ou seja, até o produto isolado.
 *
 * Não é exagero — há produtos que fazem a consulta falhar sozinhos ("Erro de divisão por zero"
 * quando o custo ou o preço de fábrica é 0). Parar em lotes de 25 faria UM produto ruim custar o
 * cálculo de outros 24, que apareceriam com "—" sem motivo. Como o resultado (inclusive a ausência)
 * fica em cache, a divisão acontece uma vez a cada 15 min, não a cada abertura da etapa.
 */
const MENOR_LOTE = 1;

/**
 * Cálculo dos produtos escolhidos, **em lote**.
 *
 * Devolve um **mapa por código** porque quem chama vai casar com o catálogo. Produto sem retorno
 * simplesmente não entra no mapa (a linha fica com "—" na tabela).
 *
 * Robustez: se um lote falha, ele é **dividido ao meio** e as metades são tentadas de novo, até
 * `MENOR_LOTE`. Assim um único código problemático (ou um payload grande demais) custa alguns
 * produtos sem cálculo, não a seleção inteira — e uma falha de rede passageira ainda ganha uma
 * segunda chance sem precisar de retry global.
 */
export async function fetchCalculoProdutos(
  tipo: TipoAplicacao,
  uf: Uf,
  codigos: number[],
  params: {
    pcComissao: number | null;
    pcExtra: number | null;
    pcFrete: number | null;
    /** `txst_extra` — só as consultas com ST aceitam (`UFS_COM_ST`); em SC não é enviado. */
    pcTxStExtra?: number | null;
  },
): Promise<Map<number, CalculoProdutoRow>> {
  const q = CALCULO_QUERY[tipo][uf];
  const mapa = new Map<number, CalculoProdutoRow>();
  if (!q || codigos.length === 0) return mapa;

  const comissao = paraFracao(params.pcComissao);
  const extra = paraFracao(params.pcExtra);
  const frete = paraFracao(params.pcFrete);
  const formaIcms = ICMS_RECEBIDO[uf];
  /* A taxa extra sobre o ST só existe onde há ST. Mandá-la a uma consulta que não a declara é
     parâmetro desconhecido — e a API responde 400, derrubando o lote inteiro. */
  const temTxSt = UFS_COM_ST.includes(uf);

  async function buscarLote(lote: number[]): Promise<void> {
    try {
      const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
        codigoQuery: q!.codigoQuery,
        chave: q!.chave,
        /* ⚠️ **Sem `cod_estabe`**: as duas consultas de cálculo fixam o estabelecimento no próprio
           SQL (1 em SC, 2 no RS), junto com a regra tributária. Quem separa a região aqui é a
           CHAVE, ao contrário do catálogo, onde o parâmetro continua sendo o que separa. */
        parametros: {
          cod_produto: lote.join(","),
          comissao,
          extra,
          frete,
          ...(temTxSt ? { txst_extra: paraFracao(params.pcTxStExtra) } : {}),
        },
      });
      for (const raw of Array.isArray(resp?.dados) ? resp.dados : []) {
        const r = stripBomKeys(raw as Record<string, unknown>);
        const cdProduto = pInt(pCampo(r, ["codigo", "Codigo", "cod_produto"]));
        if (cdProduto == null) continue;
        const bruto = parseNumeroBr(pCampo(r, ["pc_icms"]));
        const reducao = parseNumeroBr(pCampo(r, ["pc_redicms", "pc_redIcms"]));
        const pisCofins = parseNumeroBr(pCampo(r, ["pc_piscofins"]));
        const diferimento = parseNumeroBr(pCampo(r, ["pc_diferimento"]));
        mapa.set(cdProduto, {
          cdProduto,
          vlCusto: parseNumeroBr(pCampo(r, ["vl_cmc", "cmc", "vl_customedio"])),
          pcIcms: icmsEfetivo(formaIcms, bruto, reducao, pisCofins, diferimento),
          /* A nominal só é guardada onde a regra da região precisa dela (RS): em SC ela seria um
             campo a explicar sem ninguém para lê-lo. */
          pcIcmsNominal: formaIcms === "nominal" ? bruto : null,
          pcDiferimento: diferimento,
          pcPisCofins: pisCofins,
          pcRedIcms: reducao,
          prcVendaAtual: parseNumeroBr(pCampo(r, ["prc_venda"])),
          prcSugerido: parseNumeroBr(pCampo(r, ["prc_fabric17"])),
          mcSugerida: parseNumeroBr(pCampo(r, ["mc"])),
          mkSugerido: parseNumeroBr(pCampo(r, ["mkp"])),
          vlPmpf: parseNumeroBr(pCampo(r, ["vl_pmpf"])),
          pcMva: parseNumeroBr(pCampo(r, ["pc_mva"])),
          pcRecBaseIcmsSt: parseNumeroBr(pCampo(r, ["pc_recbaseicmssst"])),
          pcDebIcms: parseNumeroBr(pCampo(r, ["pc_debicms"])),
        });
      }
    } catch (err) {
      if (lote.length <= MENOR_LOTE) {
        console.warn(`[precificador] cálculo falhou para o produto ${lote[0]}:`, err);
        return;
      }
      const meio = Math.ceil(lote.length / 2);
      await buscarLote(lote.slice(0, meio));
      await buscarLote(lote.slice(meio));
    }
  }

  const lotes: number[][] = [];
  for (let i = 0; i < codigos.length; i += CODIGOS_POR_CHAMADA) {
    lotes.push(codigos.slice(i, i + CODIGOS_POR_CHAMADA));
  }

  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < lotes.length) await buscarLote(lotes[proximo++]);
  };
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, lotes.length) }, trabalhador));
  return mapa;
}

/* ─────────────── Curva ABC por produto (codigoQuery 1030, chave "curva_prod_venda") ────────── */

/**
 * Linha normalizada da curva ABC de venda (últimos 60 dias).
 *
 * ⚠️ A consulta **não tem parâmetro**: devolve a base inteira de uma vez, e **não é por
 * estabelecimento** — a curva é a mesma para SC e RS. Se um dia precisar ser regional, é
 * acrescentar `cod_estabe` aqui e na chave do cache em `precificadorFontes`.
 */
export interface CurvaProdutoRow {
  cdProduto: number;
  /** "A", "B" ou "C" — como a consulta classifica. */
  curva: string;
  /** Percentual acumulado do produto na curva (26.13 = 26,13%). */
  pcAcumulado: number | null;
  /** Quantidade vendida na janela da consulta. */
  qtVendida: number | null;
}

/**
 * Executa a consulta de curva ABC (`codigoQuery 1030`, chave `curva_prod_venda`).
 *
 * Devolve **tudo** o que a consulta tem; quem chama indexa por `cdProduto` e usa só os produtos
 * que interessam (ver `curvaPorProduto` em `server/precificadorFontes.ts`). Produto sem venda na
 * janela simplesmente não aparece no retorno — a coluna fica "—", que é a informação correta.
 */
export async function fetchCurvaProdutos(): Promise<CurvaProdutoRow[]> {
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: 1030,
    chave: "curva_prod_venda",
    parametros: {},
  });
  const dados = Array.isArray(resp?.dados) ? resp.dados : [];

  /* Dedupe por código, mantendo a PRIMEIRA ocorrência: a consulta vem ordenada pelo percentual
     acumulado, então a primeira é a linha de maior peso — se algum dia repetir um produto, é ela
     que representa a posição dele na curva. */
  const porCodigo = new Map<number, CurvaProdutoRow>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const cdProduto = pInt(pCampo(r, ["Cod_Produto", "cod_produto", "codigo"]));
    const curva = pStr(pCampo(r, ["CurvaABC", "curva_abc", "Curva_ABC"]));
    if (cdProduto == null || !curva) continue;
    if (porCodigo.has(cdProduto)) continue;
    porCodigo.set(cdProduto, {
      cdProduto,
      curva: curva.toUpperCase(),
      pcAcumulado: parseNumeroBr(pCampo(r, ["PercentualAcumulado", "percentual_acumulado"])),
      qtVendida: parseNumeroBr(pCampo(r, ["qtde", "Qtde", "quantidade"])),
    });
  }
  return Array.from(porCodigo.values());
}

/* ───── Relatórios → Vendas por Fabricante (1034 "fabricante" + 1036 "vw_venda") ───── */

/** Um fabricante do cadastro (consulta 1034). Medido: 138 linhas, ~1s, todos com `Fantasia`. */
export interface FabricanteRow {
  codigo: number;
  /** Nome fantasia — é o que a 1034 devolve, e o que a 1036 ecoa em `Nome_Fabricante`. */
  nome: string;
}

/**
 * Executa a consulta de fabricantes (`codigoQuery 1034`, chave `fabricante`), **sem parâmetros**.
 *
 * ⚠️ Aqui o eixo é mesmo o **fabricante (fantasia)**, e não o Fornecedor (razão social) que os
 * painéis de estoque usam por decisão da diretoria — o relatório é "vendas por fabricante" e a
 * própria consulta do ERP é por esse eixo. Não aplicar `canonizarMarca`/aliases: o de/para foi
 * construído sobre razão social e colapsaria códigos que aqui precisam ficar distintos.
 */
export async function fetchFabricantes(): Promise<FabricanteRow[]> {
  const dados = await executarQuery("fabricante", {});
  const porCodigo = new Map<number, FabricanteRow>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codigo = pInt(pCampo(r, ["codigo", "Codigo", "Cod_Fabricante"]));
    const nome = pStr(pCampo(r, ["Fantasia", "fantasia", "Nome_Fabricante", "nome"]));
    if (codigo == null || !nome) continue;
    if (!porCodigo.has(codigo)) porCodigo.set(codigo, { codigo, nome });
  }
  return Array.from(porCodigo.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Produtos com classe tributária FCIA POP (estabelecimento 1 — SC) **sem preço de referência da
 * Farmácia Popular** — consulta `produto_farmacia_popular` (1040), sem parâmetros. A consulta já
 * devolve só os inconsistentes: lista vazia = cadastro em dia. Os nomes das colunas são os aliases
 * do SQL (`[Cód. Produto]`, `[Origem Estab1]`…), lidos sem depender da caixa.
 */
export async function fetchProdutosFarmaciaPopularSemPreco(): Promise<ProdutoFiscal[]> {
  const dados = await executarQuery("produto_farmacia_popular", {});
  const porCodigo = new Map<number, ProdutoFiscal>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codigo = pInt(pCampo(r, ["Cód. Produto", "Cod. Produto", "Codigo"]));
    if (codigo == null) continue;
    /* Um produto só: o JOIN com CLTRI por CT nunca duplica hoje, mas um cadastro repetido do lado
       do ERP não pode virar duas linhas no painel e duas na contagem do WhatsApp. */
    if (porCodigo.has(codigo)) continue;
    porCodigo.set(codigo, {
      codigo,
      ean: pStr(pCampo(r, ["EAN", "Cod_EAN"])),
      produto: pStr(pCampo(r, ["Produto", "Descricao"])) ?? `Produto ${codigo}`,
      fabricante: pStr(pCampo(r, ["Fabricante", "Fantasia"])),
      ncm: pStr(pCampo(r, ["NCM", "Cod_ClaFis"])),
      cest: pStr(pCampo(r, ["CEST", "Cod_CEST"])),
      origem: pStr(pCampo(r, ["Origem Estab1", "Origem"])),
      ct: pStr(pCampo(r, ["CT", "Cod_ClaTri"])),
      descricaoCt: pStr(pCampo(r, ["Descrição CT", "Descricao CT", "Des_ClaTri"])),
      prcRefFcia: parseNumeroBr(pCampo(r, ["Prç Ref. FCIA POP", "Prc Ref. FCIA POP", "Prc_RefFpb"])),
    });
  }
  return Array.from(porCodigo.values()).sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR"));
}

/** Normaliza uma linha da `vw_venda` (1036) para o contrato de `shared/relatoriosVendas.ts`. */
function mapearVendaLinha(raw: unknown): VendaLinha {
  const r = stripBomKeys(raw as Record<string, unknown>);
  return {
    codPedido: pInt(pCampo(r, ["Cod_Pedido"])),
    codFabricante: pInt(pCampo(r, ["Cod_Fabricante"])),
    nomeFabricante: pStr(pCampo(r, ["Nome_Fabricante"])) ?? "",
    qtdProduto: parseNumeroBr(pCampo(r, ["Qtd_Produto"])) ?? 0,
    razaoSocial: pStr(pCampo(r, ["Razao_Social"])) ?? "",
    cidade: pStr(pCampo(r, ["Cidade"])) ?? "",
    estado: pStr(pCampo(r, ["Estado"])) ?? "",
    codCliente: pInt(pCampo(r, ["Cod_Cliente"])),
    serNota: pStr(pCampo(r, ["Ser_Nota"])) ?? "",
    codVendedor: pInt(pCampo(r, ["Cod_Vendedor"])),
    nomeVendedor: pStr(pCampo(r, ["Nome_Vendedor"])) ?? "",
    numNota: pInt(pCampo(r, ["Num_Nota"])),
    tipo: pStr(pCampo(r, ["Tipo"])) ?? "",
    codEstabe: pInt(pCampo(r, ["Cod_Estabe"])),
    datEmissao: pDate(pCampo(r, ["Dat_Emissao"])) ?? "",
    codProduto: pInt(pCampo(r, ["Cod_Produto"])),
    cnpj: pStr(pCampo(r, ["CNPJ"])) ?? "",
    descricaoProduto: pStr(pCampo(r, ["Descricao_Produto"])) ?? "",
    codLote: pStr(pCampo(r, ["Cod_Lote"])) ?? "",
    valorLiquido: parseNumeroBr(pCampo(r, ["Valor_Liquido"])) ?? 0,
  };
}

/** Fatia que a consulta recusou mesmo reduzida a um dia — o relatório segue sem ela, avisando. */
export interface FatiaFalha {
  de: string;
  ate: string;
  motivo: string;
}

export interface VendasFatiadas {
  /** Períodos que a consulta recusou mesmo sozinhos — o painel os declara em vez de escondê-los. */
  falhas: FatiaFalha[];
}

/**
 * Busca a venda (`codigoQuery 1036`, chave `vw_venda`) de uma janela, **em fatias**, e entrega cada
 * fatia ao consumidor por callback.
 *
 * ⚠️ **O callback existe para as linhas não se acumularem.** Medido em 18/09/2026: 12 meses × todos
 * os fabricantes projetam ~1,7 milhão de linhas (~880 MB) — devolver um array seria estourar a
 * memória do processo. Quem chama agrega a fatia e a descarta.
 *
 * **Fatia que falha é dividida ao meio**, recursivamente, até o dia isolado — mesma técnica do
 * `fetchCalculoProdutos`: a consulta devolve HTTP 500 por volume (7 dias × 138 fabricantes já
 * quebra), e sem isso um único dia pesado derrubaria o relatório inteiro. Só o que não passa nem
 * sozinho vira `falha`, e o painel diz qual período ficou de fora — relatório com buraco silencioso
 * é pior que relatório que não abre.
 */
export async function fetchVendasFabricante(
  params: {
    uf: "SC" | "RS";
    fabricantes: number[];
    /** Início e fim da janela, em ms. */
    de: number;
    ate: number;
    diasPorFatia?: number;
  },
  aoReceber: (linhas: VendaLinha[]) => void,
): Promise<VendasFatiadas> {
  const { uf, fabricantes, de, ate } = params;
  const falhas: FatiaFalha[] = [];
  if (!fabricantes.length) return { falhas };

  const listaFabricantes = fabricantes.join(",");
  const codEstabe = COD_ESTABELECIMENTO[uf];

  const buscar = async (fatia: { de: number; ate: number }): Promise<void> => {
    const dataIni = formatarDataBr(fatia.de);
    const dataFim = formatarDataBr(fatia.ate);
    try {
      const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
        codigoQuery: 1036,
        chave: "vw_venda",
        parametros: {
          cod_estabe: codEstabe,
          data_ini: dataIni,
          data_fim: dataFim,
          fabricante: listaFabricantes,
        },
      });
      const dados = Array.isArray(resp?.dados) ? resp.dados : [];
      aoReceber(dados.map(mapearVendaLinha));
    } catch (erro) {
      const umDiaSo = inicioDoDia(fatia.de) === inicioDoDia(fatia.ate);
      if (umDiaSo) {
        falhas.push({ de: dataIni, ate: dataFim, motivo: String((erro as Error)?.message ?? erro).slice(0, 200) });
        return;
      }
      /* Divide ao meio e tenta de novo: o erro é por VOLUME, então metade costuma passar. */
      const meio = inicioDoDia((fatia.de + fatia.ate) / 2);
      await buscar({ de: fatia.de, ate: fimDoDia(meio - 1) });
      await buscar({ de: meio, ate: fatia.ate });
    }
  };

  /* Sequencial de propósito: as fatias já são grandes (até ~10 MB cada) e o gargalo medido está no
     lado da consulta, não na rede. Paralelizar aqui aumentaria a chance do 500 por volume — que é
     exatamente o que o fatiamento existe para evitar. */
  for (const fatia of fatiarJanela(de, ate, params.diasPorFatia)) {
    await buscar(fatia);
  }
  return { falhas };
}

/* ───── Mapa de Compras (1041 "mapa_compras_produtos" + 1042 "mapa_compras_entradas") ───── */

const pNumero = (v: unknown): number => pNum(v) ?? 0;

/**
 * Catálogo do Mapa de Compras de um estabelecimento (`codigoQuery 1041`). Uma linha por produto
 * comprável (sem bloqueio de compra, com EAN), com venda mês a mês, estoque e o que está a caminho.
 *
 * Medido (out/2026): SC 4.230 linhas em ~4,5s, RS 4.108 em ~3,8s. Devolve o catálogo inteiro — o
 * parâmetro `cod_produto` não filtra — então quem chama guarda em cache e recorta por fornecedor.
 * Conferido contra a planilha que ela substitui: venda dos 6 meses, PF, PMC e caixa idênticos em
 * 4.228/4.228 produtos de SC; o fornecedor é o mesmo da planilha (maior código ligado ao
 * fabricante) em 4.227/4.228.
 */
export async function fetchMapaComprasProdutos(regiao: "SC" | "RS"): Promise<ProdutoMapa[]> {
  const dados = await executarQuery("mapa_compras_produtos", { cod_estabe: COD_ESTABELECIMENTO[regiao] });
  const porCodigo = new Map<number, ProdutoMapa>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codigo = pInt(r.codigo);
    if (codigo == null || porCodigo.has(codigo)) continue;
    porCodigo.set(codigo, {
      codigo,
      ean: String(r.ean ?? "").replace(/\D/g, ""),
      refFabricante: pStr(r.ref_fabricante) ?? "",
      descricao: pStr(r.descricao) ?? "",
      codFornecedor: pInt(r.cod_fornecedor),
      fornecedor: pStr(r.fornecedor) ?? "",
      fabricante: pStr(r.fabricante) ?? "",
      qtdCaixa: pNumero(r.qtd_caixa),
      precoFabrica: pNumero(r.preco_fabrica),
      pmc: pNumero(r.pmc),
      precoUltEntrada: pNumero(r.preco_ult_entrada),
      dataUltEntrada: pDate(r.data_ult_entrada),
      estoque: pNumero(r.estoque),
      pedidoCompra: pNumero(r.qtd_pedido_compra),
      emTransito: pNumero(r.qtd_em_transito),
      vendas: [
        pNumero(r.venda_m6), pNumero(r.venda_m5), pNumero(r.venda_m4),
        pNumero(r.venda_m3), pNumero(r.venda_m2), pNumero(r.venda_m1),
      ],
      vendaMesAtual: pNumero(r.venda_mes_atual),
      /* Lote de validade mais curta (out/2026). Contrato pedido à 1041: `lote`, `validade_lote` e
         `estoque_lote`, na convenção dela; os nomes da `dia_estoque` ("Lote", "Validade Lote",
         "Estoque Lote") também valem. Sem os campos (consulta antiga), ficam vazios e a coluna mostra
         "—" — o mapa não depende deles. */
      lote: pStr(pCampo(r, ["lote", "Lote"])) ?? "",
      validadeLote: pDate(pCampo(r, ["validade_lote", "Validade Lote"])),
      estoqueLote: pNum(pCampo(r, ["estoque_lote", "Estoque Lote"])),
    });
  }
  return Array.from(porCodigo.values());
}

/**
 * Notas de compra de UM produto nos últimos ~12 meses (`codigoQuery 1042`), da mais recente para
 * a mais antiga — o "Ctrl+Shift+E" da planilha. ⚠️ `cod_produto` aceita UM código: lista dá
 * "Sintaxe incorreta próxima a ','" (a consulta compara com `=`). ~0,8s por produto.
 */
export async function fetchMapaComprasEntradas(regiao: "SC" | "RS", codigo: number): Promise<EntradaMapa[]> {
  const dados = await executarQuery("mapa_compras_entradas", {
    cod_estabe: COD_ESTABELECIMENTO[regiao],
    cod_produto: String(codigo),
  });
  return dados
    .map((raw) => {
      const r = stripBomKeys(raw as Record<string, unknown>);
      return {
        dataEntrada: pDate(pCampo(r, ["Dat_Entrada", "dat_entrada"])),
        dataEmissao: pDate(pCampo(r, ["Dat_Emissao", "dat_emissao"])),
        nota: pStr(r.nota) ?? "",
        lote: pStr(r.lote) ?? "",
        quantidade: pNumero(r.quantidade),
        precoUnitario: pNumero(r.preco_unitario),
        descontoPerc: pNumero(r.desconto_perc),
        precoFabrica: pNumero(r.preco_fabrica),
      };
    })
    .sort((a, b) => (b.dataEntrada ?? "").localeCompare(a.dataEntrada ?? ""));
}

/* ───── Comercial → Pedidos Cortados (1043 "pedidos_cortados") ───── */

const STATUS_VALIDOS = new Set<StatusAtendimento>(["APROVADO", "PARCIAL", "REJEITADO TOTAL"]);

/**
 * Pedidos de UM cliente que tiveram alguma rejeição (parcial ou total), com todos os itens deles,
 * no período (`codigoQuery 1043`). Duas origens na mesma consulta: pedido eletrônico (data de
 * LEITURA pelo ERP) e CFV/palm layout ARTNEW (data do pedido).
 *
 * Parâmetros sempre texto: `cnpj` com 14 dígitos (com zero à esquerda) e datas `dd/mm/aaaa`, que a
 * consulta converte com `CONVERT(DATE, …, 103)`. Medido (out/2026): ~1,5s mesmo com 90 dias da
 * ALFA (226 linhas); CNPJ sem pedidos devolve lista vazia, não erro.
 */
export async function fetchPedidosCortados(params: { cnpj: string; dataIni: DiaIso; dataFim: DiaIso }): Promise<ItemPedido[]> {
  const dados = await executarQuery("pedidos_cortados", {
    cnpj: params.cnpj,
    data_ini: formatarDataBr(params.dataIni),
    data_fim: formatarDataBr(params.dataFim),
  });
  return lerItensPedidosCortados(dados, params.cnpj);
}

/**
 * Itens CORTADOS de todos os clientes no período (chave `pedidos_cortados_periodo`) — a 1043 sem o
 * filtro de CNPJ e só com itens não aprovados. Fonte do detalhamento por motivo em Pedidos por
 * Layout; por isso volta só o que teve corte (o volume fica pequeno mesmo em 30 dias).
 */
export async function fetchItensCortadosPeriodo(params: { dataIni: DiaIso; dataFim: DiaIso }): Promise<ItemPedido[]> {
  const dados = await executarQuery("pedidos_cortados_periodo", {
    data_ini: formatarDataBr(params.dataIni),
    data_fim: formatarDataBr(params.dataFim),
  });
  return lerItensPedidosCortados(dados, "");
}

/**
 * Pedidos com corte de TODOS os clientes nas políticas pedidas (chave
 * `pedidos_cortados_politica`) — a fonte do monitoramento por política. É a 1043 com o filtro de
 * CNPJ trocado por `idPolCom` (ids, "88371, 88372" — o mesmo parâmetro e o mesmo
 * `IN (:idPolCom)` da `pescador_pedidos`), as mesmas colunas e mais `ID_POLCOM_PEDIDO`: o id da
 * política do cabeçalho, que identifica o item rejeitado sem política (id 0). O pedido entra
 * inteiro quando qualquer item, ou o cabeçalho, é de uma das políticas.
 */
export async function fetchPedidosCortadosPorPolitica(params: {
  politicaIds: number[];
  dataIni: DiaIso;
  dataFim: DiaIso;
}): Promise<ItemPedido[]> {
  if (params.politicaIds.length === 0) return [];
  const dados = await executarQuery("pedidos_cortados_politica", {
    idPolCom: params.politicaIds.join(", "),
    data_ini: formatarDataBr(params.dataIni),
    data_fim: formatarDataBr(params.dataFim),
  });
  return lerItensPedidosCortados(dados, "");
}

export interface PoliticaComercial {
  id: number;
  codigo: string;
  descricao: string | null;
}

/**
 * Políticas comerciais do ERP (chave `politicas_comerciais`) — a lista de onde se
 * escolhe o que monitorar. Identificada pelo ID (`ID_POLCOM`); o código (`POLITICA`, o mesmo que a
 * 1043 mostra) e a descrição são o que o operador reconhece.
 */
export async function fetchPoliticasComerciais(): Promise<PoliticaComercial[]> {
  const dados = await executarQuery("politicas_comerciais", {});
  const vistas = new Map<number, PoliticaComercial>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const id = pInt(r.ID_POLCOM);
    if (id == null || id <= 0 || vistas.has(id)) continue;
    vistas.set(id, { id, codigo: pStr(r.POLITICA) ?? String(id), descricao: pStr(r.DESCRICAO) });
  }
  return Array.from(vistas.values()).sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
}

/** Linhas da 1043 e da consulta por política → itens. `cnpjPadrao` cobre a linha sem CNPJ na busca por cliente. */
function lerItensPedidosCortados(dados: unknown[], cnpjPadrao: string): ItemPedido[] {
  const itens: ItemPedido[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codProduto = pInt(r.COD_PRODUTO);
    const status = pStr(r.STATUS_ATENDIMENTO) as StatusAtendimento | null;
    if (codProduto == null || !status || !STATUS_VALIDOS.has(status)) continue;
    const estado = pStr(r.ESTADO);
    itens.push({
      dataPedido: pDate(r.DATA_PEDIDO),
      estado: estado === "SC" || estado === "RS" ? estado : "OUTRO",
      cnpj: (pStr(r.CNPJ_CLIENTE) ?? cnpjPadrao).replace(/\D/g, "").padStart(14, "0"),
      razaoSocial: pStr(r.RAZAO_SOCIAL) ?? "",
      grupoCliente: pStr(r.GRUPO_CLIENTE) ?? "",
      origem: pStr(r.ORIGEM) === "CFV" ? "CFV" : "ELETRONICO",
      layout: pStr(r.LAYOUT) ?? "",
      codigoPedidoCliente: pStr(r.CODIGO_PEDIDO_CLIENTE) ?? "",
      numeroDesdobramento: pInt(r.NUMERO_DESDOBRAMENTO) ?? 0,
      numeroPedidoVenda: pStr(r.NUMERO_PEDIDO_VENDA) ?? "0",
      motivoRejeicaoPedido: pStr(r.MOTIVO_REJEICAO_PEDIDO),
      codProduto,
      ean: pStr(r.EAN) ?? "",
      descricao: pStr(r.DESCRICAO) ?? "",
      fabricante: pStr(r.FABRICANTE) ?? "",
      /* Item que chegou sem política vem com 0 — é informação ("sem política"), não ausência. */
      idPolCom: pInt(r.ID_POLCOM),
      idPolComPedido: pInt(r.ID_POLCOM_PEDIDO),
      politica: pStr(r.POLITICA) ?? "",
      qtdSolicitada: pNumero(r.QTD_SOLICITADA),
      qtdAtendida: pNumero(r.QTD_ATENDIDA),
      qtdCortada: pNumero(r.QTD_CORTADA),
      statusAtendimento: status,
      motivoRejeicaoItem: pStr(r.MOTIVO_REJEICAO_ITEM),
      precoUnitario: pNumero(r.PRECO_UNITARIO),
      descontoPerc: pNumero(r.DESCONTO_PERC),
      valorSolicitado: pNumero(r.VALOR_SOLICITADO),
      valorAtendido: pNumero(r.VALOR_ATENDIDO),
      numeroNota: pStr(r.NUMERO_NOTA),
      qtdFaturada: pNumero(r.QTD_FATURADA),
    });
  }
  return itens;
}

/* ───── Relatórios — Estoque Disponível × Quarentena (codigoQuery 1048) ───── */

/**
 * Estoque disponível e em quarentena por produto, com custo e preço de venda **unitários** (o valor
 * total sai de `consolidarEstoque`, linha a linha).
 *
 * A 1048 **não recebe parâmetro** (`parametros: {}`, conforme o cadastro): devolve os DOIS
 * estabelecimentos numa chamada só, e cada linha diz de qual é. Por isso há uma carga única, e as
 * abas SC/RS/Unificado são recortes dela.
 *
 * ⚠️ Coluna obrigatória que não se acha (inclusive a de estabelecimento) ou valor de estabelecimento
 * não reconhecido vira ERRO com o que chegou — nunca quantidade zero nem linha descartada calada.
 * Ver `mapearColunas` em `shared/relatoriosEstoque.ts`.
 */
/**
 * **Quarentena ERP** (Relatórios) — consulta `produtos_quarentena_erp` (1062): os LOTES de
 * UMA zona do armazém de um estabelecimento (`cod_rua` = código da zona; a API recusa lista nele,
 * então quem quer várias chama uma vez por zona). Uma linha por (produto, lote, endereço) — medido em
 * 25/11/2026: 478 linhas de SC na rua 42, nenhuma repetida. Colunas: `Cod_Produt`, `Descricao`,
 * `Fantasia`, `Cod_Lote`, `Dat_Vencim` ("2027-10-31 00:00:00.0"), `Loc_Fis`, `Qtd_Saldo`,
 * `Qtd_EmbFec`, `Qtd_CxaFec`.
 *
 * Coluna obrigatória ausente (código ou saldo) vira ERRO com a lista recebida — nunca lista vazia,
 * que a tela leria como "rua sem nada em quarentena".
 */
export async function fetchQuarentenaERP(
  codEstab: number,
  codRua: number,
): Promise<Omit<LoteQuarentena, "zona" | "zonaNome">[]> {
  const dados = await executarQuery("produtos_quarentena_erp", {
    cod_estab: String(codEstab),
    cod_rua: String(codRua),
  });
  if (dados.length === 0) return [];
  const colunas = Object.keys(stripBomKeys(dados[0] as Record<string, unknown>));
  const faltando = ["Cod_Produt", "Qtd_Saldo"].filter((c) => !colunas.includes(c));
  if (faltando.length > 0) {
    throw new Error(
      `Consulta 1062: não encontrei as colunas ${faltando.join(", ")}. Colunas recebidas: ${colunas.join(", ")}.`,
    );
  }
  const lotes: Omit<LoteQuarentena, "zona" | "zonaNome">[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codigo = pInt(r.Cod_Produt);
    if (codigo == null) continue;
    lotes.push({
      codigo,
      produto: pStr(r.Descricao) ?? `Produto ${codigo}`,
      fabricante: pStr(r.Fantasia),
      lote: pStr(r.Cod_Lote),
      vencimento: paraDiaIso(r.Dat_Vencim),
      endereco: pStr(r.Loc_Fis),
      saldo: pNum(r.Qtd_Saldo) ?? 0,
      unPorCaixa: pNum(r.Qtd_EmbFec),
      caixas: pNum(r.Qtd_CxaFec),
    });
  }
  return lotes;
}

/**
 * **Zonas do armazém** — consulta 1063 (`zonas_armazem`). Vai o código e a chave: a query-api
 * do OpenDesk só resolve pela chave.
 * Medido em 25/11/2026: 101 zonas, de TODOS os estabelecimentos (SC 41, RS 25 e 35 no
 * estabelecimento 0) — o parâmetro `cod_estab` é ignorado, e o recorte por estabelecimento fica em
 * `zonasDoEstab`. Colunas: `Cod_Estabe`, `Cod_Zon`, `Des_Zon`, `Num_RuaIni`, `Num_RuaFim`, `Cod_Dep`…
 */
export async function fetchZonasArmazem(): Promise<ZonaArmazem[]> {
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: 1063,
    chave: "zonas_armazem",
    parametros: {},
  });
  const dados = (Array.isArray(resp?.dados) ? resp.dados : []) as Record<string, unknown>[];
  if (dados.length === 0) return [];
  const colunas = Object.keys(stripBomKeys(dados[0]));
  const faltando = ["Cod_Estabe", "Cod_Zon", "Des_Zon"].filter((c) => !colunas.includes(c));
  if (faltando.length > 0) {
    throw new Error(`Consulta 1063: não encontrei as colunas ${faltando.join(", ")}. Colunas recebidas: ${colunas.join(", ")}.`);
  }
  const zonas: ZonaArmazem[] = [];
  for (const raw of dados) {
    const r = stripBomKeys(raw);
    const estab = pInt(r.Cod_Estabe);
    const codigo = pInt(r.Cod_Zon);
    if (estab == null || codigo == null) continue;
    zonas.push({
      estab,
      codigo,
      descricao: pStr(r.Des_Zon) ?? `Zona ${codigo}`,
      ruaIni: pInt(r.Num_RuaIni),
      ruaFim: pInt(r.Num_RuaFim),
    });
  }
  return zonas;
}

export async function fetchEstoqueQuarentena(): Promise<LinhaEstoqueApi[]> {
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: 1048,
    chave: "estoque_disponivel_quarentena",
    parametros: {},
  });
  const dados = (Array.isArray(resp?.dados) ? resp.dados : []) as Record<string, unknown>[];
  if (dados.length === 0) return [];

  const colunas = Object.keys(dados[0]);
  const { mapa, faltando } = mapearColunas(colunas);
  if (faltando.length > 0) {
    throw new Error(
      `Consulta 1048: não encontrei as colunas ${faltando.join(", ")}. ` +
        `Colunas recebidas: ${colunas.join(", ")}. Ajuste CAMPOS_1048 em shared/relatoriosEstoque.ts.`,
    );
  }
  const { linhas, estabelecimentosDesconhecidos } = lerLinhasEstoque(dados, mapa);
  if (estabelecimentosDesconhecidos.length > 0) {
    throw new Error(
      `Consulta 1048: estabelecimento não reconhecido na coluna "${mapa.estabelecimento}": ` +
        `${estabelecimentosDesconhecidos.slice(0, 10).join(", ")}. Ajuste estabelecimentoDaApi em shared/relatoriosEstoque.ts.`,
    );
  }
  return linhas;
}

/* ───── Indicadores — Layouts Integração (codigoQuery 1051, chave "Layouts_integracao") ───── */

/**
 * Layouts de integração com última exportação e próximo acionamento — consulta pequena (37 linhas,
 * ~1s, medido em 28/10/2026), sem parâmetro. As regras de leitura e de situação moram em
 * `shared/layoutsIntegracao.ts`; coluna obrigatória que não se acha vira ERRO com o que chegou.
 */
export async function fetchLayoutsIntegracao(): Promise<LayoutIntegracao[]> {
  const resp = await erpApiPost<{ dados?: unknown }>("api/consulta/executar", {
    codigoQuery: 1051,
    chave: "Layouts_integracao",
    parametros: {},
  });
  const dados = (Array.isArray(resp?.dados) ? resp.dados : []) as Record<string, unknown>[];
  if (dados.length === 0) return [];
  /* Colunas de TODAS as linhas, não só da 1ª: a API OMITE o campo nulo, e a linha de um layout com a
     data zerada no ERP (reenvio da lista) chega sem `Dat_UltExpCad`/`Dat_ProxAcionamento`. Lendo só a
     1ª, um zerado no topo derrubava a tela inteira com "não encontrei as colunas" (27/11/2026). */
  const colunas = Array.from(new Set(dados.flatMap((l) => Object.keys(l))));
  const { mapa, faltando } = mapearColunas1051(colunas);
  if (faltando.length > 0) {
    throw new Error(
      `Consulta 1051: não encontrei as colunas ${faltando.join(", ")}. ` +
        `Colunas recebidas: ${colunas.join(", ")}. Ajuste CAMPOS_1051 em shared/layoutsIntegracao.ts.`,
    );
  }
  return lerLayouts(dados, mapa);
}

/* ───── Relatórios — Produtos ERP (codigoQuery 1064, chave "produto_erp") ───── */

/**
 * Cadastro de produtos do ERP, sem parâmetro (4.988 linhas, 54 colunas, ~3 s — medido em
 * 30/11/2026). `nomes` = código do fabricante → nome: a 1064 traz só o código. Regras de leitura em
 * `shared/produtosERP.ts`.
 */
export async function fetchProdutosERP(nomes: ReadonlyMap<number, string>): Promise<ProdutoERP[]> {
  const dados = await executarQuery("produto_erp", {});
  return lerProdutosERP(
    dados.map((raw) => stripBomKeys(raw as Record<string, unknown>)),
    nomes,
  );
}

/* ───── Portal do Cliente (codigoQuery 1052, chave "portal_cliente_cadastro") ───── */

/**
 * Cadastro de UM cliente pelo CNPJ, sobre o cadastro de clientes do ERP — a mesma view que o e-commerce usa
 * para validar o login de lá. A view só traz cliente ATIVO (testado em out/2026 com clientes
 * bloqueados), então "não veio" = não é cliente ativo. Parâmetro texto, 14 dígitos sem pontuação.
 *
 * Devolve só o que o acesso usa: licenças, alvarás, endereço e telefones ficaram fora da consulta
 * de propósito (dado que não é usado não sai do ERP). A leitura das colunas — que vêm com nomes
 * DIFERENTES da view, como `"CPF/CNPJ"` — mora em `lerCadastroCliente` (shared/portalCliente.ts).
 */
export async function fetchPortalClienteCadastro(cnpj: string): Promise<CadastroCliente | null> {
  const dados = await executarQuery("portal_cliente_cadastro", { cnpj });
  for (const bruta of dados as Record<string, unknown>[]) {
    const lido = lerCadastroCliente(stripBomKeys(bruta));
    if (lido && lido.cnpj === cnpj) return lido;
  }
  return null;
}

/**
 * Tudo o que o BOLETO em PDF imprime, de UM título (`portal_cliente_boleto`): o título a receber, o
 * agente de cobrança, o estabelecimento e o pagador (cadastro do cliente). A consulta
 * filtra pelo CNPJ também — título de outra loja volta vazio (conferido). A leitura mora em
 * `lerDadosBoleto` (shared/portalClienteBoleto.ts).
 */
export async function fetchPortalClienteBoleto(params: { cnpj: string; codDocumento: number }): Promise<DadosBoleto | null> {
  const dados = await executarQuery("portal_cliente_boleto", {
    cnpj: params.cnpj,
    cod_documento: String(params.codDocumento),
  });
  for (const bruta of dados as Record<string, unknown>[]) {
    const lido = lerDadosBoleto(stripBomKeys(bruta));
    /* Mesma segunda camada da 1052: linha de outro título ou de outro CNPJ não serve. */
    if (lido && lido.codDocumento === params.codDocumento && lido.pagador.cnpj === params.cnpj) return lido;
  }
  return null;
}

/**
 * Lojas PAGAS por um cliente pagador (`portal_cliente_lojas_pagador`, cadastro de clientes filtrado por
 * `Cod_CliPag`). Mesmas colunas da 1052, lidas pela mesma `lerCadastroCliente`; a limpeza (CNPJ
 * repetido, pessoa física, pagador diferente) fica em `lojasDoPagador`. Medido em nov/2026: o maior
 * grupo tem 1.220 lojas.
 */
export async function fetchPortalClienteLojasPagador(codPagador: number): Promise<CadastroCliente[]> {
  const dados = await executarQuery("portal_cliente_lojas_pagador", { cod_pagador: String(codPagador) });
  const lidas: CadastroCliente[] = [];
  for (const bruta of dados as Record<string, unknown>[]) {
    const lido = lerCadastroCliente(stripBomKeys(bruta));
    if (lido) lidas.push(lido);
  }
  return lojasDoPagador(lidas, codPagador);
}

/**
 * Títulos (contas a receber) de UM cliente: em aberto + os dos últimos 12 meses
 * (`portal_cliente_titulos`/1053, sobre os títulos a receber). Parâmetro `cnpj` com 14 dígitos; a consulta
 * filtra pelo CNPJ por conta própria — é a segunda camada atrás do `lojaProcedure`.
 */
export async function fetchPortalClienteTitulos(cnpj: string): Promise<Titulo[]> {
  const dados = await executarQuery("portal_cliente_titulos", { cnpj });
  return (dados as Record<string, unknown>[])
    .map((l) => lerTitulo(stripBomKeys(l)))
    .filter((t): t is Titulo => t !== null);
}

/**
 * Notas de saída de UM cliente no período, dizendo se há XML guardado
 * (`portal_cliente_notas`/1054). Datas `dd/mm/aaaa`, como a 1043.
 */
export async function fetchPortalClienteNotas(params: { cnpj: string; de: DiaIso; ate: DiaIso }): Promise<Nota[]> {
  const dados = await executarQuery("portal_cliente_notas", {
    cnpj: params.cnpj,
    data_ini: formatarDataBr(params.de),
    data_fim: formatarDataBr(params.ate),
  });
  return (dados as Record<string, unknown>[])
    .map((l) => lerNota(stripBomKeys(l)))
    .filter((n): n is Nota => n !== null);
}

/**
 * XML autorizado de UMA nota (`portal_cliente_xml`/1055), com a situação dela no ERP. A consulta só
 * devolve o arquivo quando a nota é do CNPJ informado (conferido em out/2026: com outro CNPJ, nenhuma
 * linha) — `null` nesse caso, e também quando a nota não tem XML guardado. `status` é `null` quando a
 * consulta não traz a coluna (versão anterior a nov/2026), e quem decide trata isso como "não entrega".
 */
export async function fetchPortalClienteXml(params: {
  cnpj: string;
  chave: string;
}): Promise<{ xml: string; status: string | null } | null> {
  const dados = await executarQuery("portal_cliente_xml", { cnpj: params.cnpj, chave: params.chave });
  for (const bruta of dados as Record<string, unknown>[]) {
    const linha = stripBomKeys(bruta);
    const xml = typeof linha.Xml === "string" ? linha.Xml : null;
    if (xml && String(linha.Chv_Nfe ?? "").trim() === params.chave) {
      const status = typeof linha.Status === "string" ? linha.Status.trim().toUpperCase() : null;
      return { xml, status: status || null };
    }
  }
  return null;
}

/**
 * Produtos ATIVOS com o que a **Classificação de Fornecedores** precisa — consulta
 * `fornecedores_classificacao`, sem parâmetro (SQL em docs/fornecedores-classificacao-handoff.md).
 * Uma linha por produto: código do fabricante (a chave da classificação), razão social do
 * fornecedor ligada a ele, categoria que o ERP diz hoje, NCM, classe tributária e a venda de 90
 * dias (só para ordenar a curadoria pelo que pesa no repasse). ~4.500 linhas, ~6 s no ERP — quem
 * chama mantém cache.
 */
export async function fetchProdutosClassificacao(): Promise<ProdutoErp[]> {
  const dados = await executarQuery("fornecedores_classificacao", {});
  const porCodigo = new Map<number, ProdutoErp>();
  for (const raw of dados) {
    const r = stripBomKeys(raw as Record<string, unknown>);
    const codigo = pInt(pCampo(r, ["Cod_Produto", "cod_produto"]));
    if (codigo == null || codigo <= 0 || porCodigo.has(codigo)) continue;
    porCodigo.set(codigo, {
      codigo,
      descricao: pStr(pCampo(r, ["Descricao", "descricao"])) ?? `Produto ${codigo}`,
      codFabricante: pInt(pCampo(r, ["Cod_Fabricante"])),
      fabricante: pStr(pCampo(r, ["Fabricante", "Fantasia"])) ?? "",
      fornecedor: pStr(pCampo(r, ["Fornecedor", "Razao_Social"])) ?? "",
      categoriaErp: pStr(pCampo(r, ["Categoria_ERP", "Categoria"])) ?? "",
      ncm: pStr(pCampo(r, ["NCM", "Cod_ClaFis"])) ?? "",
      claTri: pStr(pCampo(r, ["ClaTri", "Des_ClaTri"])) ?? "",
      venda90d: parseNumeroBr(pCampo(r, ["Venda_90d"])) ?? 0,
    });
  }
  return Array.from(porCodigo.values());
}

// ─── Repasses: compras e devoluções da apuração ──────────────────────────────

/**
 * Itens de nota de venda faturada de UM CNPJ (`repasses_compras`, SQL em
 * docs/repasses-consulta-compras.md). A consulta já lê 45 dias de folga para cada lado da emissão —
 * quem filtra o mês é `montarItens`, e a folga serve para achar a venda de origem das devoluções.
 * Conferida em 13/11/2026 contra o Qlik: 204/204 linhas da Dalila em out/2026.
 */
export async function fetchRepassesCompras(params: { cnpj: string; de: DiaIso; ate: DiaIso }): Promise<CompraErp[]> {
  const dados = await executarQuery("repasses_compras", {
    cnpj: params.cnpj,
    data_ini: formatarDataBr(params.de),
    data_fim: formatarDataBr(params.ate),
  });
  return (dados as Record<string, unknown>[])
    .map((l) => lerCompra(stripBomKeys(l), params.cnpj))
    .filter((c): c is CompraErp => c !== null);
}

/** Itens de nota de devolução de cliente de UM CNPJ, pela data de ENTRADA (`repasses_devolucoes`). */
export async function fetchRepassesDevolucoes(params: { cnpj: string; de: DiaIso; ate: DiaIso }): Promise<DevolucaoErp[]> {
  const dados = await executarQuery("repasses_devolucoes", {
    cnpj: params.cnpj,
    data_ini: formatarDataBr(params.de),
    data_fim: formatarDataBr(params.ate),
  });
  return (dados as Record<string, unknown>[])
    .map((l) => lerDevolucao(stripBomKeys(l), params.cnpj))
    .filter((d): d is DevolucaoErp => d !== null);
}
