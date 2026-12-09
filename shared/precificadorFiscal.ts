/**
 * Precificador — **pendências fiscais** dos produtos escolhidos.
 *
 * Regra pura: dado um item da seleção, ele pode ser precificado? Quando não pode, **por quê** — e a
 * resposta importa porque cada causa tem uma ação diferente do setor fiscal.
 *
 * ─── O problema que isto resolve ───────────────────────────────────────────────────────────────
 * As duas consultas de cálculo (1026 em SC, 1032 no RS) casam o produto com a regra tributária pelo
 * `fin.ct = vr.CT`. Quando não há par, a linha **simplesmente não volta** — o produto entra na
 * tabela com "—" em custo, MC% e markup, sem nada na tela dizendo o motivo. Medido no catálogo
 * inteiro em set/2026: **208 produtos em SC (4,5%) e 287 no RS (6,2%)**.
 *
 * ─── Duas causas, duas ações ───────────────────────────────────────────────────────────────────
 *  • **sem classificação** — o produto não tem `Cod_ClaTri` no cadastro (1 em SC, 9 no RS). O fiscal
 *    preenche a classificação DAQUELE produto.
 *  • **sem regra** — a classificação existe, mas não há regra cadastrada para ela naquele estado
 *    (207 em SC, 278 no RS). O fiscal cadastra a regra DA CLASSE, e um cadastro resolve centenas.
 *
 * ⚠️ Medido: **toda classe que falha, falha para 100% dos seus produtos** (194/194 na classe 24 de
 * SC, 250/250 no RS, 13/13 na 150…). Não é qualidade de dado item a item — é lacuna por classe, e é
 * por isso que a planilha para o fiscal agrupa por classificação em vez de só listar produtos.
 *
 * ⚠️ **A pendência é por ESTADO**: a mesma classe pode ter regra em SC e não no RS (a 150 falha só
 * no RS; a 24 falha nos dois). Por isso a UF vai na planilha — sem ela o fiscal recebe uma lista e
 * não sabe para qual estado cadastrar.
 */

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Classes que NÃO se precificam (registro — hoje vazio)
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Classificações tributárias que **não devem gerar alerta**: o produto não é vendido, então não ter
 * regra é o estado correto, não uma pendência.
 *
 * Nasce **vazio de propósito**. A candidata conhecida é a classe **24** (194 produtos em SC, 250 no
 * RS), mas ninguém confirmou ainda se ela é "não se vende" ou lacuna de cadastro — e a diferença
 * decide se essas centenas de linhas são ruído permanente ou o maior achado do alerta. Enquanto não
 * se sabe, o alerta **mostra**: esconder por suposição é a falha silenciosa (o operador confia numa
 * tela que diz "tudo certo" enquanto 250 produtos não precificam).
 *
 * Confirmado que uma classe não se vende, é **uma linha aqui** — o alerta, a contagem e a planilha
 * acompanham sozinhos.
 */
export const CLASSES_SEM_PRECIFICACAO: readonly string[] = [];

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   Causas
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

export const CAUSAS_PENDENCIA = ["sem-classificacao", "sem-regra"] as const;
export type CausaPendencia = (typeof CAUSAS_PENDENCIA)[number];

/** Como a causa aparece na tela e na planilha. */
export const CAUSA_ROTULO: Record<CausaPendencia, string> = {
  "sem-classificacao": "Sem classificação tributária",
  "sem-regra": "Classificação sem regra no estado",
};

/** O que o setor fiscal precisa fazer — vai na planilha, para o pedido chegar pronto. */
export const CAUSA_ACAO: Record<CausaPendencia, string> = {
  "sem-classificacao": "Preencher a classificação tributária do produto",
  "sem-regra": "Cadastrar a regra tributária desta classificação para o estado",
};

/** O mínimo que a regra precisa saber de um item para decidir. */
export interface ItemFiscal {
  cdProduto: number;
  descricao?: string;
  /** `Cod_ClaTri` do catálogo. Vazio (ou ausente) = produto sem classificação. */
  codClaTri?: string | null;
  /**
   * Custo vindo da consulta de cálculo. **`null` é o sinal de que a consulta não devolveu a linha** —
   * é o mesmo teste nos dois caminhos: seleção nova (o produto não entrou no mapa do cálculo) e
   * rascunho reaberto (a coluna ficou nula no banco). Custo **zero** é um valor devolvido, não
   * ausência: produto com `vl_cmc = 0` existe e precifica.
   */
  vlCusto?: number | null;
}

/** A classificação está entre as que não se precificam? Comparação por texto, sem espaço. */
function ignorada(codClaTri: string): boolean {
  return CLASSES_SEM_PRECIFICACAO.includes(codClaTri);
}

/** Texto da classificação, normalizado. A API **omite a chave** quando é nula — daí o `?? ""`. */
export function classificacaoDoItem(item: ItemFiscal): string {
  return (item.codClaTri ?? "").trim();
}

/**
 * Por que este item não pode ser precificado? `null` = está tudo certo com ele.
 *
 * ⚠️ A pergunta de partida é **"tem custo?"**, não "tem classificação?". É o que o operador vê na
 * tela (a linha com "—"), e é o que torna o alerta honesto: produto com custo precifica
 * normalmente, mesmo que algo no cadastro pareça estranho. Só depois de constatar a ausência é que
 * a classificação decide QUAL das duas causas explicar.
 */
export function pendenciaFiscal(item: ItemFiscal): CausaPendencia | null {
  if (item.vlCusto != null) return null;
  const ct = classificacaoDoItem(item);
  if (ct !== "" && ignorada(ct)) return null;
  return ct === "" ? "sem-classificacao" : "sem-regra";
}

/** Um item pendente, já com a causa — é o que alimenta a contagem e a planilha. */
export interface ItemPendente<T extends ItemFiscal = ItemFiscal> {
  item: T;
  causa: CausaPendencia;
  classificacao: string;
}

/** Os itens da seleção que o fiscal precisa resolver, na ordem em que estão na tela. */
export function pendenciasFiscais<T extends ItemFiscal>(itens: readonly T[]): ItemPendente<T>[] {
  const saida: ItemPendente<T>[] = [];
  for (const item of itens) {
    const causa = pendenciaFiscal(item);
    if (causa) saida.push({ item, causa, classificacao: classificacaoDoItem(item) });
  }
  return saida;
}

/** Resumo para a faixa de alerta: quantos de cada causa e quantas CLASSES distintas envolvidas. */
export interface ResumoFiscal {
  total: number;
  semClassificacao: number;
  semRegra: number;
  /**
   * Classificações distintas sem regra, ordenadas. É o número que dimensiona o pedido ao fiscal:
   * "278 produtos" assusta, "4 classificações" é o trabalho real — e a medição mostrou que uma
   * classe resolvida derruba centenas de linhas de uma vez.
   */
  classes: string[];
}

export function resumoFiscal(pendentes: readonly ItemPendente[]): ResumoFiscal {
  const classes = new Set<string>();
  let semClassificacao = 0;
  let semRegra = 0;
  for (const p of pendentes) {
    if (p.causa === "sem-classificacao") semClassificacao++;
    else {
      semRegra++;
      classes.add(p.classificacao);
    }
  }
  return {
    total: pendentes.length,
    semClassificacao,
    semRegra,
    classes: Array.from(classes).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })),
  };
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   A planilha que vai ao setor fiscal
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Cabeçalho da planilha, em um lugar só — a tela, o arquivo e qualquer conferência leem daqui.
 *
 * ⚠️ Diferente da planilha de "não encontrados" da importação, esta **não volta pelo mesmo
 * caminho**: é um pedido a outro setor, não um arquivo de reimportação. Por isso ela pode (e deve)
 * carregar contexto — estado, causa e ação —, que na outra seriam colunas a mais quebrando o
 * contrato de duas colunas.
 */
export const COLUNAS_PLANILHA_FISCAL = [
  "Código",
  "Produto",
  "EAN",
  "Fornecedor",
  "Classificação tributária",
  "Estado",
  "Pendência",
  "Ação necessária",
] as const;

/** Uma linha da planilha, na ordem de `COLUNAS_PLANILHA_FISCAL`. */
export function linhaPlanilhaFiscal(
  p: ItemPendente<ItemFiscal & { codigoBarra?: string | null; fornecedor?: string | null }>,
  uf: string,
): (string | number)[] {
  return [
    p.item.cdProduto,
    p.item.descricao ?? "",
    p.item.codigoBarra ?? "",
    p.item.fornecedor ?? "",
    /* Sem classificação, a célula fica VAZIA em vez de "—": a planilha é preenchida pelo fiscal, e
       um travessão viraria texto a apagar antes de digitar. */
    p.classificacao,
    uf,
    CAUSA_ROTULO[p.causa],
    CAUSA_ACAO[p.causa],
  ];
}
