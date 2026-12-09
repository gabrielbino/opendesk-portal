/**
 * **Relatórios → Vendas por Fabricante** — regras puras.
 *
 * Fonte única das etapas do wizard, da classificação dos movimentos, da agregação e da regra de
 * período. Sem IO: vale no servidor (que agrega) e no cliente (que exibe), e é o que os testes
 * exercitam.
 *
 * ─── Por que AGREGAR é o coração deste módulo ─────────────────────────────────────────────────
 * A consulta `vw_venda` (1036) devolve a venda **linha a linha** — uma linha por nota + série +
 * produto + lote + estabelecimento. Medido em 18/09/2026, chamando a API:
 *
 *   | janela  | fabricantes | resultado                         |
 *   |---------|-------------|-----------------------------------|
 *   | 1 dia   | 138 (todos) | 6.827 linhas · 2,2s · 3,54 MB     |
 *   | 3 dias  | 138         | 20.159 linhas · 4,6s · 10,45 MB   |
 *   | 7 dias  | 138         | ❌ HTTP 500                        |
 *   | 12 meses| 5           | ❌ HTTP 500 (após 37s)             |
 *
 * Ou seja: a consulta **quebra** por volume, e 12 meses × todos os fabricantes projetam ~1,7 milhão
 * de linhas (~880 MB). Nada disso pode trafegar inteiro nem ficar em memória. Daí o desenho:
 * o servidor busca em **fatias** (`fatiarJanela`), agrega cada fatia e **descarta as linhas cruas**;
 * ao navegador vai só o agregado, que são alguns KB.
 *
 * `fundirAgregados` é o que torna o fatiamento possível: ela é **associativa**, então o mesmo código
 * funde as fatias de dias dentro de um bloco, os blocos dentro do período e as duas regiões no
 * Unificado. Um caminho só, testado uma vez.
 */

import { diaSP, fimDoDia, formatarDataBr, inicioDoDia, inicioDoMes } from "./datas";

/* ────────────────────────────── Etapas do wizard ────────────────────────────── */

export const ETAPAS = [
  {
    id: "fabricantes",
    titulo: "Fabricantes",
    pergunta: "Quais fabricantes entram no relatório?",
  },
  { id: "periodo", titulo: "Período", pergunta: "Qual o período?" },
  { id: "relatorio", titulo: "Relatório", pergunta: "Vendas por fabricante" },
] as const;

export type EtapaId = (typeof ETAPAS)[number]["id"];

/* ────────────────────────────── Região ────────────────────────────── */

/**
 * As três visões da tela. `UNIFICADO` **não** é um estabelecimento: é a fusão de SC e RS, feita
 * pela `fundirAgregados`. Buscar as duas regiões separadamente e fundir custa o mesmo que pedir
 * `cod_estabe = "1,2"` — e rende requisições menores (que é onde a consulta quebra) e a troca de
 * aba instantânea depois, porque SC e RS já ficaram no cache.
 */
export const REGIOES = [
  { valor: "SC", rotulo: "SC" },
  { valor: "RS", rotulo: "RS" },
  { valor: "UNIFICADO", rotulo: "Unificado" },
] as const;

export type RegiaoRelatorio = (typeof REGIOES)[number]["valor"];

/** Estabelecimentos que compõem cada visão. */
export function estabelecimentosDa(regiao: RegiaoRelatorio): ("SC" | "RS")[] {
  return regiao === "UNIFICADO" ? ["SC", "RS"] : [regiao];
}

/* ────────────────────────────── Classificação do movimento ────────────────────────────── */

export type TipoMovimento = "venda" | "devolucao" | "bonificacao" | "outro";

/**
 * Classifica o campo `Tipo` da consulta.
 *
 * ⚠️ **A ordem dos testes não é decorativa.** O texto vem do cadastro do ERP e pode chegar composto
 * — "Venda Bonificada", "Devolução de Venda". Procurar "venda" primeiro marcaria essas linhas como
 * venda e o número entraria no KPI errado, sem nada na tela denunciando. Por isso o específico vem
 * antes do geral: bonificação → devolução → venda. Mesma lição do `ehMedicamento` no precificador,
 * onde "NÃO MEDICAMENTO" contém "MEDICAMENTO".
 *
 * Tolera acento, caixa, espaço e plural porque o valor é texto de cadastro, não enum de contrato.
 * Medido em 18/09/2026 (33 mil linhas, todos os fabricantes): só "Venda" e "Devolucao" aparecem
 * hoje; a bonificação virá neste mesmo campo (confirmado pelo negócio), e entra sem mudar código.
 */
export function classificarTipo(tipo: unknown): TipoMovimento {
  const t = normalizar(tipo);
  if (!t) return "outro";
  if (t.includes("bonific")) return "bonificacao";
  if (t.includes("devoluc") || t.includes("devolv")) return "devolucao";
  if (t.includes("venda") || t.includes("vendas")) return "venda";
  return "outro";
}

/** Minúsculas, sem acento e sem espaço duplicado — a forma em que as comparações acontecem. */
function normalizar(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/* ────────────────────────────── Período ────────────────────────────── */

const DIA_MS = 24 * 60 * 60 * 1000;

/*
 * Todo o calendário deste módulo é de SÃO PAULO (o fuso em que o ERP grava `Dat_Emissao`), via
 * `shared/datas.ts`. Foi aqui que o bug do fuso apareceu primeiro (set/2026): com `setHours` o fim
 * do dia 22/09 valia 3h a mais no navegador (BRT) que na VM (UTC), o período de HOJE era recusado
 * como futuro e, pior, o servidor pedia à API um dia que o operador não escolheu.
 */

/**
 * A data mais antiga que o operador pode escolher: o **1º dia do mês corrente**.
 *
 * ⚠️ A regra era "1 ano para trás" e mudou em set/2026, quando o painel virou **gestão à vista**: o
 * que interessa é o mês que está correndo, não a série histórica. Isso encolhe MUITO o pior caso
 * (de ~1,7 milhão de linhas para ~200 mil), mas **não dispensa o fatiamento** — um mês inteiro com
 * todos os fabricantes segue muito acima do teto de ~25 mil linhas por requisição.
 */
export function inicioDoMesCorrente(agora: number): number {
  return inicioDoMes(agora);
}

export interface Periodo {
  de: number | null;
  ate: number | null;
}

export interface OpcoesPeriodo {
  /**
   * Sem o teto do mês corrente (nov/2026, pedido do negócio): **admin** escolhe qualquer período,
   * para análise retroativa. Futuro e fim antes do início seguem recusados — essas não são regra
   * de negócio, são período sem sentido. ⚠️ Período longo é LENTO (um ano × todos os fabricantes
   * são ~70 blocos de 5 dias), mas funciona: o fatiamento e a agregação por callback existem
   * justamente para isso (ver a medição no topo do arquivo).
   */
  livre?: boolean;
}

/** Quem escolhe período livre. Ponto único lido pela tela e pelo servidor. */
export function periodoLivrePara(user: { role: string } | null | undefined): boolean {
  return user?.role === "admin";
}

export type ErroPeriodo = {
  /** Em qual campo o balão de alerta se ancora. */
  campo: "de" | "ate";
  mensagem: string;
};

/**
 * Valida o período escolhido. Devolve `null` quando está tudo certo.
 *
 * A regra do negócio (set/2026) é **no máximo o mês corrente**: o painel é de gestão à vista, então
 * a janela vai do 1º dia do mês até hoje. Repare que ela se expressa só pelas **duas bordas** — não
 * há regra de "tamanho máximo" a somar: com o início preso ao 1º do mês e o fim preso a hoje, o
 * intervalo máximo cai sozinho, sem um terceiro número que o operador teria de adivinhar.
 */
export function validarPeriodo(
  periodo: Periodo,
  agora: number,
  opcoes: OpcoesPeriodo = {},
): ErroPeriodo | null {
  const { de, ate } = periodo;
  if (de == null || ate == null) return null; // incompleto ainda não é inválido

  if (!opcoes.livre && de < inicioDoMesCorrente(agora)) {
    return {
      campo: "de",
      mensagem: `O relatório cobre apenas o mês corrente — a partir de ${formatarDataBr(inicioDoMesCorrente(agora))}.`,
    };
  }
  if (ate > fimDoDia(agora)) {
    return { campo: "ate", mensagem: "A data final não pode ser no futuro." };
  }
  if (ate < de) {
    return { campo: "ate", mensagem: "A data final é anterior à inicial." };
  }
  return null;
}

/** O período está completo e válido (é o que libera o Continuar). */
export function periodoPronto(periodo: Periodo, agora: number, opcoes: OpcoesPeriodo = {}): boolean {
  return (
    periodo.de != null && periodo.ate != null && validarPeriodo(periodo, agora, opcoes) === null
  );
}

/* ────────────────────────────── Fatiamento ────────────────────────────── */

/**
 * Dias por requisição à consulta.
 *
 * **Medido em 18/09/2026**, 138 fabricantes com `cod_estabe = 1`: 3 dias = 13.085 linhas (6,8 MB) ·
 * **7 dias = 25.702 linhas (13,3 MB), passa** · 14 dias = ❌ HTTP 500. Sem o `cod_estabe` (as duas
 * regiões juntas) o teto era menor: 3 dias passavam e 7 já quebravam.
 *
 * **5 e não 7**, embora 7 tenha passado: a medição é de uma semana comum, e o limite real está entre
 * 7 e 14 dias. Uma semana de pico (fim de mês, campanha) pode empurrar 7 dias para cima do teto, e
 * rodar no limite trocaria requisições a menos por falhas frequentes. Em 5 dias a fatia típica fica
 * em ~18 mil linhas, dentro da faixa provada, e ainda assim são **40% menos requisições** que em 3.
 *
 * Fatia que falhar mesmo assim é dividida ao meio pelo servidor, até o dia isolado — então o custo
 * de errar esta constante para cima é uma requisição perdida, não um relatório perdido.
 */
export const DIAS_POR_FATIA = 5;

export interface Fatia {
  de: number;
  ate: number;
}

/** Quebra o intervalo em fatias de no máximo `dias`, cobrindo-o por inteiro e sem sobreposição. */
export function fatiarJanela(de: number, ate: number, dias = DIAS_POR_FATIA): Fatia[] {
  if (ate < de) return [];
  const passo = Math.max(1, Math.trunc(dias));
  const fatias: Fatia[] = [];
  let inicio = inicioDoDia(de);
  const fim = fimDoDia(ate);
  while (inicio <= fim) {
    const proximo = inicioDoDia(inicio + passo * DIA_MS);
    fatias.push({ de: inicio, ate: Math.min(fimDoDia(proximo - DIA_MS), fim) });
    inicio = proximo;
  }
  return fatias;
}

/**
 * Quebra o período nos **blocos** que o cliente percorre um a um — a unidade de progresso na tela e
 * a unidade de cache no servidor.
 *
 * ⚠️ **O bloco era o MÊS e passou a ser a fatia** (set/2026), quando o período foi limitado ao mês
 * corrente: com o teto de um mês, "um bloco por mês" daria sempre **um** bloco, e o cliente faria
 * uma única chamada de ~1 minuto — exatamente a requisição longa que o fatiamento existe para
 * evitar, e sem progresso nenhum para mostrar enquanto isso.
 *
 * As bordas são **alinhadas ao 1º do mês**, não ao início do período escolhido. Isso é o que
 * preserva o cache: pedir "01/09 a 20/09" depois de "01/09 a 18/09" reaproveita todos os blocos
 * fechados e só busca o último. Alinhar ao `de` deslocaria as bordas a cada escolha e nenhum bloco
 * seria reaproveitado.
 *
 * O primeiro e o último bloco são **recortados** para não passar das pontas do período: buscar além
 * delas traria linhas de fora e o total mentiria.
 */
export function blocosDoPeriodo(de: number, ate: number): Fatia[] {
  if (ate < de) return [];
  const inicioPeriodo = inicioDoDia(de);
  const fimPeriodo = fimDoDia(ate);
  const blocos: Fatia[] = [];

  let borda = inicioDoMes(de);
  while (borda <= fimPeriodo) {
    const proxima = inicioDoDia(borda + DIAS_POR_FATIA * DIA_MS);
    const fimDoBloco = Math.min(fimDoDia(proxima - DIA_MS), fimPeriodo);
    if (fimDoBloco >= inicioPeriodo) {
      blocos.push({ de: Math.max(borda, inicioPeriodo), ate: fimDoBloco });
    }
    borda = proxima;
  }
  return blocos;
}

/* ────────────────────────────── Presets do seletor de data ────────────────────────────── */

export interface PresetPeriodo {
  rotulo: string;
  intervalo: (agora: number) => { de: number; ate: number };
}

/**
 * Atalhos do seletor de data, **todos dentro do mês corrente** por construção.
 *
 * Os presets genéricos do projeto (`PERIODOS`: 7/30/90 dias, todo o histórico) não servem aqui —
 * 30 e 90 dias caem fora do mês e "todo o histórico" não tem início. Oferecer um atalho que a
 * própria tela recusa em seguida é pior que não oferecer.
 *
 * ⚠️ "Últimos 7 dias" é **grampeado** no 1º do mês: no dia 3, ele vale 01→03. O rótulo do gatilho
 * mostra o intervalo real ("01/09 – 03/09"), então o operador vê o que aconteceu — e a alternativa
 * (desabilitar o atalho na primeira semana) esconderia o caminho justamente quando ele é mais útil.
 */
export const PRESETS_PERIODO: readonly PresetPeriodo[] = [
  {
    rotulo: "Hoje",
    intervalo: (agora) => ({ de: inicioDoDia(agora), ate: fimDoDia(agora) }),
  },
  {
    rotulo: "Últimos 7 dias",
    intervalo: (agora) => ({
      de: Math.max(inicioDoDia(agora - 6 * DIA_MS), inicioDoMesCorrente(agora)),
      ate: fimDoDia(agora),
    }),
  },
  {
    rotulo: "Mês atual",
    intervalo: (agora) => ({ de: inicioDoMesCorrente(agora), ate: fimDoDia(agora) }),
  },
];

/**
 * Atalhos de quem tem período livre (admin): os mesmos, sem o grampo no 1º do mês, mais o mês
 * anterior fechado — o primeiro período que a regra do mês corrente não alcança.
 */
export const PRESETS_PERIODO_LIVRE: readonly PresetPeriodo[] = [
  PRESETS_PERIODO[0],
  {
    rotulo: "Últimos 7 dias",
    intervalo: (agora) => ({ de: inicioDoDia(agora - 6 * DIA_MS), ate: fimDoDia(agora) }),
  },
  PRESETS_PERIODO[2],
  {
    rotulo: "Mês anterior",
    intervalo: (agora) => {
      const inicioAtual = inicioDoMesCorrente(agora);
      return { de: inicioDoMes(inicioAtual - DIA_MS), ate: fimDoDia(inicioAtual - DIA_MS) };
    },
  },
];

/* ────────────────────────────── Agregação ────────────────────────────── */

/** Uma linha da consulta 1036, já normalizada pela borda (`server/erpQueries.ts`). */
export interface VendaLinha {
  codPedido: number | null;
  codFabricante: number | null;
  nomeFabricante: string;
  qtdProduto: number;
  razaoSocial: string;
  cidade: string;
  estado: string;
  codCliente: number | null;
  serNota: string;
  codVendedor: number | null;
  nomeVendedor: string;
  numNota: number | null;
  tipo: string;
  codEstabe: number | null;
  datEmissao: string;
  codProduto: number | null;
  cnpj: string;
  descricaoProduto: string;
  codLote: string;
  valorLiquido: number;
}

/**
 * Acumulador de uma dimensão (ou do total). Os três movimentos ficam **separados** de propósito:
 * guardar só o líquido fecharia a porta para "quanto foi devolvido deste produto?" sem refazer a
 * busca inteira — e são só seis números.
 */
export interface Acumulado {
  vlVenda: number;
  vlDevolucao: number;
  vlBonificacao: number;
  qtVenda: number;
  qtDevolucao: number;
  qtBonificacao: number;
}

export const ACUMULADO_VAZIO: Acumulado = {
  vlVenda: 0,
  vlDevolucao: 0,
  vlBonificacao: 0,
  qtVenda: 0,
  qtDevolucao: 0,
  qtBonificacao: 0,
};

/** Entrada de uma dimensão: o acumulado mais o rótulo legível. */
export interface EntradaDimensao extends Acumulado {
  chave: string;
  rotulo: string;
}

export type Dimensao = Record<string, EntradaDimensao>;

/**
 * O agregado de um recorte qualquer — uma fatia, um mês, o período inteiro, uma região ou as duas.
 *
 * ⚠️ **Os distintos viajam como LISTA de id, não como contagem.** Contagem não é somável: o cliente
 * que compra todo mês seria contado doze vezes na positivação, e o número sairia inflado sem nada
 * denunciando. A união dos ids é a única forma correta de fundir — e é por isso que este agregado
 * fica no **servidor**, que funde tudo e manda ao navegador só os KPIs e os tops já prontos.
 */
export interface AgregadoVendas {
  total: Acumulado;
  porFabricante: Dimensao;
  porProduto: Dimensao;
  porCliente: Dimensao;
  porVendedor: Dimensao;
  porDia: Dimensao;
  /** Ids distintos, para os KPIs que contam "quantos diferentes". */
  pedidos: number[];
  produtos: number[];
  clientes: number[];
  /** Linhas lidas da consulta — o volume que o relatório atravessou. */
  linhas: number;
}

export function agregadoVazio(): AgregadoVendas {
  return {
    total: { ...ACUMULADO_VAZIO },
    porFabricante: {},
    porProduto: {},
    porCliente: {},
    porVendedor: {},
    porDia: {},
    pedidos: [],
    produtos: [],
    clientes: [],
    linhas: 0,
  };
}

function somarNo(alvo: Acumulado, tipo: TipoMovimento, valor: number, qtd: number): void {
  if (tipo === "venda") {
    alvo.vlVenda += valor;
    alvo.qtVenda += qtd;
  } else if (tipo === "devolucao") {
    alvo.vlDevolucao += valor;
    alvo.qtDevolucao += qtd;
  } else if (tipo === "bonificacao") {
    alvo.vlBonificacao += valor;
    alvo.qtBonificacao += qtd;
  }
  /* "outro" entra na contagem de linhas mas em nenhum KPI: preferimos um total que não fecha com a
     soma dos três a atribuir a um balde um movimento que ninguém classificou. */
}

function acumularDimensao(
  dim: Dimensao,
  chave: string | number | null,
  rotulo: string,
  tipo: TipoMovimento,
  valor: number,
  qtd: number,
): void {
  if (chave == null || chave === "") return;
  const k = String(chave);
  const atual = (dim[k] ??= { chave: k, rotulo: rotulo || k, ...ACUMULADO_VAZIO });
  /* O rótulo mais recente vence só quando o atual está vazio: razão social muda de grafia entre
     notas, e trocar a cada linha faria o mesmo cliente "piscar" de nome entre duas execuções. */
  if (!atual.rotulo && rotulo) atual.rotulo = rotulo;
  somarNo(atual, tipo, valor, qtd);
}

/** Percorre as linhas cruas UMA vez e devolve o agregado. É aqui que as linhas deixam de existir. */
export function agregarLinhas(linhas: VendaLinha[]): AgregadoVendas {
  const ag = agregadoVazio();
  const pedidos = new Set<number>();
  const produtos = new Set<number>();
  const clientes = new Set<number>();

  for (const l of linhas) {
    const tipo = classificarTipo(l.tipo);
    const valor = Number.isFinite(l.valorLiquido) ? l.valorLiquido : 0;
    const qtd = Number.isFinite(l.qtdProduto) ? l.qtdProduto : 0;

    ag.linhas++;
    somarNo(ag.total, tipo, valor, qtd);

    acumularDimensao(ag.porFabricante, l.codFabricante, l.nomeFabricante, tipo, valor, qtd);
    acumularDimensao(ag.porProduto, l.codProduto, l.descricaoProduto, tipo, valor, qtd);
    acumularDimensao(ag.porCliente, l.codCliente, l.razaoSocial, tipo, valor, qtd);
    acumularDimensao(ag.porVendedor, l.codVendedor, l.nomeVendedor, tipo, valor, qtd);
    acumularDimensao(ag.porDia, l.datEmissao, l.datEmissao, tipo, valor, qtd);

    /* Mix e positivação são sobre VENDER: quem só devolveu não positivou, e produto que só apareceu
       numa devolução não faz parte do mix vendido no período. */
    if (tipo === "venda") {
      if (l.codPedido != null) pedidos.add(l.codPedido);
      if (l.codProduto != null) produtos.add(l.codProduto);
      if (l.codCliente != null) clientes.add(l.codCliente);
    }
  }

  ag.pedidos = Array.from(pedidos);
  ag.produtos = Array.from(produtos);
  ag.clientes = Array.from(clientes);
  return ag;
}

function fundirAcumulado(a: Acumulado, b: Acumulado): Acumulado {
  return {
    vlVenda: a.vlVenda + b.vlVenda,
    vlDevolucao: a.vlDevolucao + b.vlDevolucao,
    vlBonificacao: a.vlBonificacao + b.vlBonificacao,
    qtVenda: a.qtVenda + b.qtVenda,
    qtDevolucao: a.qtDevolucao + b.qtDevolucao,
    qtBonificacao: a.qtBonificacao + b.qtBonificacao,
  };
}

function fundirDimensao(a: Dimensao, b: Dimensao): Dimensao {
  const saida: Dimensao = {};
  for (const [k, v] of Object.entries(a)) saida[k] = { ...v };
  for (const [k, v] of Object.entries(b)) {
    const atual = saida[k];
    saida[k] = atual
      ? { chave: k, rotulo: atual.rotulo || v.rotulo, ...fundirAcumulado(atual, v) }
      : { ...v };
  }
  return saida;
}

/**
 * Funde dois agregados. **Associativa e comutativa** — é o que permite usar o mesmo código para
 * juntar fatias de dias, blocos de meses e as duas regiões do Unificado.
 */
export function fundirAgregados(a: AgregadoVendas, b: AgregadoVendas): AgregadoVendas {
  return {
    total: fundirAcumulado(a.total, b.total),
    porFabricante: fundirDimensao(a.porFabricante, b.porFabricante),
    porProduto: fundirDimensao(a.porProduto, b.porProduto),
    porCliente: fundirDimensao(a.porCliente, b.porCliente),
    porVendedor: fundirDimensao(a.porVendedor, b.porVendedor),
    porDia: fundirDimensao(a.porDia, b.porDia),
    pedidos: Array.from(new Set([...a.pedidos, ...b.pedidos])),
    produtos: Array.from(new Set([...a.produtos, ...b.produtos])),
    clientes: Array.from(new Set([...a.clientes, ...b.clientes])),
    linhas: a.linhas + b.linhas,
  };
}

/** Funde uma lista inteira (vazia → agregado vazio). */
export function fundirTodos(agregados: AgregadoVendas[]): AgregadoVendas {
  return agregados.reduce(fundirAgregados, agregadoVazio());
}

/* ────────────────────────────── KPIs ────────────────────────────── */

/** Valor que de fato ficou: venda menos devolução (decisão do negócio, set/2026). */
export function valorLiquido(a: Acumulado): number {
  return a.vlVenda - a.vlDevolucao;
}

export interface KpisVendas {
  /** Venda − devolução, em R$. */
  valorVendido: number;
  /**
   * Venda **bruta**, em R$ (sem abater devolução).
   *
   * Não é KPI de tela — é o **denominador honesto** das proporções de devolução e bonificação. Com
   * o líquido no lugar dele, a conta se contradiz: num dia em que a devolução supera a venda o
   * líquido é negativo, e "devolvido ÷ líquido" daria percentual negativo. Contra o bruto a leitura
   * continua verdadeira ("quanto do que saiu voltou"), mesmo nesse dia.
   */
  valorBruto: number;
  /** Valor líquido ÷ pedidos distintos. Sem pedido, `null` — não é zero, é indefinido. */
  ticketMedio: number | null;
  /** Unidades vendidas (soma de `Qtd_Produto`). */
  totalProdutos: number;
  /** Unidades devolvidas / bonificadas — o **valor** delas está em `valorDevolvido`/`valorBonificado`. */
  totalDevolvidos: number;
  totalBonificados: number;
  /**
   * Devolução e bonificação em **R$**.
   *
   * O painel mostra o dinheiro, não a quantidade (decisão do negócio, set/2026): 100 unidades
   * devolvidas não dizem se o prejuízo foi de R$ 200 ou de R$ 20 mil, e é essa a pergunta de quem
   * decide. A quantidade continua exposta acima, e a tela a leva para o sublabel.
   */
  valorDevolvido: number;
  valorBonificado: number;
  /** Produtos diferentes vendidos. */
  mix: number;
  /** Clientes diferentes que compraram. */
  positivacao: number;
  /** Pedidos distintos — o denominador do ticket, exposto para o sublabel. */
  pedidos: number;
  linhas: number;
}

export function kpisDoAgregado(ag: AgregadoVendas): KpisVendas {
  const pedidos = ag.pedidos.length;
  const valorVendido = valorLiquido(ag.total);
  return {
    valorVendido,
    valorBruto: ag.total.vlVenda,
    ticketMedio: pedidos > 0 ? valorVendido / pedidos : null,
    totalProdutos: ag.total.qtVenda,
    totalDevolvidos: ag.total.qtDevolucao,
    totalBonificados: ag.total.qtBonificacao,
    valorDevolvido: ag.total.vlDevolucao,
    valorBonificado: ag.total.vlBonificacao,
    mix: ag.produtos.length,
    positivacao: ag.clientes.length,
    pedidos,
    linhas: ag.linhas,
  };
}

/* ────────────────────────────── Tops ────────────────────────────── */

export const TAMANHO_TOP = 5;

export interface ItemTop {
  chave: string;
  rotulo: string;
  /** Valor líquido — o critério do ranking (decisão do negócio). */
  valor: number;
  /** Unidades vendidas, mostradas junto do valor. */
  qtd: number;
}

/**
 * Os N maiores de uma dimensão, por valor líquido.
 *
 * Desempate pelo rótulo para a ordem ser **estável**: sem isso, dois clientes com o mesmo valor
 * trocariam de posição entre duas execuções do mesmo relatório, e o operador julgaria o painel
 * instável quando nada mudou.
 */
export function topDaDimensao(dim: Dimensao, n = TAMANHO_TOP): ItemTop[] {
  return Object.values(dim)
    .map((e) => ({ chave: e.chave, rotulo: e.rotulo, valor: valorLiquido(e), qtd: e.qtVenda }))
    .filter((e) => e.valor !== 0 || e.qtd !== 0)
    .sort((a, b) => b.valor - a.valor || a.rotulo.localeCompare(b.rotulo, "pt-BR"))
    .slice(0, n);
}

/**
 * Série **diária** em ordem cronológica.
 *
 * ⚠️ Era MENSAL até set/2026. Com o período limitado ao mês corrente, a série mensal passaria a ter
 * sempre um ponto — um gráfico que nunca renderiza. O dia é a granularidade que um painel de gestão
 * à vista pede: mostra como o mês está andando.
 *
 * A chave é `Dat_Emissao` no formato `YYYY-MM-DD`, que **ordena como texto** — nada de `new Date`
 * por linha só para ordenar.
 */
export function serieDiaria(ag: AgregadoVendas): { dia: string; rotulo: string; valor: number; qtd: number }[] {
  return Object.values(ag.porDia)
    .sort((a, b) => a.chave.localeCompare(b.chave))
    .map((e) => ({
      dia: e.chave,
      rotulo: rotuloDia(e.chave),
      valor: valorLiquido(e),
      qtd: e.qtVenda,
    }));
}

/** `"2026-09-18"` → `"18/09"`. Valor inesperado volta como veio (não inventamos data). */
export function rotuloDia(dia: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia);
  return m ? `${m[3]}/${m[2]}` : dia;
}

export interface CoberturaPeriodo {
  /** Primeiro e último dia COM movimento; `null` quando não houve nenhum. */
  primeiro: string | null;
  ultimo: string | null;
  /**
   * O movimento cobre menos que o período pedido — sobrou dia vazio no começo, no fim, ou nos dois.
   *
   * ⚠️ **Não é problema, e a tela não deve tratar como tal.** Fim de semana, feriado e o dia
   * corrente antes do primeiro faturamento são todos dias legítimos sem lançamento. O painel diz o
   * intervalo realmente coberto justamente para a ausência não parecer defeito.
   */
  parcial: boolean;
}

/**
 * Até onde o movimento de fato vai, dentro do período que o operador pediu.
 *
 * 📌 A série já **omite** os dias sem lançamento (é o `porDia`, que só ganha chave quando há linha)
 * — medido em produção: pedindo 08→18/09 ela devolve `08 09 10 11 14 15 16 17 18`, sem o sábado 12
 * nem o domingo 13. Esta função não filtra nada; ela só torna o recorte **legível** para a tela.
 */
export function coberturaDaSerie(
  dias: readonly { dia: string }[],
  periodo: { de: number; ate: number },
): CoberturaPeriodo {
  if (dias.length === 0) return { primeiro: null, ultimo: null, parcial: true };
  const primeiro = dias[0]!.dia;
  const ultimo = dias[dias.length - 1]!.dia;
  /* Comparação por TEXTO: `YYYY-MM-DD` ordena sozinho, e os dois lados nascem no mesmo formato. */
  const parcial = primeiro > diaSP(periodo.de) || ultimo < diaSP(periodo.ate);
  return { primeiro, ultimo, parcial };
}

/* ────────────────────────────── Resultado enviado à tela ────────────────────────────── */

/**
 * O que o navegador recebe: KPIs, tops e séries **já prontos**. Alguns KB — as listas de id e as
 * dimensões inteiras ficam no servidor.
 */
export interface RelatorioVendas {
  kpis: KpisVendas;
  topProdutos: ItemTop[];
  topClientes: ItemTop[];
  topVendedores: ItemTop[];
  porFabricante: ItemTop[];
  serieDiaria: { dia: string; rotulo: string; valor: number; qtd: number }[];
}

/**
 * **Não houve lançamento nenhum** no período e nos fabricantes escolhidos.
 *
 * Lê `linhas`, e não o valor: um dia com uma venda pequena e uma devolução maior fecha em **valor
 * negativo** — isso é movimento, e chamá-lo de "sem movimento" esconderia a devolução. Medido em
 * produção (21/09/2026): 2 lançamentos, líquido de −R$ 113,75.
 *
 * Predicado em vez de `kpis.linhas === 0` espalhado: quem desenha a tela não deveria precisar saber
 * qual campo responde a essa pergunta.
 */
export function semMovimento(relatorio: RelatorioVendas): boolean {
  return relatorio.kpis.linhas === 0;
}

export function montarRelatorio(ag: AgregadoVendas): RelatorioVendas {
  return {
    kpis: kpisDoAgregado(ag),
    topProdutos: topDaDimensao(ag.porProduto),
    topClientes: topDaDimensao(ag.porCliente),
    topVendedores: topDaDimensao(ag.porVendedor),
    /* Fabricantes sem corte: o operador escolheu quais entram, então a lista é do tamanho da
       escolha dele — e é a leitura que explica de onde veio o total. */
    porFabricante: topDaDimensao(ag.porFabricante, Number.MAX_SAFE_INTEGER),
    serieDiaria: serieDiaria(ag),
  };
}

/* ────────────────────────────── Export ────────────────────────────── */

/**
 * Teto de linhas do export detalhado.
 *
 * O `.xlsx` **não comporta** mais que 1.048.576 linhas — é limite do formato, não escolha nossa — e
 * muito antes disso o processo do servidor estouraria a memória montando a planilha. Acima deste
 * número o botão explica quanto passou, em vez de entregar um arquivo truncado em silêncio, que é
 * o modo de falhar que ninguém percebe.
 */
export const MAX_LINHAS_EXPORT = 300_000;

/** Coluna do export. `formato: "dia"` = vai como DATA de verdade na planilha (`celulaDia`). */
interface ColunaExport {
  campo: keyof VendaLinha;
  rotulo: string;
  formato?: "dia";
}

export const COLUNAS_EXPORT = [
  { campo: "datEmissao", rotulo: "Emissão", formato: "dia" },
  { campo: "tipo", rotulo: "Tipo" },
  { campo: "codEstabe", rotulo: "Estabelecimento" },
  { campo: "estado", rotulo: "UF" },
  { campo: "codFabricante", rotulo: "Cód. fabricante" },
  { campo: "nomeFabricante", rotulo: "Fabricante" },
  { campo: "codProduto", rotulo: "Cód. produto" },
  { campo: "descricaoProduto", rotulo: "Produto" },
  { campo: "codLote", rotulo: "Lote" },
  { campo: "qtdProduto", rotulo: "Qtd." },
  { campo: "valorLiquido", rotulo: "Valor líquido" },
  { campo: "codPedido", rotulo: "Pedido" },
  { campo: "numNota", rotulo: "Nota" },
  { campo: "serNota", rotulo: "Série" },
  { campo: "codCliente", rotulo: "Cód. cliente" },
  { campo: "razaoSocial", rotulo: "Cliente" },
  { campo: "cnpj", rotulo: "CNPJ" },
  { campo: "cidade", rotulo: "Cidade" },
  { campo: "codVendedor", rotulo: "Cód. vendedor" },
  { campo: "nomeVendedor", rotulo: "Vendedor" },
] as const satisfies readonly ColunaExport[];
