import { formatarPc, formatarValor, type BlocoMemoria, type PassoCalculo } from "./precificador";

/**
 * Regras da aba Triagem do Pescador — valem nas duas pontas.
 *
 * Moram aqui (e não na página) porque o servidor precisa delas também: o export `.xlsx` sai do
 * servidor e tem de reproduzir a MESMA simulação que está na tela (Pç un. editado e premissas
 * sobrescritas). Duas cópias da conta da MC seriam duas respostas diferentes para a mesma linha.
 */

/* ─── Ordenação ─────────────────────────────────────────────────────────── */

/**
 * Colunas que a tabela pode ordenar — lista FECHADA, lida pelo schema do servidor e pelos
 * cabeçalhos da tela.
 *
 * ⚠️ Era um `z.string()` no servidor e um mapa à parte na tela, e os dois tinham divergido: Acomp.,
 * Política, Desc %, Vd mês ant. e Estoq. lote pareciam ordenáveis na tela, mas o servidor não
 * conhecia a chave e caía calado na ordem por código — o clique "funcionava" e a tabela não mudava.
 * E a coluna Lote ordenava pelo estoque do lote. Com a lista aqui, o TS do servidor exige a coluna
 * de cada chave.
 */
export const ORDENAVEIS_TRIAGEM = [
  "codInterno",
  "ean",
  "descricao",
  "fornecedor",
  "estoqueSc",
  "curvaAbc",
  "acompanhamento",
  "precoUnitario",
  "percMc",
  "markup",
  "giroEstoque",
  "codLote",
  "loteVencimento",
  "vlrCustoMedio",
  "descontoPerc",
  "qtdVendidaMes",
  "qtdVendidaMesAnterior",
  "loteEstoque",
  "politica",
] as const;
export type OrdenavelTriagem = (typeof ORDENAVEIS_TRIAGEM)[number];

/* ─── Filtro por coluna (o funil do cabeçalho, resolvido no SERVIDOR) ───────
 *
 * A Triagem pagina no servidor, então o funil não pode filtrar as linhas carregadas (seria só a
 * página) nem calcular as opções delas (seriam só os fornecedores da página). Aqui o funil é o
 * mesmo componente das outras tabelas, mas as opções e as contagens vêm do servidor, do universo
 * inteiro, e a marcação vira condição na consulta — total, KPIs, comparativo e export batem. */

/** Status de venda que a API emite (`Caiu/ Subiu venda`), na ordem em que o funil os mostra. */
export const STATUS_ACOMPANHAMENTO = ["Subiu", "Caiu", "Estável", "Sem venda", "Sem movimento"] as const;

/** Valor ausente (curva, fornecedor, dinâmica em branco) — viaja como sentinela e vira `IS NULL`. */
export const SEM_VALOR = "__vazio__";

/** Opção extra do funil da coluna Acomp.: vendeu ≥1 em algum dos 7 dias úteis completos. */
export const COM_MOVIMENTO = "__com_movimento__";

/** Faixas do funil da coluna Estoque — coluna numérica filtra por FAIXA, não por valor. */
export const FAIXAS_ESTOQUE = [
  { value: "0", label: "Ruptura (0)", min: 0, max: 0 },
  { value: "1-50", label: "Baixo (1–50)", min: 1, max: 50 },
  { value: "51-500", label: "Médio (51–500)", min: 51, max: 500 },
  { value: "500+", label: "Alto (500+)", min: 501, max: null },
] as const;
export type FaixaEstoque = (typeof FAIXAS_ESTOQUE)[number]["value"];
export const VALORES_FAIXA_ESTOQUE = FAIXAS_ESTOQUE.map((f) => f.value) as [FaixaEstoque, ...FaixaEstoque[]];

/**
 * Colunas da tabela que têm funil → campo do filtro no servidor. Uma entrada = um funil; a tela e
 * o schema do servidor leem daqui. Semântica: OU dentro da coluna, E entre colunas (a mesma do
 * `aplicarFiltrosColuna` das tabelas no navegador).
 */
export const FUNIS_TRIAGEM = {
  politica: "politicas",
  fornecedor: "fornecedores",
  estoqueSc: "estoques",
  abc: "curvas",
  acomp: "acompanhamentos",
} as const;
export type ColunaComFunil = keyof typeof FUNIS_TRIAGEM;

/** Uma opção do funil, já com o peso dela no universo. */
export type OpcaoFunil = { value: string; label: string; contagem: number };

/* ─── KPIs (atalhos de filtro) ──────────────────────────────────────────── */

/** Atalhos de KPI da Triagem. "Em promoção" saiu em set/2026: a carga não traz mais a origem do
 *  preço, e o cartão mostrava zero para sempre. */
export const KPIS_TRIAGEM = ["caiu", "sem_giro", "vencendo_30"] as const;
export type KpiTriagem = (typeof KPIS_TRIAGEM)[number];

/* ─── MC (Margem de Contribuição) ───────────────────────────────────────────
 * Fórmula da consulta `pescador_triagem` (codigoQuery 15), conferida contra a API em set/2026:
 *
 *   base  = preço × fator de repasse                     (fator = 1 − repasse%)
 *   MC    = preço − ICMS − PIS − COFINS − comissão − frete − custo médio − invest. − assoc.
 *           − perdas − contratos
 *   ICMS = base·icms · PIS/COFINS = base·(1 − icms)·alíq. · comissão/frete = base·% ·
 *   invest./assoc./perdas/contratos = PREÇO·%  (sem repasse)
 *
 * A consulta devolve cada componente já como % EFETIVO do preço (`Perc_*_Aplicado`), e todos são
 * proporcionais ao preço — então `MC = preço × (1 − Σ%) − custo` reproduz a consulta no preço dela
 * e continua exata ao simular outro preço. Sem repasse, é a MESMA conta da Formação de Preço
 * (`mcDePreco`), com "outras despesas" = invest. + assoc. + perdas + contratos.
 *
 * ⚠️ Premissa sobrescrita NÃO entra crua: comissão e frete incidem sobre a BASE, então o valor
 * digitado é multiplicado pelo fator de repasse (`percDaPremissa`). Hoje nenhum produto tem
 * repasse (medido: 0 de 4.025), mas somar a premissa crua daria MC errada no dia em que tiver. */

export const PREMISSA_KEYS = [
  "comissao",
  "frete",
  "perdasVencidos",
  "contratos",
  "investEmp",
  "associativismo",
] as const;
export type PremissaKey = (typeof PREMISSA_KEYS)[number];
export type PremissaOverrides = Partial<Record<PremissaKey, number>>;

export const PREMISSA_ROTULOS: Record<PremissaKey, string> = {
  comissao: "Comissão",
  frete: "Frete",
  perdasVencidos: "Perdas/vencidos",
  contratos: "Contratos",
  investEmp: "Investimento empresa",
  associativismo: "Associativismo",
};

/** Campos de percentual/custo que a linha da Triagem carrega para o cálculo da MC. */
export type McInputs = {
  percIcms?: number | null;
  percPis?: number | null;
  percCofins?: number | null;
  percComissao?: number | null;
  percFrete?: number | null;
  percInvestEmp?: number | null;
  percAssociativismo?: number | null;
  percPerdasVencidos?: number | null;
  percContratos?: number | null;
  /** % de repasse aplicado (reduz a base de ICMS/PIS/COFINS/comissão/frete). */
  percRepasse?: number | null;
  vlrCustoMedio?: number | null;
};

const nz = (v: number | null | undefined) => (v == null ? 0 : v);

/** Premissas que incidem sobre a BASE (preço × fator de repasse), e não sobre o preço. */
const SOBRE_A_BASE: ReadonlySet<PremissaKey> = new Set<PremissaKey>(["comissao", "frete"]);

/**
 * % efetivo (sobre o preço) de uma premissa sobrescrita: o digitado, ajustado pelo repasse quando a
 * premissa incide sobre a base — é o que a consulta faria com o mesmo parâmetro.
 */
export function percDaPremissa(row: McInputs, chave: PremissaKey, valor: number): number {
  return SOBRE_A_BASE.has(chave) ? valor * (1 - nz(row.percRepasse) / 100) : valor;
}

/** Componentes da MC na ordem da memória; os de premissa aceitam override. */
const COMPONENTES_MC: Array<{ rotulo: string; campo: keyof McInputs; premissa?: PremissaKey }> = [
  { rotulo: "ICMS", campo: "percIcms" },
  { rotulo: "PIS", campo: "percPis" },
  { rotulo: "COFINS", campo: "percCofins" },
  { rotulo: "Comissão", campo: "percComissao", premissa: "comissao" },
  { rotulo: "Frete", campo: "percFrete", premissa: "frete" },
  { rotulo: "Investimento empresa", campo: "percInvestEmp", premissa: "investEmp" },
  { rotulo: "Associativismo", campo: "percAssociativismo", premissa: "associativismo" },
  { rotulo: "Perdas/vencidos", campo: "percPerdasVencidos", premissa: "perdasVencidos" },
  { rotulo: "Contratos", campo: "percContratos", premissa: "contratos" },
];

/** % efetivo de um componente: o da consulta, ou o da premissa sobrescrita. Ponto ÚNICO — a soma
 *  e a memória leem daqui, então não há como mostrarem contas diferentes. */
function percDoComponente(row: McInputs, c: (typeof COMPONENTES_MC)[number], ov: PremissaOverrides): number {
  const sobrescrito = c.premissa ? ov[c.premissa] : undefined;
  return sobrescrito != null ? percDaPremissa(row, c.premissa!, sobrescrito) : nz(row[c.campo] as number | null);
}

/** Soma dos percentuais de despesa (em %), com premissas globais eventualmente sobrescritas. */
export function somaPercMc(row: McInputs, ov: PremissaOverrides): number {
  return COMPONENTES_MC.reduce((soma, c) => soma + percDoComponente(row, c, ov), 0);
}

/** MC em R$ e % para um preço, aplicando overrides de premissa. */
export function calcMc(
  preco: number | null | undefined,
  row: McInputs,
  ov: PremissaOverrides,
): { valor: number | null; perc: number | null } {
  if (preco == null || preco <= 0) return { valor: null, perc: null };
  const valor = preco * (1 - somaPercMc(row, ov) / 100) - nz(row.vlrCustoMedio);
  return { valor, perc: (valor / preco) * 100 };
}

/** Markup a partir do preço (Pç un.) e do custo médio comercial. */
export function calcMarkup(
  preco: number | null | undefined,
  custo: number | null | undefined,
): number | null {
  if (preco == null || preco <= 0 || custo == null || custo <= 0) return null;
  return (preco / custo - 1) * 100;
}

/* ─── Memória do cálculo (a aba "Memória" da modal do produto) ──────────────
 * No MESMO desenho da memória da Formação de Preço (`memoriaCalculo`): mesmas linhas, mesma ordem,
 * mesmas fórmulas escritas e os mesmos formatadores (`formatarPc`/`formatarValor`) — as duas modais
 * explicam a mesma conta, então têm de ler igual. A conta é a de `calcMc`: impossível a memória
 * mostrar uma coisa e a tabela outra. Cada passo sai com 2 casas, como lá.
 *
 * O que só o Pescador tem entra sem desfigurar o desenho:
 *   - **repasse**: ICMS/PIS/COFINS/comissão/frete incidem sobre "preço − repasse" — a base aparece
 *     no rótulo SÓ quando há repasse (hoje nenhum produto; sem ele o texto é o da Formação de Preço);
 *   - **outras despesas** = investimento + associativismo + perdas + contratos, numa linha só (lá é
 *     um parâmetro só). A composição fica nas Premissas MC; repeti-la aqui faria as duas memórias
 *     escreverem a mesma linha de jeitos diferentes — há trava de igualdade no teste. */

const r2 = (v: number | null): number | null => (v == null ? null : Math.round(v * 100) / 100);
const CUSTO_4_CASAS = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });

/** Premissas que formam "Outras despesas" (incidem sobre o PREÇO, sem repasse). */
const OUTRAS_DESPESAS: Array<keyof McInputs> = ["percInvestEmp", "percAssociativismo", "percPerdasVencidos", "percContratos"];

/** Memória da MC e do markup de uma linha, num preço (o da consulta ou o simulado). */
export function memoriaMc(
  row: McInputs,
  preco: number | null,
  ov: PremissaOverrides,
): BlocoMemoria[] {
  const p = preco != null && preco > 0 ? preco : null;
  const custo = row.vlrCustoMedio ?? null;
  const mc = calcMc(p, row, ov);
  const perc = (campo: keyof McInputs) => percDoComponente(row, COMPONENTES_MC.find((c) => c.campo === campo)!, ov);
  const emReais = (pc: number) => (p == null ? null : (p * pc) / 100);

  /* Base dos componentes que o repasse reduz. Sem repasse é o próprio preço, e os rótulos ficam
     idênticos aos da Formação de Preço. */
  const fator = 1 - nz(row.percRepasse) / 100;
  const temRepasse = fator < 1;
  const base = p == null ? null : p * fator;
  /** "% de X": sobre o preço, ou sobre a base com repasse (o % mostrado é o NOMINAL da base). */
  const sobreBase = (pcEfetivo: number) =>
    base == null
      ? undefined
      : temRepasse
        ? `${formatarPc(pcEfetivo / fator)}% de ${formatarValor(base)} (preço − repasse)`
        : `${formatarPc(pcEfetivo)}% de ${formatarValor(base)}`;

  const icms = perc("percIcms");
  const pisCofins = perc("percPis") + perc("percCofins");
  /* PIS/COFINS incide sobre (base − ICMS), como na Formação de Preço — o rótulo mostra essa base e
     a alíquota nominal sobre ela; o valor em R$ é o efetivo da consulta. */
  const icmsReais = emReais(icms);
  const basePisCofins = base == null || icmsReais == null ? null : base - icmsReais;
  const pisCofinsReais = emReais(pisCofins);
  const outrasPc = OUTRAS_DESPESAS.reduce((soma, campo) => soma + perc(campo), 0);

  const passosMc: PassoCalculo[] = [
    { rotulo: "Preço de venda", valor: r2(p), formato: "moeda" },
    { rotulo: "ICMS", detalhe: sobreBase(icms), valor: r2(icmsReais), formato: "moeda", desconta: true },
    {
      rotulo: "PIS/COFINS",
      detalhe:
        basePisCofins == null || pisCofinsReais == null
          ? undefined
          : `${formatarPc(basePisCofins > 0 ? (pisCofinsReais / basePisCofins) * 100 : 0)}% de ${formatarValor(basePisCofins)} (${temRepasse ? "preço − repasse − ICMS" : "preço − ICMS"})`,
      valor: r2(pisCofinsReais),
      formato: "moeda",
      desconta: true,
    },
    { rotulo: "Comissão", detalhe: sobreBase(perc("percComissao")), valor: r2(emReais(perc("percComissao"))), formato: "moeda", desconta: true },
    {
      rotulo: "Outras despesas",
      detalhe:
        p == null
          ? undefined
          : `${formatarPc(outrasPc)}% de ${formatarValor(p)}`,
      valor: r2(emReais(outrasPc)),
      formato: "moeda",
      desconta: true,
    },
    { rotulo: "Frete", detalhe: sobreBase(perc("percFrete")), valor: r2(emReais(perc("percFrete"))), formato: "moeda", desconta: true },
    {
      rotulo: "Custo médio comercial",
      /* Se a consulta voltar a mandar o custo com mais de 2 casas, ele entra INTEIRO na conta; mostrar
         só as 2 do valor faria a sobra parecer errada por 1 centavo. */
      detalhe: custo != null && r2(custo) !== custo ? `${CUSTO_4_CASAS.format(custo)} na consulta` : undefined,
      valor: custo,
      formato: "moeda",
      desconta: true,
    },
    { rotulo: "Sobra", detalhe: "o que resta do preço", valor: r2(mc.valor), formato: "moeda" },
    {
      rotulo: "MC %",
      detalhe: mc.valor == null || p == null ? undefined : `${formatarValor(mc.valor)} ÷ ${formatarValor(p)}`,
      valor: r2(mc.perc),
      formato: "percentual",
      resultado: true,
    },
  ];
  const markup = calcMarkup(p, custo);
  return [
    {
      titulo: "Margem de contribuição (MC %)",
      formula: "MC % = (preço − impostos − comissão − outras despesas − frete − custo) ÷ preço",
      passos: passosMc,
    },
    {
      titulo: "Markup",
      formula: "Markup % = (preço − custo) ÷ custo",
      passos: [
        { rotulo: "Preço de venda", valor: r2(p), formato: "moeda" },
        { rotulo: "Custo médio comercial", valor: custo, formato: "moeda", desconta: true },
        {
          rotulo: "Markup %",
          detalhe: p == null || custo == null || custo <= 0 ? undefined : `${formatarValor(p - custo)} ÷ ${formatarValor(custo)}`,
          valor: r2(markup),
          formato: "percentual",
          resultado: true,
        },
      ],
    },
  ];
}

/**
 * O que a linha mostra depois da simulação: o preço efetivo (o editado ou o original), a MC% e o
 * markup. Sem simulação, a MC% é a da CONSULTA — recalcular aqui trocaria o número da base por uma
 * reconstrução dela.
 */
export function simularLinha(
  row: McInputs & { precoUnitario: number | null; percMc: number | null },
  precoEditado: number | null | undefined,
  ov: PremissaOverrides,
): { preco: number | null; percMc: number | null; markup: number | null; simulada: boolean } {
  const editou = precoEditado !== undefined;
  const preco = editou ? precoEditado : row.precoUnitario;
  const simulada = editou || Object.keys(ov).length > 0;
  return {
    preco,
    percMc: simulada ? calcMc(preco, row, ov).perc : row.percMc,
    markup: calcMarkup(preco, row.vlrCustoMedio),
    simulada,
  };
}
