/**
 * **Container de página** — fonte ÚNICA da largura e das margens do conteúdo em todo o portal.
 *
 * Mesmo padrão de `client/src/components/dataTable.ts`: classes compartilhadas em constantes, para
 * que ajustar o layout do projeto inteiro seja mudar UMA linha aqui.
 *
 * ─── O bug que isto resolve ────────────────────────────────────────────────────────────────────
 * Os painéis colocavam `max-w-*` e o padding no MESMO elemento:
 *
 * ```tsx
 * <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">   // ❌
 * ```
 *
 * Como o Tailwind usa `box-sizing: border-box`, o `max-width` **engolia o padding**: o conteúdo
 * ficava 2× padding mais estreito (64px a menos no `lg`) que no Dashboard, que usa padding FORA e
 * largura DENTRO. Era a diferença visível entre o Dashboard e os painéis em TODAS as resoluções.
 *
 * A correção é `box-content` (`box-sizing: content-box`): o `max-width` passa a valer para o
 * conteúdo e o padding fica por fora — idêntico ao Dashboard, sem reestruturar JSX.
 *
 * ─── Como usar ─────────────────────────────────────────────────────────────────────────────────
 * Página normal (um container):
 * ```tsx
 * <div className="min-h-screen bg-slate-50 dark:bg-background">
 *   <div className={cn(PAGE_CONTAINER, "space-y-4")}>…</div>
 * </div>
 * ```
 *
 * Layout "shell" (cabeçalho sticky + corpo rolável, dois containers): o padding fica no elemento de
 * fora e a largura no de dentro — aí use `PAGE_MAX_W` e `PAGE_PADDING` separados.
 *
 * ⚠️ NUNCA copie a string de largura para dentro de uma página: importe daqui.
 */

/**
 * Escada de largura do CONTEÚDO: `1280 → 1600 (2xl) → 1800 (≥1920px) → 2200 (≥2560px)`.
 * Use sozinha quando o padding estiver no elemento pai (layouts shell).
 */
export const PAGE_MAX_W =
  "max-w-7xl 2xl:max-w-[1600px] min-[1920px]:max-w-[1800px] min-[2560px]:max-w-[2200px]";

/** Margens laterais e verticais padrão da página. */
export const PAGE_PADDING = "px-4 py-4 sm:px-6 lg:px-8 lg:py-6";

/**
 * Container padrão de página: centralizado, largura da escada e margens — com `box-content` para o
 * `max-width` valer sobre o conteúdo (e não ser comido pelo padding).
 */
export const PAGE_CONTAINER = `mx-auto box-content ${PAGE_MAX_W} ${PAGE_PADDING}`;

/**
 * Igual ao `PAGE_CONTAINER`, mas **sem margem vertical** — para layouts "shell" (cabeçalho fixo +
 * corpo rolável, ex.: Suporte e Almoxarifado), em que cada faixa define o seu próprio `py-*`.
 */
export const PAGE_CONTAINER_X = `mx-auto box-content ${PAGE_MAX_W} px-4 sm:px-6 lg:px-8`;
