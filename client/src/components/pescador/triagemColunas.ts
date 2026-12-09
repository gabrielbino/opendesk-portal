/**
 * Colunas da tabela de Triagem do Pescador: larguras padrão e congelamento progressivo.
 * Mesma mecânica do `superestocadosTableHelpers.ts`.
 *
 * Candidatas a congelamento (a partir da esquerda): Seleção | Cód. | EAN | Descrição | Fornecedor | Estoque
 *
 * Faixas (largura do CONTÊINER da tabela, não da janela):
 * - < 640px   : nada congela — mobile-first: no celular o bloco fixo cobriria as colunas de dados
 * - ≥ 640px   : Seleção + Cód.
 * - ≥ 1200px  : + EAN
 * - ≥ 1366px  : + Descrição
 * - ≥ 1536px  : + Fornecedor
 * - ≥ 1700px  : + Estoque
 */
import { type LarguraColunas } from "@shared/tabelaColunas";

/** Largura da coluna de seleção (checkbox) */
export const PESCADOR_SELECTION_WIDTH = 36;

/** Abaixo disto a tabela não congela coluna nenhuma (ver o cabeçalho do arquivo). */
export const LARGURA_MINIMA_CONGELAR = 640;

export const PESCADOR_STICKY_COLUMNS = {
  codInterno: { width: 80 },
  ean: { width: 120 },
  descricao: { width: 190 },
  fornecedor: { width: 140 },
  estoqueSc: { width: 72 },
} as const;

export type PescadorStickyKey = keyof typeof PESCADOR_STICKY_COLUMNS;

/** Dias da janela móvel de venda: D1 (mais recente) → D15 (mais antigo), esquerda → direita. */
export const DIAS_JANELA = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

/** Larguras padrão das colunas que rolam (as congeladas estão em `PESCADOR_STICKY_COLUMNS`). */
const LARGURAS_LIVRES = {
  abc: 56,
  acomp: 80,
  pcUltVenda: 88,
  pcUn: 104,
  margem: 76,
  markup: 76,
  giro: 76,
  codLote: 90,
  vencim: 88,
  custoMed: 92,
  descPerc: 72,
  vdMes: 72,
  vdMesAnt: 88,
  estoqLote: 78,
  embalagem: 96,
  politica: 160,
} as const;

/** Chave da coluna de venda do dia `d` (`vd1`…`vd15`). */
export const colunaDoDia = (d: number) => `vd${d}`;

/** Larguras PADRÃO de todas as colunas ajustáveis (a seleção fica de fora — não se ajusta). */
export function larguraPadraoTriagem(): LarguraColunas {
  const p: LarguraColunas = {};
  for (const [key, def] of Object.entries(PESCADOR_STICKY_COLUMNS)) p[key] = def.width;
  for (const [key, w] of Object.entries(LARGURAS_LIVRES)) p[key] = w;
  for (const d of DIAS_JANELA) p[colunaDoDia(d)] = 56;
  return p;
}

export type PescadorStickyLayout = Record<
  PescadorStickyKey,
  {
    width: number;
    left: number;
    sticky: boolean;
  }
>;

const PESCADOR_STICKY_ORDER: PescadorStickyKey[] = [
  "codInterno",
  "ean",
  "descricao",
  "fornecedor",
  "estoqueSc",
];

/**
 * Determina quais colunas ficam congeladas com base na largura do viewport
 * da tabela. Progressivo: telas menores congelam menos colunas para sobrar
 * espaço útil de rolagem.
 */
export function getPescadorFrozenKeys(viewportWidth: number): PescadorStickyKey[] {
  if (viewportWidth >= 1700) {
    return ["codInterno", "ean", "descricao", "fornecedor", "estoqueSc"];
  }
  if (viewportWidth >= 1536) {
    return ["codInterno", "ean", "descricao", "fornecedor"];
  }
  if (viewportWidth >= 1366) {
    return ["codInterno", "ean", "descricao"];
  }
  if (viewportWidth >= 1200) {
    return ["codInterno", "ean"];
  }
  if (viewportWidth >= LARGURA_MINIMA_CONGELAR) {
    return ["codInterno"];
  }
  return [];
}

/**
 * Largura e congelamento de cada coluna candidata. O `left` daqui é só a reserva enquanto a
 * medição não chegou — quem manda é o offset MEDIDO (`col.offsetReal`), ver o CLAUDE.md.
 */
export function buildPescadorStickyLayout(
  frozenKeys: PescadorStickyKey[],
  larguras?: Partial<Record<PescadorStickyKey, number>>,
): PescadorStickyLayout {
  let currentLeft = PESCADOR_SELECTION_WIDTH;

  return PESCADOR_STICKY_ORDER.reduce((layout, columnKey) => {
    const columnWidth = larguras?.[columnKey] ?? PESCADOR_STICKY_COLUMNS[columnKey].width;
    const sticky = frozenKeys.includes(columnKey);

    layout[columnKey] = {
      width: columnWidth,
      left: sticky ? currentLeft : 0,
      sticky,
    };

    if (sticky) {
      currentLeft += columnWidth;
    }

    return layout;
  }, {} as PescadorStickyLayout);
}
