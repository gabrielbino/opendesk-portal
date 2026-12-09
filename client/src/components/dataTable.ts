/**
 * Tokens de estilo PADRÃO das tabelas de dados dos painéis de estoque
 * (Superestocados, Validades Curtas, Rupturas, futuros). Fonte ÚNICA do "shell"
 * da tabela — arredondado nas pontas, borda, header escuro, cabeçalho ordenável
 * (ver `SortableHeader`). Cada painel adiciona só o que é específico (ex.: `max-h`,
 * `isolate` quando há colunas congeladas).
 *
 * Uso:
 *   <div className={cn(DATA_TABLE_SHELL, "max-h-[65vh]")}>
 *     <table className={DATA_TABLE_EL}>
 *       <thead><tr className={DATA_TABLE_HEAD_ROW}> … </tr></thead>
 *       …
 */

/**
 * Contêiner rolável arredondado + borda (as pontas do header ficam arredondadas pelo clip).
 *
 * ⚠️ **`isolate` faz parte do shell** (set/2026), não é opcional por painel: as células fixas usam
 * z-index alto (`z-[60]` no cabeçalho, `z-[20]`/`z-[25]` nas colunas congeladas) e, sem um contexto
 * de empilhamento próprio, esses valores competem com o resto da página — o cabeçalho escuro da
 * tabela chegava a aparecer **por cima de uma modal aberta** (a modal é `z-50`). Com `isolate` o
 * empilhamento interno fica contido aqui dentro, e a stickiness continua funcionando igual.
 */
export const DATA_TABLE_SHELL =
  "isolate overflow-x-auto overflow-y-auto overscroll-x-contain rounded-xl border border-slate-200";

/** Elemento `<table>` — largura natural (não `w-full`, que espreme), zebra por linha. */
export const DATA_TABLE_EL = "w-max min-w-full border-separate border-spacing-0 text-xs";

/** Linha do cabeçalho (header escuro padrão). */
export const DATA_TABLE_HEAD_ROW = "bg-slate-900 text-white";

/**
 * Linha MARCADA (seleção com checkbox/Shift+clique) — fonte ÚNICA para todas as tabelas (nov/2026).
 *
 * Antes cada tabela tinha a sua: teal-50 (`#f0fdfa`, quase branco ao lado da zebra `#f8fafc`), azul-50
 * na Triagem, sky-50 nos Contratos. Com 18 linhas marcadas não dava para dizer quais eram. Agora o
 * realce tem DOIS sinais, para funcionar mesmo com a grade rolada para o lado:
 *   - fundo teal-100 em todas as células (as congeladas precisam do fundo inline para cobrir o que
 *     rola por baixo, por isso o valor também existe em hex);
 *   - filete teal-600 de 4px na 1ª célula (inset: não desloca o layout como uma borda faria).
 * Linha marcada não reage ao hover: o cinza por cima faria a marcação piscar.
 */
export const LINHA_MARCADA_FUNDO = "#ccfbf1";
export const LINHA_MARCADA_FILETE = "inset 4px 0 0 0 #0d9488";
/** Para tabelas que pintam a linha por classe (sem fundo inline). */
export const LINHA_MARCADA_CLASSE = "bg-teal-100 dark:bg-teal-900/40";

/** Zebra padrão (hex, para células congeladas). */
export const LINHA_ZEBRA = { par: "#ffffff", impar: "#f8fafc" } as const;

/** Fundo da linha: marcada vence a zebra. */
export function fundoDaLinha(indice: number, marcada: boolean): string {
  if (marcada) return LINHA_MARCADA_FUNDO;
  return indice % 2 === 0 ? LINHA_ZEBRA.par : LINHA_ZEBRA.impar;
}
