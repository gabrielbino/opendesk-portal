/**
 * Regras puras das **colunas de tabela** do portal: largura ajustável e filtro por coluna.
 *
 * As duas funcionalidades nasceram juntas (set/2026) do mesmo pedido — "deixar as tabelas parecidas
 * com o Excel" — e moram aqui, fora do React, porque são decisões de dado, não de pintura: qual
 * largura vale, o que cada filtro deixa passar, como os valores se ordenam. A UI (o hook
 * `useLarguraColunas`, os componentes `ColunaResizer`/`ColunaFiltro`) só chama.
 *
 * Testadas em `server/tabelaColunas.test.ts`.
 */

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Largura ajustável
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Limites do arraste, em px.
 *
 * O mínimo não é estético: abaixo de ~56px um valor em moeda ("1.234,56") não cabe de jeito nenhum,
 * e a coluna vira uma tira ilegível que o operador teria de reabrir no olho. O máximo evita que um
 * arraste desastrado empurre as outras colunas para fora da tela.
 *
 * ⚠️ O teto subiu de 640 para 900 (set/2026) porque ele **não pode ser menor que o que a tela já
 * mostra**: em `table-layout: auto` com `min-w-full` o navegador estica as colunas para preencher o
 * container, e uma coluna de nome de fornecedor passa de 640px numa tela larga com poucas colunas.
 * Com o teto baixo, o primeiro movimento do arraste ENCOLHIA a coluna de repente — o operador
 * agarrava em 700 e ela saltava para 640.
 */
export const LARGURA_MIN = 56;
export const LARGURA_MAX = 900;

/**
 * Largura válida: número finito dentro dos limites. Qualquer lixo cai no `padrao`.
 *
 * ⚠️ A ausência é checada ANTES da conversão, e não com `Number.isFinite` depois: `Number(null)` e
 * `Number("")` são **0**, que é finito — sem esta guarda um valor ausente no `localStorage` viraria
 * uma coluna no mínimo (56px) em vez de voltar ao padrão da tela.
 */
export function limitarLargura(px: unknown, padrao: number): number {
  if (px == null || px === "" || typeof px === "boolean") return padrao;
  const n = typeof px === "number" ? px : Number(px);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(LARGURA_MAX, Math.max(LARGURA_MIN, Math.round(n)));
}

export type LarguraColunas = Record<string, number>;

/**
 * Larguras em vigor = padrões do registro + o que o operador ajustou.
 *
 * ⚠️ **Chave desconhecida é descartada**: coluna que saiu do registro (renomeada, removida) não pode
 * ressuscitar do `localStorage` de quem usou a tela mês passado. É o que mantém o registro como
 * fonte de verdade — o ajuste do operador é uma camada POR CIMA dele, nunca um segundo registro.
 */
export function mesclarLarguras(
  padroes: LarguraColunas,
  salvas: Partial<Record<string, unknown>> | null | undefined,
): LarguraColunas {
  const saida: LarguraColunas = { ...padroes };
  if (!salvas) return saida;
  for (const [key, valor] of Object.entries(salvas)) {
    if (!(key in padroes)) continue;
    saida[key] = limitarLargura(valor, padroes[key]!);
  }
  return saida;
}

/**
 * O que vale a pena guardar: **só as colunas que o operador realmente mexeu**.
 *
 * Guardar tudo congelaria os padrões — mudar a largura de uma coluna no código não chegaria a quem
 * já abriu a tela uma vez, porque o valor antigo estaria salvo como se fosse escolha dele.
 */
export function larguraParaSalvar(
  padroes: LarguraColunas,
  atuais: LarguraColunas,
): LarguraColunas {
  const saida: LarguraColunas = {};
  for (const [key, largura] of Object.entries(atuais)) {
    if (padroes[key] !== largura) saida[key] = largura;
  }
  return saida;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Filtro por coluna
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Filtros ativos por coluna: `{ curva: ["A", "B"], fornecedor: ["EMS S/A"] }`.
 *
 * Semântica igual à do resto do projeto (ver `DIMENSOES_FILTRO` no Suporte): **OU dentro da coluna**
 * (curva A ou B), **E entre colunas** (curva A/B **e** fornecedor EMS). Coluna sem entrada, ou com
 * lista vazia, não filtra nada.
 */
export type FiltroColunas = Record<string, string[]>;

/**
 * Como um valor ausente aparece na lista de opções.
 *
 * Precisa ser um valor de verdade, e não `null` escondido: "mostre só as linhas SEM fornecedor" é
 * um recorte legítimo, e é o que o operador usa para achar cadastro incompleto.
 */
export const VALOR_VAZIO = "(vazio)";

/** Texto exibido de uma célula → chave de filtro. Vazio/nulo viram `VALOR_VAZIO`. */
export function chaveDoValor(texto: string | null | undefined): string {
  const t = (texto ?? "").trim();
  return t === "" || t === "—" ? VALOR_VAZIO : t;
}

export interface OpcaoColuna {
  valor: string;
  /** Quantas linhas têm esse valor — o operador decide olhando o peso de cada opção. */
  contagem: number;
}

/**
 * Compara dois valores EXIBIDOS de forma natural: número como número, texto como texto.
 *
 * Sem isto a lista de opções de uma coluna numérica sai em ordem alfabética — "1.000,00" antes de
 * "9,00" —, que é exatamente o tipo de detalhe que faz a funcionalidade parecer quebrada. Aceita o
 * formato pt-BR (milhar com ponto, decimal com vírgula) e sufixos como "%" e "R$".
 */
export function compararValoresExibidos(a: string, b: string): number {
  if (a === VALOR_VAZIO) return 1; // vazio sempre no fim, nos dois sentidos
  if (b === VALOR_VAZIO) return -1;
  const na = numeroExibido(a);
  const nb = numeroExibido(b);
  if (na != null && nb != null) return na - nb;
  return a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
}

/** "1.234,56%" → 1234.56; "MAXINUTRI" → null. */
function numeroExibido(texto: string): number | null {
  const limpo = texto.replace(/[R$\s%]/g, "").replace(/\./g, "").replace(",", ".");
  if (limpo === "" || !/^-?\d+(\.\d+)?$/.test(limpo)) return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/**
 * Opções de uma coluna, com a contagem de cada valor.
 *
 * ⚠️ As opções saem do **universo inteiro** de linhas, não do resultado já filtrado — mesma regra
 * dos filtros do Suporte. Se a lista encolhesse conforme os outros filtros, desmarcar um valor
 * poderia deixar o operador sem como voltar atrás (a opção que ele quer teria sumido da lista).
 */
export function opcoesDaColuna<T>(
  linhas: readonly T[],
  valorDe: (linha: T) => string | null | undefined,
  /**
   * Valores MARCADOS nesta coluna: entram mesmo sem linha (contagem 0). Com a contagem por faceta
   * (`linhasDaFaceta`), um valor marcado pode zerar por causa de OUTRO filtro — se ele sumisse da
   * lista, não haveria como desmarcá-lo.
   */
  marcados: readonly string[] = [],
): OpcaoColuna[] {
  const conta = new Map<string, number>();
  for (const linha of linhas) {
    const chave = chaveDoValor(valorDe(linha));
    conta.set(chave, (conta.get(chave) ?? 0) + 1);
  }
  for (const m of marcados) if (!conta.has(m)) conta.set(m, 0);
  return Array.from(conta.entries())
    .map(([valor, contagem]) => ({ valor, contagem }))
    .sort((a, b) => compararValoresExibidos(a.valor, b.valor));
}

/**
 * **Contagem por faceta (disjuntiva)** — as linhas que o filtro de `coluna` deve contar: TODOS os
 * outros filtros aplicados, o dele não.
 *
 * É o padrão de busca facetada (nov/2026, pedido na Classificação de Fornecedores): marcado um
 * fabricante, os demais filtros contam só os produtos dele — a contagem descreve a tabela que está
 * na tela, não o catálogo. O próprio filtro NÃO se recorta pela seleção dele: senão, marcado um
 * valor, os outros da mesma coluna sumiriam e não daria para somar um segundo (OU dentro da coluna).
 * Junto com `marcados` em `opcoesDaColuna`, nenhuma seleção fica sem caminho de volta.
 *
 * `linhas` já vem com o que não é filtro de coluna (busca, abas, atalhos) aplicado pelo painel.
 */
export function linhasDaFaceta<T>(
  linhas: readonly T[],
  filtros: FiltroColunas,
  coluna: string,
  valorDe: (linha: T, coluna: string) => string | null | undefined,
): T[] {
  return aplicarFiltrosColuna(linhas, limparFiltroColuna(filtros, coluna), valorDe);
}

/** Aplica todos os filtros de coluna: OU dentro da coluna, E entre colunas. */
export function aplicarFiltrosColuna<T>(
  linhas: readonly T[],
  filtros: FiltroColunas,
  valorDe: (linha: T, coluna: string) => string | null | undefined,
): T[] {
  const ativos = Object.entries(filtros).filter(([, vs]) => vs.length > 0);
  if (ativos.length === 0) return [...linhas];
  return linhas.filter((linha) =>
    ativos.every(([coluna, valores]) => valores.includes(chaveDoValor(valorDe(linha, coluna)))),
  );
}

/** Alterna um valor no filtro de uma coluna (imutável). Coluna que fica vazia sai do objeto. */
export function alternarValorColuna(
  filtros: FiltroColunas,
  coluna: string,
  valor: string,
): FiltroColunas {
  const atuais = filtros[coluna] ?? [];
  const proximos = atuais.includes(valor)
    ? atuais.filter((v) => v !== valor)
    : [...atuais, valor];
  const saida = { ...filtros };
  if (proximos.length === 0) delete saida[coluna];
  else saida[coluna] = proximos;
  return saida;
}

/** Remove o filtro de UMA coluna (imutável). */
export function limparFiltroColuna(filtros: FiltroColunas, coluna: string): FiltroColunas {
  if (!(coluna in filtros)) return filtros;
  const saida = { ...filtros };
  delete saida[coluna];
  return saida;
}

/** Quantas colunas estão filtrando agora — alimenta o "Limpar filtros (N)" da barra. */
export function contarColunasFiltradas(filtros: FiltroColunas): number {
  return Object.values(filtros).filter((v) => v.length > 0).length;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Ordem, colunas ocultas e destaque (nov/2026)

   Pedido do Mapa de Compras: colunas parecidas e da mesma cor dificultam a análise. Três ajustes
   de VISUALIZAÇÃO, salvos por usuário e por tabela junto das larguras: reorganizar, ocultar e
   destacar com cor. Nenhum deles mexe no dado nem na exportação — a planilha do Mapa alimenta a
   importação no ERP, e o formato dela não pode depender de como cada um arrumou a tela.
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Cores de destaque. Fora da paleta que as tabelas já usam para SIGNIFICADO (teal = linha marcada /
 * editada, verde = no pedido, azul/violeta = SC/RS no Unificado, vermelho/âmbar = alerta): destaque
 * é escolha do operador e não pode ser lido como estado do dado. Os tons ficam no CSS
 * (`[data-destaque]` em `index.css`); aqui só a identidade e o rótulo.
 */
export const CORES_DESTAQUE = [
  { id: "amarelo", rotulo: "Amarelo", amostra: "#facc15" },
  { id: "laranja", rotulo: "Laranja", amostra: "#fb923c" },
  { id: "rosa", rotulo: "Rosa", amostra: "#f472b6" },
  { id: "lima", rotulo: "Lima", amostra: "#a3e635" },
] as const;

export type CorDestaque = (typeof CORES_DESTAQUE)[number]["id"];

const IDS_COR = new Set<string>(CORES_DESTAQUE.map((c) => c.id));

export interface LayoutColunas {
  /** Ordem escolhida das colunas MÓVEIS. Vazia = ordem do registro. */
  ordem: string[];
  ocultas: string[];
  destaques: Record<string, CorDestaque>;
}

export const LAYOUT_PADRAO: LayoutColunas = { ordem: [], ocultas: [], destaques: {} };

/**
 * Layout salvo → layout válido para as colunas de AGORA. Como nas larguras, chave desconhecida é
 * descartada (coluna que saiu do registro não ressuscita), coluna fixa não fica oculta nem entra na
 * ordem, e cor desconhecida some.
 */
export function normalizarLayout(
  cru: unknown,
  chaves: readonly string[],
  fixas: ReadonlySet<string> = new Set(),
): LayoutColunas {
  if (!cru || typeof cru !== "object") return LAYOUT_PADRAO;
  const o = cru as Record<string, unknown>;
  const validas = new Set(chaves);
  const lista = (v: unknown) =>
    Array.isArray(v)
      ? Array.from(new Set(v.filter((k): k is string => typeof k === "string" && validas.has(k) && !fixas.has(k))))
      : [];
  const destaques: Record<string, CorDestaque> = {};
  if (o.destaques && typeof o.destaques === "object") {
    for (const [k, cor] of Object.entries(o.destaques as Record<string, unknown>)) {
      if (validas.has(k) && typeof cor === "string" && IDS_COR.has(cor)) destaques[k] = cor as CorDestaque;
    }
  }
  return { ordem: lista(o.ordem), ocultas: lista(o.ocultas), destaques };
}

/**
 * As colunas na ordem do operador. `chaves` é a lista que a tabela mostraria HOJE, na ordem do
 * registro (pode ser um recorte: o Mapa só mostra Fornecedor com mais de um fornecedor).
 *
 * - Coluna **fixa** fica sempre no lugar do registro (congeladas à esquerda: mexer nelas descolaria
 *   o congelamento).
 * - Coluna **nova** no registro, que o operador nunca arrumou, entra logo depois da vizinha que a
 *   antecede no registro — não no fim, onde ninguém a acharia.
 * Não tira as ocultas: isso é `colunasVisiveis`.
 */
export function ordenarColunas(
  chaves: readonly string[],
  ordem: readonly string[],
  fixas: ReadonlySet<string> = new Set(),
): string[] {
  const moveis = chaves.filter((k) => !fixas.has(k));
  const pos = new Map(ordem.map((k, i) => [k, i]));
  const arrumadas = moveis.filter((k) => pos.has(k)).sort((a, b) => pos.get(a)! - pos.get(b)!);
  moveis.forEach((k, i) => {
    if (pos.has(k)) return;
    let onde = 0;
    for (let j = i - 1; j >= 0; j--) {
      const p = arrumadas.indexOf(moveis[j]!);
      if (p >= 0) {
        onde = p + 1;
        break;
      }
    }
    arrumadas.splice(onde, 0, k);
  });
  let i = 0;
  return chaves.map((k) => (fixas.has(k) ? k : arrumadas[i++]!));
}

/** Ordenadas e sem as ocultas (fixa nunca some). */
export function colunasVisiveis(
  chaves: readonly string[],
  layout: LayoutColunas,
  fixas: ReadonlySet<string> = new Set(),
): string[] {
  const ocultas = new Set(layout.ocultas);
  return ordenarColunas(chaves, layout.ordem, fixas).filter((k) => fixas.has(k) || !ocultas.has(k));
}

/**
 * Move `coluna` para antes/depois de `alvo`, sobre a ordem COMPLETA (`chaves` já ordenadas).
 * Devolve a nova ordem das móveis — vazia quando volta a ser a do registro (`padrao`), para o salvo
 * não congelar a ordem padrão (mesma regra das larguras).
 */
export function moverColuna(
  ordenadas: readonly string[],
  padrao: readonly string[],
  coluna: string,
  alvo: string,
  lado: "antes" | "depois",
  fixas: ReadonlySet<string> = new Set(),
): string[] {
  if (coluna === alvo || fixas.has(coluna) || fixas.has(alvo)) return ordemParaSalvar(ordenadas, padrao, fixas);
  const sem = ordenadas.filter((k) => k !== coluna && !fixas.has(k));
  const i = sem.indexOf(alvo);
  if (i < 0) return ordemParaSalvar(ordenadas, padrao, fixas);
  sem.splice(lado === "antes" ? i : i + 1, 0, coluna);
  return ordemParaSalvar(sem, padrao, fixas);
}

function ordemParaSalvar(ordenadas: readonly string[], padrao: readonly string[], fixas: ReadonlySet<string>): string[] {
  const moveis = ordenadas.filter((k) => !fixas.has(k));
  const moveisPadrao = padrao.filter((k) => !fixas.has(k));
  const igual = moveis.length === moveisPadrao.length && moveis.every((k, i) => k === moveisPadrao[i]);
  return igual ? [] : moveis;
}
