/**
 * Pescador → **Histórico de preço** — regras puras, valendo na tela, no servidor (filtro, KPIs,
 * exportação) e na carga. Testadas em `server/pescadorHistorico.test.ts`.
 *
 * Fonte: consulta `pescador_historico` (1047), uma linha por item de nota fiscal de venda faturada.
 * A pergunta da aba é "a ALFA pagou o preço da política?". Compara-se:
 *   - **praticado** = o valor LÍQUIDO que a nota gravou ÷ quantidade (`Vlr_LiqItem`), sem ST;
 *   - **política da venda** = o preço e o desconto da política GRAVADOS NA NOTA no dia da venda
 *     (`Prc_PolCom` × (1 − `Per_DscPolCom`)).
 *
 * ⚠️ Comparar com a política de HOJE dava divergência falsa sempre que a política mudou depois da
 * venda (medido em out/2026: 95 itens em 15 dias). A de hoje segue na linha só como contexto.
 */

import type { DiaIso } from "./datas";

/* ─────────────────────────────────────── Tolerância ─────────────────────────────────────── */

/**
 * Diferença, em R$ por unidade, abaixo da qual a venda conta como "na política". Decisão do negócio
 * (out/2026): qualquer diferença ACIMA de R$ 0,01 é divergência — o centavo absorve arredondamento.
 * Ajustável no painel (quem edita o Pescador) e em Admin → Parâmetros.
 */
export const TOLERANCIA_PADRAO = 0.01;
export const TOLERANCIA_MAXIMA = 100;
/** Chave em `sys_parametros` (módulo "pescador"). */
export const CHAVE_TOLERANCIA = "PESCADOR_HIST_TOLERANCIA";

/** Mensagem de erro do valor digitado, ou null quando vale. */
export function problemaNaTolerancia(valor: number): string | null {
  if (!Number.isFinite(valor)) return "Informe um valor em reais.";
  if (valor < 0) return "A tolerância não pode ser negativa.";
  if (valor > TOLERANCIA_MAXIMA) return `A tolerância vai até R$ ${TOLERANCIA_MAXIMA},00.`;
  if (Math.round(valor * 100) !== Math.round(valor * 1e6) / 1e4) return "Use no máximo 2 casas decimais.";
  return null;
}

/**
 * Lê o parâmetro gravado. Texto que não é um valor válido (alguém digitou "abc" em Admin →
 * Parâmetros) volta ao padrão em vez de virar NaN — e NaN calaria toda divergência.
 */
export function lerTolerancia(texto: string | null | undefined): number {
  if (texto == null || String(texto).trim() === "") return TOLERANCIA_PADRAO;
  const v = Number(String(texto).trim().replace(",", "."));
  return problemaNaTolerancia(v) == null ? v : TOLERANCIA_PADRAO;
}

/* ─────────────────────────────────────── Situação ─────────────────────────────────────── */

export const SITUACOES_PRECO = ["acima", "abaixo", "sem_politica", "ok"] as const;
export type SituacaoPreco = (typeof SITUACOES_PRECO)[number];

/** As três situações que são "fora da política". */
export const SITUACOES_FORA = ["acima", "abaixo", "sem_politica"] as const satisfies readonly SituacaoPreco[];

export const ROTULO_SITUACAO: Record<SituacaoPreco, string> = {
  acima: "Acima da política",
  abaixo: "Abaixo da política",
  sem_politica: "Política sem preço na venda",
  ok: "Na política",
};

/** Em centavos inteiros: a mesma conta no navegador e no SQL, sem ruído de ponto flutuante. */
export const centavos = (v: number) => Math.round(v * 100);

/**
 * Situação de uma venda. Política da venda vazia ou zero NÃO é "na política": é um cadastro sem
 * preço no dia, e a venda saiu sem referência (medido em out/2026: o produto 47819 saiu a 7,21 com a
 * política hoje em 3,29). Esconder esse caso seria esconder o pior deles.
 *
 * Divergência = diferença ESTRITAMENTE maior que a tolerância (R$ 0,01 de diferença não conta).
 */
export function situacaoPreco(praticado: number | null, politicaVenda: number | null, tolerancia: number): SituacaoPreco {
  if (politicaVenda == null || politicaVenda <= 0) return "sem_politica";
  if (praticado == null) return "ok";
  const dif = centavos(praticado) - centavos(politicaVenda);
  const tol = centavos(tolerancia);
  if (dif > tol) return "acima";
  if (dif < -tol) return "abaixo";
  return "ok";
}

/** Diferença por unidade (praticado − política), em reais; null sem política na venda. */
export function diferencaUnitaria(praticado: number | null, politicaVenda: number | null): number | null {
  if (praticado == null || politicaVenda == null || politicaVenda <= 0) return null;
  return (centavos(praticado) - centavos(politicaVenda)) / 100;
}

/* ─────────────────────────────────────── Linha da consulta ─────────────────────────────────────── */

/** Uma linha da 1047, já normalizada pela borda (`server/erpQueries.ts`). */
export interface HistoricoApiLinha {
  estabelecimento: string;
  numeroNota: string;
  serieNota: string;
  seqItem: number;
  dataEmissao: DiaIso | null;
  pedidoVenda: string | null;
  cnpjCliente: string | null;
  codigoPedidoCliente: string | null;
  codInterno: string;
  ean: string | null;
  descricao: string | null;
  fabricante: string | null;
  politica: string | null;
  idPolCom: number | null;
  embalagem: string | null;
  codLote: string | null;
  loteVencimento: DiaIso | null;
  qtdFaturada: number;
  precoBruto: number | null;
  descontoPerc: number | null;
  precoLiquido: number | null;
  valorStUnitario: number | null;
  precoFinal: number | null;
  valorTotalItem: number | null;
  precoPoliticaVenda: number | null;
  descontoPoliticaPerc: number | null;
  precoPoliticaHoje: number | null;
}

/** Chave natural da linha (a do UNIQUE): estabelecimento + nota + série + sequência do item. */
export const chaveDaLinha = (l: Pick<HistoricoApiLinha, "estabelecimento" | "numeroNota" | "serieNota" | "seqItem">) =>
  `${l.estabelecimento}|${l.numeroNota}|${l.serieNota}|${l.seqItem}`;

/**
 * Separa o que pode ser gravado: emissão dentro de [de, ate] e sem repetir a chave. Fora do
 * intervalo não entra — a carga substitui exatamente esse intervalo, e uma linha de fora ficaria
 * sem dono e duplicaria na próxima. Repetida é contada (a consulta foi conferida sem duplicidade,
 * out/2026; se voltar a ter, aparece no resultado da carga em vez de derrubar o UNIQUE).
 */
export function linhasDaCarga(linhas: readonly HistoricoApiLinha[], de: DiaIso, ate: DiaIso) {
  const vistas = new Set<string>();
  const validas: (HistoricoApiLinha & { dataEmissao: DiaIso })[] = [];
  let foraDoIntervalo = 0;
  let repetidas = 0;
  for (const l of linhas) {
    if (!l.dataEmissao || l.dataEmissao < de || l.dataEmissao > ate) {
      foraDoIntervalo++;
      continue;
    }
    const k = chaveDaLinha(l);
    if (vistas.has(k)) {
      repetidas++;
      continue;
    }
    vistas.add(k);
    validas.push(l as HistoricoApiLinha & { dataEmissao: DiaIso });
  }
  return { validas, foraDoIntervalo, repetidas };
}

/* ─────────────────────────────────────── Série do gráfico ─────────────────────────────────────── */

export interface PontoSerie {
  dia: DiaIso;
  /** Preço praticado médio do dia, ponderado pela quantidade. */
  praticado: number;
  /** Política da venda média do dia (ponderada); null se nenhuma venda do dia tinha preço. */
  politica: number | null;
  menor: number;
  maior: number;
  quantidade: number;
}

/**
 * Um ponto por dia de emissão — o gráfico de evolução de um produto. Média PONDERADA pela
 * quantidade: 1 unidade a preço errado não pesa o mesmo que 100 a preço certo.
 */
export function serieDiaria(
  linhas: readonly Pick<HistoricoApiLinha, "dataEmissao" | "qtdFaturada" | "precoLiquido" | "precoPoliticaVenda">[],
): PontoSerie[] {
  const porDia = new Map<DiaIso, { q: number; somaP: number; qPol: number; somaPol: number; menor: number; maior: number }>();
  for (const l of linhas) {
    if (!l.dataEmissao || l.precoLiquido == null) continue;
    const q = Math.max(l.qtdFaturada, 0) || 1;
    const a = porDia.get(l.dataEmissao) ?? { q: 0, somaP: 0, qPol: 0, somaPol: 0, menor: Infinity, maior: -Infinity };
    a.q += q;
    a.somaP += q * l.precoLiquido;
    if (l.precoPoliticaVenda != null && l.precoPoliticaVenda > 0) {
      a.qPol += q;
      a.somaPol += q * l.precoPoliticaVenda;
    }
    a.menor = Math.min(a.menor, l.precoLiquido);
    a.maior = Math.max(a.maior, l.precoLiquido);
    porDia.set(l.dataEmissao, a);
  }
  return Array.from(porDia.entries())
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([dia, a]) => ({
      dia,
      praticado: Math.round((a.somaP / a.q) * 100) / 100,
      politica: a.qPol > 0 ? Math.round((a.somaPol / a.qPol) * 100) / 100 : null,
      menor: a.menor,
      maior: a.maior,
      quantidade: a.q,
    }));
}
