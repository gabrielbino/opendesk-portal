/**
 * Gestão de Negócios → **Mapa de Compras** — regras puras, valendo no navegador (a conta é
 * interativa: prazo, tipo e quantidade mudam a tela sem ida ao servidor) e no servidor (a
 * exportação refaz a MESMA conta sobre os mesmos dados, para a planilha baixada bater com a tela).
 *
 * Origem: planilha "MAPA DE COMPRAS - OPENDESK SC/RS V03.xlsm". As regras abaixo reproduzem as
 * fórmulas dela; onde o portal diverge de propósito, o comentário diz por quê. Ver
 * docs/mapa-compras-handoff.md.
 */

import { diasEntre, partesSP, type DiaIso } from "./datas";

export type RegiaoMapa = "SC" | "RS";
export const REGIOES_MAPA: RegiaoMapa[] = ["SC", "RS"];

export type Curva = "A" | "B" | "C" | "D";
export const CURVAS: Curva[] = ["A", "B", "C", "D"];

export type TipoPedido = "linear" | "curva";

/** Um produto como a consulta `mapa_compras_produtos` (1041) o entrega, já normalizado. */
export interface ProdutoMapa {
  codigo: number;
  ean: string;
  refFabricante: string;
  descricao: string;
  codFornecedor: number | null;
  fornecedor: string;
  fabricante: string;
  /** Caixa padrão (múltiplo de compra). */
  qtdCaixa: number;
  precoFabrica: number;
  pmc: number;
  precoUltEntrada: number;
  dataUltEntrada: DiaIso | null;
  /** Disponível − quarentena. */
  estoque: number;
  /** Pedido de compra em aberto no cadastro (`PRXES.Qtd_Transi`) — inclui o que já foi faturado. */
  pedidoCompra: number;
  /** Nota de compra já emitida pelo fornecedor e ainda não recebida. */
  emTransito: number;
  /** Venda em unidades dos meses fechados: índice 0 = mês −6 … índice 5 = mês −1. */
  vendas: [number, number, number, number, number, number];
  vendaMesAtual: number;
  /**
   * Lote de **validade mais curta** com saldo disponível para venda no estabelecimento — a mesma
   * regra da `dia_estoque` (`MenorLote`). Vazio/null quando o produto não tem lote com saldo, ou
   * enquanto a 1041 não traz os campos (o mapa funciona igual, a coluna mostra "—").
   */
  lote: string;
  validadeLote: DiaIso | null;
  /** Unidades com essa validade (somando os lotes que vencem no mesmo dia). */
  estoqueLote: number | null;
}

/* ───────────────────────── Parâmetros (os campos amarelos da planilha) ───────────────────────── */

export interface ParametrosPedido {
  /** Prazo obtido do fornecedor, em dias. */
  prazo: number;
  tipo: TipoPedido;
  /** Dias de ressuprimento digitados no modo linear; null = o calculado pelo prazo. */
  diasLinear: number | null;
  /** Dias digitados por curva no modo curva; ausente/null = o calculado pelo prazo. */
  diasPorCurva: Partial<Record<Curva, number | null>>;
}

export const PARAMETROS_PADRAO: ParametrosPedido = {
  prazo: 30,
  tipo: "linear",
  diasLinear: null,
  diasPorCurva: {},
};

/** Prazo até o qual o pedido é HB (higiene e beleza); acima, FARMA. Muda a meta do semáforo. */
export const PRAZO_LIMITE_HB = 45;

/** Modo linear: prazo ≤ 45 → 30 dias; acima, prazo menos esta taxa. */
export const LINEAR_DIAS_ATE_LIMITE = 30;
export const LINEAR_TAXA_REDUCAO = 0.25;

/** Modo curva: prazo ≤ 30 aumenta pela taxa; acima de 30, reduz. Tabela "AUXILIARES" da planilha. */
export const CURVA_PRAZO_LIMITE = 30;
export const TAXAS_CURVA: Record<Curva, { aumento: number; reducao: number }> = {
  A: { aumento: 0.15, reducao: 0.15 },
  B: { aumento: 0.1, reducao: 0.18 },
  C: { aumento: 0.05, reducao: 0.21 },
  D: { aumento: 0, reducao: 0.24 },
};

/** Fim de cada faixa no acumulado da curva (share final). D vai até o fim. */
export const SHARE_FINAL_CURVA: Record<Curva, number> = { A: 0.3, B: 0.6, C: 0.8, D: 1 };

/* ─────────────────────────────────── Meses das vendas ─────────────────────────────────── */

/** Abreviação pt-BR (ABNT): "maio" não se abrevia. */
const MESES_ABREVIADOS = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

export interface MesDaVenda {
  /** Cabeçalho curto da grade: "set.". */
  rotulo: string;
  /** Com o ano, para planilha e dica: "set/2026". */
  completo: string;
}

/**
 * Os meses de `ProdutoMapa.vendas` (índice 0 = mês −6 … índice 5 = mês −1), nomeados a partir do
 * instante em que o catálogo foi BUSCADO — não do relógio de quem olha. A consulta calcula −1…−6
 * pela data em que rodou; usar "agora" faria, na virada do mês, a tela chamar de "out." um número
 * que ainda é de setembro. Calendário de São Paulo (a VM roda em UTC — ver "Conta de DIA").
 */
export function mesesDasVendas(referenciaMs: number): MesDaVenda[] {
  const { ano, mes } = partesSP(new Date(referenciaMs));
  return [6, 5, 4, 3, 2, 1].map((k) => {
    const indice = (ano * 12 + (mes - 1) - k);
    const m = ((indice % 12) + 12) % 12;
    const a = Math.floor(indice / 12);
    const curto = MESES_ABREVIADOS[m].replace(".", "");
    return { rotulo: MESES_ABREVIADOS[m], completo: `${curto}/${a}` };
  });
}

/* ───────────────────────────────────────── Média ───────────────────────────────────────── */

/** Meses que entram na média: −5 a −1 (o −6 vem na consulta e só é exibido). */
export const MESES_DA_MEDIA = 5;

/**
 * Média mensal de venda, em unidades: soma dos meses −5 a −1 ÷ 5, arredondada para baixo.
 *
 * ⚠️ DIVERGE da planilha de propósito (decisão do negócio, out/2026): a planilha dividia só pelos
 * meses COM venda, e um produto que vendeu 26 num mês e zero nos outros quatro ganhava média 26
 * — o mapa sugeria comprar 26 por mês de algo que vende 5. Medido na 1041: a correção muda a
 * média de 1.767 dos 4.230 produtos de SC e de 1.710 dos 4.108 do RS.
 */
export function mediaMensal(vendas: ProdutoMapa["vendas"]): number {
  const ultimos = vendas.slice(vendas.length - MESES_DA_MEDIA);
  const soma = ultimos.reduce((s, v) => s + (v || 0), 0);
  return Math.floor(soma / MESES_DA_MEDIA + 1e-9);
}

/* ─────────────────────────────────── Pedido × trânsito ─────────────────────────────────── */

/**
 * O que já está a caminho, separado em "pedido" (ainda não faturado) e "trânsito" (faturado, não
 * recebido). O pedido em aberto do cadastro já inclui o faturado, por isso é descontado — regra
 * da planilha do RS. A do SC tinha a busca do trânsito apontando para colunas erradas e lia zero
 * em todos os produtos; o total a chegar saía igual, mas a separação não.
 */
export function aChegar(p: Pick<ProdutoMapa, "pedidoCompra" | "emTransito">): { pedido: number; transito: number } {
  const transito = Math.max(0, p.emTransito || 0);
  return { pedido: Math.max(0, (p.pedidoCompra || 0) - transito), transito };
}

/* ───────────────────────────────────────── Curva ───────────────────────────────────────── */

/** Faixa pelo acumulado: A até 30%, B até 60%, C até 80%, D acima. */
function curvaDoAcumulado(acumulado: number): Curva {
  const e = 1e-12;
  if (acumulado <= SHARE_FINAL_CURVA.A + e) return "A";
  if (acumulado <= SHARE_FINAL_CURVA.B + e) return "B";
  if (acumulado <= SHARE_FINAL_CURVA.C + e) return "C";
  return "D";
}

/**
 * Curva ABCD **dentro do conjunto filtrado** (o fornecedor escolhido), pela média: ordena da maior
 * para a menor e classifica pelo percentual acumulado.
 *
 * Reproduz duas particularidades da planilha: o 1º produto é sempre A, o 2º no máximo B e o 3º no
 * máximo C — num fornecedor em que um item domina, os seguintes não caem direto em D.
 *
 * Sem venda nenhuma no conjunto (soma zero) não há curva: devolve null para todos.
 */
export function classificarCurvas(itens: { codigo: number; media: number }[]): Map<number, Curva | null> {
  const out = new Map<number, Curva | null>();
  const total = itens.reduce((s, i) => s + Math.max(0, i.media), 0);
  if (total <= 0) {
    for (const i of itens) out.set(i.codigo, null);
    return out;
  }
  const ordenados = [...itens].sort((a, b) => b.media - a.media || a.codigo - b.codigo);
  let acumulado = 0;
  ordenados.forEach((item, posicao) => {
    acumulado += Math.max(0, item.media) / total;
    let curva = curvaDoAcumulado(acumulado);
    if (posicao === 0) curva = "A";
    else if (posicao === 1 && acumulado > SHARE_FINAL_CURVA.A) curva = "B";
    else if (posicao === 2 && acumulado >= SHARE_FINAL_CURVA.B) curva = "C";
    out.set(item.codigo, curva);
  });
  return out;
}

/* ──────────────────────────────── Dias de ressuprimento ──────────────────────────────── */

/** Dias do modo linear calculados pelo prazo. */
export function diasLinearDoPrazo(prazo: number): number {
  if (prazo <= PRAZO_LIMITE_HB) return LINEAR_DIAS_ATE_LIMITE;
  return Math.floor(prazo - prazo * LINEAR_TAXA_REDUCAO + 1e-9);
}

/** Dias de uma curva calculados pelo prazo. */
export function diasCurvaDoPrazo(prazo: number, curva: Curva): number {
  const t = TAXAS_CURVA[curva];
  const dias = prazo <= CURVA_PRAZO_LIMITE ? prazo + prazo * t.aumento : prazo - prazo * t.reducao;
  return Math.floor(dias + 1e-9);
}

/** Dias que valem para um produto. Sem curva (conjunto sem venda) não há o que repor: null. */
export function diasRessuprimento(params: ParametrosPedido, curva: Curva | null): number | null {
  if (curva == null) return null;
  if (params.tipo === "linear") return params.diasLinear ?? diasLinearDoPrazo(params.prazo);
  return params.diasPorCurva[curva] ?? diasCurvaDoPrazo(params.prazo, curva);
}

/* ───────────────────────────────────────── Sugestão ───────────────────────────────────────── */

/** Caixa sem cadastro (zero/negativo) vale 1 unidade — a planilha dava erro e deixava a linha vazia. */
export function caixaEfetiva(qtdCaixa: number): number {
  return qtdCaixa > 0 ? qtdCaixa : 1;
}

/**
 * O que falta para cobrir `dias` à média atual, descontado o estoque e o que já está a caminho —
 * em unidades, **sem** arredondar na caixa. Zero quando não falta nada.
 *
 * Fica separada da sugestão porque o Unificado precisa dela crua: somar as faltas de SC e RS antes
 * de arredondar compra a caixa que as duas, juntas, completam (somar as sugestões já arredondadas
 * perderia essa caixa).
 */
export function faltaParaCobrir(media: number, dias: number | null, disponivel: number): number {
  if (dias == null || media <= 0) return 0;
  return Math.max(0, (media / 30) * dias - disponivel);
}

/** Unidades arredondadas **para baixo** na caixa (necessidade menor que uma caixa não vira pedido). */
export function emCaixasFechadas(unidades: number, qtdCaixa: number): number {
  const cx = caixaEfetiva(qtdCaixa);
  return Math.floor(unidades / cx + 1e-9) * cx;
}

/**
 * Sugestão de compra em unidades: a falta para cobrir os dias de ressuprimento, **arredondada para
 * baixo** na caixa (decisão do negócio: necessidade menor que uma caixa não vira pedido).
 */
export function sugestaoDeCompra(media: number, dias: number | null, disponivel: number, qtdCaixa: number): number {
  return emCaixasFechadas(faltaParaCobrir(media, dias, disponivel), qtdCaixa);
}

/** Dias que o estoque cobre à média atual. Sem média, não há cobertura a medir: null. */
export function coberturaDias(quantidade: number, media: number): number | null {
  return media > 0 ? quantidade / (media / 30) : null;
}

/* ───────────────────────────────────────── O mapa ───────────────────────────────────────── */

export interface LinhaMapa {
  produto: ProdutoMapa;
  media: number;
  pedido: number;
  transito: number;
  curva: Curva | null;
  dias: number | null;
  /** Estoque + pedido + trânsito: o que a conta desconta da necessidade. */
  disponivel: number;
  /** A falta antes de arredondar na caixa (ver `faltaParaCobrir`). */
  falta: number;
  sugestao: number;
  /** O que vai no pedido: o digitado, ou a sugestão. */
  unidades: number;
  /** A quantidade foi digitada (difere ou não da sugestão). */
  editada: boolean;
  /** Custo unitário em vigor: o digitado/importado, ou o último preço de entrada. */
  custo: number;
  /** O custo foi digitado ou importado (o último preço de entrada segue em `produto`). */
  custoEditado: boolean;
  total: number;
  coberturaAtual: number | null;
  coberturaComPedido: number | null;
}

export type Semaforo = "verde" | "amarelo" | "vermelho";
export type TipoMeta = "FARMA" | "HB";

/** Faixas do semáforo de dias de estoque (aba "SEMÁFORO" da planilha). */
export const FAIXAS_SEMAFORO: Record<TipoMeta, { amarelo: number; verde: number; maximo: number }> = {
  FARMA: { amarelo: 45, verde: 55, maximo: 65 },
  HB: { amarelo: 20, verde: 25, maximo: 35 },
};

export function tipoMeta(prazo: number): TipoMeta {
  return prazo <= PRAZO_LIMITE_HB ? "HB" : "FARMA";
}

/** Verde dentro da meta; amarelo um pouco abaixo; vermelho muito abaixo OU acima do máximo. */
export function semaforo(dias: number | null, tipo: TipoMeta): Semaforo | null {
  if (dias == null || !Number.isFinite(dias)) return null;
  const f = FAIXAS_SEMAFORO[tipo];
  if (dias >= f.verde && dias <= f.maximo) return "verde";
  if (dias >= f.amarelo && dias < f.verde) return "amarelo";
  return "vermelho";
}

export interface TotaisMapa {
  unidades: number;
  valor: number;
  skus: number;
  /** Dias de estoque a custo, antes e depois do pedido. */
  diasValorAtual: number | null;
  diasValorComPedido: number | null;
  /** Dias de estoque em unidades, antes e depois do pedido. */
  diasUnidadesAtual: number | null;
  diasUnidadesComPedido: number | null;
  tipoMeta: TipoMeta;
}

export interface MapaCalculado {
  linhas: LinhaMapa[];
  totais: TotaisMapa;
}

/** Quantidades digitadas, por código. Ausente = vale a sugestão. */
export type UnidadesDigitadas = Record<number, number>;

/**
 * Custos digitados ou importados, por código. Ausente = vale o último preço de entrada.
 * Só valor POSITIVO vale: custo zero não é custo, é célula não preenchida (e zeraria o pedido
 * inteiro daquele produto no total sem ninguém perceber).
 */
export type CustosDigitados = Record<number, number>;

/**
 * Monta o mapa de um conjunto de produtos (os fornecedores escolhidos, já filtrados): média, curva
 * dentro do conjunto, dias, sugestão, quantidade, custo, coberturas e os totais do cabeçalho.
 */
export function montarMapa(
  produtos: ProdutoMapa[],
  params: ParametrosPedido,
  digitadas: UnidadesDigitadas = {},
  custos: CustosDigitados = {},
): MapaCalculado {
  const medias = new Map(produtos.map((p) => [p.codigo, mediaMensal(p.vendas)]));
  const curvas = classificarCurvas(produtos.map((p) => ({ codigo: p.codigo, media: medias.get(p.codigo) ?? 0 })));

  const linhas = produtos.map<LinhaMapa>((produto) => {
    const media = medias.get(produto.codigo) ?? 0;
    const { pedido, transito } = aChegar(produto);
    const disponivel = (produto.estoque || 0) + pedido + transito;
    const curva = curvas.get(produto.codigo) ?? null;
    const dias = diasRessuprimento(params, curva);
    const falta = faltaParaCobrir(media, dias, disponivel);
    const sugestao = emCaixasFechadas(falta, produto.qtdCaixa);
    const digitada = digitadas[produto.codigo];
    const editada = digitada != null && Number.isFinite(digitada);
    const un = editada ? Math.max(0, Math.floor(digitada)) : sugestao;
    const custoDigitado = custos[produto.codigo];
    const custoEditado = custoDigitado != null && Number.isFinite(custoDigitado) && custoDigitado > 0;
    const custo = custoEditado ? custoDigitado : produto.precoUltEntrada || 0;

    return {
      produto, media, pedido, transito, curva, dias, disponivel, falta, sugestao, unidades: un, editada, custo,
      custoEditado, total: un * custo,
      coberturaAtual: coberturaDias(disponivel, media),
      coberturaComPedido: coberturaDias(disponivel + un, media),
    };
  });

  return { linhas, totais: totaisDasLinhas(linhas, params.prazo) };
}

/**
 * Totais do cabeçalho a partir das linhas já calculadas. Separada de `montarMapa` porque o
 * Unificado soma as linhas de SC **e** RS: os dias de estoque do conjunto saem das somas (estoque a
 * custo ÷ consumo a custo), e não da média dos dias de cada estado — com vendas diferentes, a
 * média dos dias daria um número que não é de nenhum dos dois.
 */
export function totaisDasLinhas(linhas: readonly LinhaMapa[], prazo: number): TotaisMapa {
  let unidades = 0, valor = 0, skus = 0;
  let qtdDisponivel = 0, qtdMedia = 0, valorDisponivel = 0, valorMedia = 0;
  for (const l of linhas) {
    unidades += l.unidades;
    valor += l.total;
    if (l.unidades > 0) skus++;
    qtdDisponivel += l.disponivel;
    qtdMedia += l.media;
    valorDisponivel += l.disponivel * l.custo;
    valorMedia += l.media * l.custo;
  }
  const emDias = (estoque: number, consumo: number) => (consumo > 0 ? (estoque / consumo) * 30 : null);
  return {
    unidades, valor, skus,
    diasValorAtual: emDias(valorDisponivel, valorMedia),
    diasValorComPedido: emDias(valorDisponivel + valor, valorMedia),
    diasUnidadesAtual: emDias(qtdDisponivel, qtdMedia),
    diasUnidadesComPedido: emDias(qtdDisponivel + unidades, qtdMedia),
    tipoMeta: tipoMeta(prazo),
  };
}

/* ─────────────────────────────── Visão Unificada (SC + RS) ─────────────────────────────── */

/** As três abas do painel: os dois estabelecimentos e a visão conjunta. */
export type VisaoMapa = RegiaoMapa | "UN";
export const VISOES_MAPA: VisaoMapa[] = ["SC", "RS", "UN"];

/** O que muda por estado e o que o Unificado precisa de cada um. */
export type PorRegiao<T> = Record<RegiaoMapa, T>;

/**
 * Um produto na visão unificada: o cálculo de **cada estado** (o mesmo das abas SC e RS — mesma
 * média, curva, sugestão) e os números do conjunto, que só fazem sentido somados.
 *
 * Produto que só existe num estabelecimento tem a outra região ausente.
 */
export interface LinhaUnificada {
  codigo: number;
  /** Cadastro do produto (descrição, EAN, caixa…) — o de SC quando há nos dois. */
  produto: ProdutoMapa;
  regioes: Partial<PorRegiao<LinhaMapa>>;
  /** Estoque + pedido + trânsito dos dois estados. */
  disponivelConjunto: number;
  mediaConjunta: number;
  /** Dias que o disponível dos dois cobre à venda dos dois, antes e depois do pedido. */
  coberturaConjunta: number | null;
  coberturaConjuntaComPedido: number | null;
  unidadesConjunto: number;
  totalConjunto: number;
}

export interface MapaUnificado {
  /** O mapa de cada estado — idêntico ao da aba correspondente com os mesmos parâmetros. */
  porRegiao: PorRegiao<MapaCalculado>;
  linhas: LinhaUnificada[];
  /** Totais do conjunto (os de cada estado estão em `porRegiao`). */
  totais: TotaisMapa;
}

/**
 * Monta a visão unificada: **cada estado calcula do seu jeito** (sua média, sua curva, sua sugestão
 * — a curva sai da venda de cada estado, e um produto pode ser B em SC e C no RS) e as linhas são
 * casadas pelo código. Assim a aba Unificado sempre fecha com as abas SC e RS.
 *
 * O cálculo **não** soma estoque de um estado com a venda do outro: estoque do RS não abastece
 * SC sem transferência, e a sugestão consolidada esconderia a falta de um com a sobra do outro.
 * O conjunto aparece só onde é informação: estoque total, cobertura total e os totais do pedido.
 */
export function montarMapaUnificado(
  produtos: PorRegiao<ProdutoMapa[]>,
  params: ParametrosPedido,
  digitadas: PorRegiao<UnidadesDigitadas>,
  custos: PorRegiao<CustosDigitados>,
): MapaUnificado {
  const porRegiao = Object.fromEntries(
    REGIOES_MAPA.map((r) => [r, montarMapa(produtos[r], params, digitadas[r], custos[r])]),
  ) as PorRegiao<MapaCalculado>;

  const porCodigo = new Map<number, LinhaUnificada>();
  for (const r of REGIOES_MAPA) {
    for (const l of porRegiao[r].linhas) {
      let u = porCodigo.get(l.produto.codigo);
      if (!u) {
        u = {
          codigo: l.produto.codigo, produto: l.produto, regioes: {},
          disponivelConjunto: 0, mediaConjunta: 0, coberturaConjunta: null, coberturaConjuntaComPedido: null,
          unidadesConjunto: 0, totalConjunto: 0,
        };
        porCodigo.set(l.produto.codigo, u);
      }
      u.regioes[r] = l;
      u.disponivelConjunto += l.disponivel;
      u.mediaConjunta += l.media;
      u.unidadesConjunto += l.unidades;
      u.totalConjunto += l.total;
    }
  }
  const linhas = Array.from(porCodigo.values());
  for (const u of linhas) {
    u.coberturaConjunta = coberturaDias(u.disponivelConjunto, u.mediaConjunta);
    u.coberturaConjuntaComPedido = coberturaDias(u.disponivelConjunto + u.unidadesConjunto, u.mediaConjunta);
  }

  return {
    porRegiao,
    linhas,
    totais: totaisDasLinhas(REGIOES_MAPA.flatMap((r) => porRegiao[r].linhas), params.prazo),
  };
}

/**
 * **Comprar por um estado só** (a nota da planilha: "Compra 100% via RS"): a quantidade que cobre a
 * necessidade dos DOIS estados, para pedir num deles e transferir.
 *
 * Soma as faltas CRUAS de cada estado e só então arredonda para baixo na caixa — somar as
 * sugestões já arredondadas perderia a caixa que as duas sobras, juntas, completam. A sobra de um
 * estado **não** abate a falta do outro: isso seria regra de transferência, que o negócio ainda não
 * definiu.
 */
export function necessidadeConjunta(u: LinhaUnificada): number {
  const falta = REGIOES_MAPA.reduce((s, r) => s + (u.regioes[r]?.falta ?? 0), 0);
  return emCaixasFechadas(falta, u.produto.qtdCaixa);
}

/** Fornecedores das duas regiões numa lista só (o código é corporativo: mesma chave nos dois). */
export function unirFornecedores(listas: readonly (readonly FornecedorMapa[])[]): FornecedorMapa[] {
  const mapa = new Map<string, FornecedorMapa & { fabs: Set<string> }>();
  for (const lista of listas) {
    for (const f of lista) {
      const atual = mapa.get(f.chave);
      if (!atual) {
        mapa.set(f.chave, { ...f, fabs: new Set(f.fabricantes) });
        continue;
      }
      /* Contagem do fornecedor no conjunto = produtos distintos; sem a lista de códigos aqui, o
         maior dos dois é a estimativa honesta (o catálogo é quase o mesmo nos dois estados). */
      atual.produtos = Math.max(atual.produtos, f.produtos);
      for (const fab of f.fabricantes) atual.fabs.add(fab);
    }
  }
  return Array.from(mapa.values())
    .map(({ fabs, ...f }) => ({ ...f, fabricantes: Array.from(fabs).sort((a, b) => a.localeCompare(b, "pt-BR")) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/* ───────────────────────────── Vencimento do lote mais curto ───────────────────────────── */

/**
 * Dias até a validade do lote mais curto (negativo = já venceu). Null sem lote.
 *
 * Só o lote **vencido** ganha cor na tela: um prazo de "vence em breve" não foi definido pelo
 * negócio, e inventar um limite pintaria de alerta produtos que ninguém considera em risco.
 */
export function diasAteVencer(validade: DiaIso | null, hoje: DiaIso): number | null {
  if (!validade) return null;
  return diasEntre(hoje, validade);
}

/** Itens que vão no pedido (quantidade > 0), do maior valor para o menor — a ordem da aba PEDIDO. */
export function itensDoPedido(mapa: MapaCalculado): LinhaMapa[] {
  return mapa.linhas.filter((l) => l.unidades > 0).sort((a, b) => b.total - a.total || a.produto.codigo - b.produto.codigo);
}

/* ─────────────────────────────────────── Fornecedores ─────────────────────────────────────── */

export interface FornecedorMapa {
  /** Chave do fornecedor: o código, ou o nome quando a consulta não traz código. */
  chave: string;
  codigo: number | null;
  nome: string;
  /** Como a planilha exibe: "NOME - código". */
  rotulo: string;
  produtos: number;
  fabricantes: string[];
}

export function chaveDoFornecedor(p: Pick<ProdutoMapa, "codFornecedor" | "fornecedor">): string {
  return p.codFornecedor != null ? String(p.codFornecedor) : `sem:${p.fornecedor || "(sem fornecedor)"}`;
}

/** Lista de fornecedores do catálogo, em ordem alfabética, com os fabricantes de cada um. */
export function listarFornecedores(produtos: ProdutoMapa[]): FornecedorMapa[] {
  const mapa = new Map<string, FornecedorMapa & { fabs: Set<string> }>();
  for (const p of produtos) {
    const chave = chaveDoFornecedor(p);
    let f = mapa.get(chave);
    if (!f) {
      const nome = p.fornecedor || "(sem fornecedor)";
      f = {
        chave, codigo: p.codFornecedor, nome,
        rotulo: p.codFornecedor != null ? `${nome} - ${p.codFornecedor}` : nome,
        produtos: 0, fabricantes: [], fabs: new Set(),
      };
      mapa.set(chave, f);
    }
    f.produtos++;
    if (p.fabricante) f.fabs.add(p.fabricante);
  }
  return Array.from(mapa.values())
    .map(({ fabs, ...f }) => ({ ...f, fabricantes: Array.from(fabs).sort((a, b) => a.localeCompare(b, "pt-BR")) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Recorte que alimenta o mapa: um ou mais fornecedores e, opcionalmente, alguns fabricantes deles.
 * A curva é calculada sobre o recorte INTEIRO — com dois fornecedores, os dois formam uma curva só,
 * como a segmentação de dados da planilha fazia ao marcar mais de um.
 */
export function recortarProdutos(produtos: ProdutoMapa[], fornecedores: readonly string[], fabricantes: readonly string[] = []): ProdutoMapa[] {
  const forns = new Set(fornecedores);
  const fabs = fabricantes.length ? new Set(fabricantes) : null;
  return produtos.filter((p) => forns.has(chaveDoFornecedor(p)) && (!fabs || fabs.has(p.fabricante)));
}

/* A importação de custos por planilha mora em `shared/importacaoCustos.ts` desde out/2026 (2º
   consumidor: a Formação de Preço). */

/* ─────────────────────────────────── Entradas (consulta 1042) ─────────────────────────────────── */

export interface EntradaMapa {
  dataEntrada: DiaIso | null;
  dataEmissao: DiaIso | null;
  nota: string;
  lote: string;
  quantidade: number;
  precoUnitario: number;
  descontoPerc: number;
  precoFabrica: number;
}
