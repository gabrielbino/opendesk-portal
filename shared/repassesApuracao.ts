/**
 * Apuração mensal do repasse (nov/2026, passo 2) — regras PURAS entre as consultas do ERP e o motor
 * (`apurarPeriodo`, shared/repassesRegras.ts). Ver docs/repasses-handoff.md.
 *
 * Decisões que este arquivo carrega:
 * - **Período**: o mês de calendário recortado pela vigência; contrato de apuração trimestral junta
 *   três meses a partir do mês de início da vigência.
 * - **Compra entra no mês da EMISSÃO da nota** ("compras faturadas", leitura A23 até a resposta).
 * - **Devolução entra no mês da ENTRADA** (`Dat_Entrada`) e abate a linha da **venda de origem**:
 *   a entrega é D+1, então a compra do dia 30 pode voltar no dia 1º — contar pela entrada não deixa
 *   devolução nenhuma de fora e não reabre mês já pago (proposta aprovada em 13/11/2026).
 * - **Toda devolução desconta**, de qualquer motivo (A24, respondida em 13/11/2026).
 * - Devolução lançada depois do FECHAMENTO do mês dela abate no próximo mês aberto (acerto).
 */
import { soDigitos } from "./cnpj";
import { ehDiaIso, somarDias, somarMeses, ultimoDiaDoMes, type DiaIso } from "./datas";
import { parseNumeroBr } from "./numeroBr";
import type { Ambiguidade, ClasseProduto, ItemCompra, Periodo, RegrasDocumento, ResultadoApuracao } from "./repassesRegras";

/* ────────────────────────────── Leituras globais ────────────────────────────── */

/**
 * Leituras que valem para TODOS os contratos e ainda esperam resposta. A memória mostra no topo de
 * toda apuração, porque o número depende delas.
 */
export const LEITURAS_DA_APURACAO: Ambiguidade[] = [
  {
    codigo: "A23",
    pergunta: "\"Compras faturadas\" no mês: pela emissão da nota ou pela data do pedido?",
    leitura: "Pela emissão da nota (é o que \"faturadas\" diz).",
  },
  {
    codigo: "A25",
    pergunta: "O repasse é arredondado em cada linha ou só no total?",
    leitura: "Em cada linha, e o total é a soma do que aparece (o Trade arredonda só no total: pode dar 1 centavo).",
  },
];

/* ────────────────────────────── Linhas do ERP ────────────────────────────── */

/** Um item de nota de venda (`repasses_compras`). */
export interface CompraErp {
  cnpj: string;
  serie: string;
  nota: number;
  emissao: DiaIso;
  codProduto: number;
  descricao: string;
  codFabricante: number | null;
  politica: string | null;
  valor: number;
}

/** Um item de nota de devolução de cliente (`repasses_devolucoes`). */
export interface DevolucaoErp {
  cnpj: string;
  protocolo: number;
  nota: number | null;
  entrada: DiaIso;
  motivo: string | null;
  codProduto: number;
  valor: number;
  /** Nota de venda de origem, quando a consulta traz (`serie_origem`/`nota_origem`). */
  serieOrigem: string | null;
  notaOrigem: number | null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : parseNumeroBr(v);
  return n != null && Number.isFinite(n) ? n : null;
};
const inteiro = (v: unknown): number | null => {
  const n = num(v);
  return n != null && Number.isInteger(n) ? n : null;
};
const texto = (v: unknown): string | null => {
  const s = v == null ? "" : String(v).trim();
  return s ? s : null;
};
const dia = (v: unknown): DiaIso | null => {
  const s = texto(v)?.slice(0, 10) ?? null;
  return s && ehDiaIso(s) ? s : null;
};

/** Linha da `repasses_compras` → compra. `null` = linha sem o mínimo (produto, data, valor). */
export function lerCompra(r: Record<string, unknown>, cnpj: string): CompraErp | null {
  const codProduto = inteiro(r.cod_produto);
  const emissao = dia(r.dat_emissao);
  const valor = num(r.valor);
  const nota = inteiro(r.nota);
  if (codProduto == null || emissao == null || valor == null || nota == null) return null;
  return {
    cnpj: soDigitos(cnpj),
    serie: texto(r.serie) ?? "",
    nota,
    emissao,
    codProduto,
    descricao: texto(r.descricao) ?? `Produto ${codProduto}`,
    codFabricante: inteiro(r.cod_fabricante),
    politica: texto(r.politica),
    valor,
  };
}

/** Linha da `repasses_devolucoes` → devolução. */
export function lerDevolucao(r: Record<string, unknown>, cnpj: string): DevolucaoErp | null {
  const protocolo = inteiro(r.protocolo);
  const codProduto = inteiro(r.cod_produto);
  const entrada = dia(r.dat_entrada);
  const valor = num(r.valor);
  if (protocolo == null || codProduto == null || entrada == null || valor == null) return null;
  return {
    cnpj: soDigitos(cnpj),
    protocolo,
    nota: inteiro(r.nota),
    entrada,
    motivo: texto(r.cod_motivo),
    codProduto,
    valor,
    serieOrigem: texto(r.serie_origem),
    notaOrigem: inteiro(r.nota_origem),
  };
}

/* ────────────────────────────── Períodos ────────────────────────────── */

export interface Intervalo {
  inicio: DiaIso;
  fim: DiaIso;
}

export interface PeriodoApuracao extends Intervalo {
  /** Os meses do período, já recortados pela vigência (1 no mensal, até 3 no trimestral). */
  meses: Intervalo[];
  rotulo: string;
}

const NOMES_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "2026-10" → rótulo "out/2026". */
export function rotuloDoMes(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return `${NOMES_MES[m - 1]}/${a}`;
}

export const mesDoDia = (d: DiaIso) => d.slice(0, 7);

function intervaloDoMes(mes: string): Intervalo {
  const [a, m] = mes.split("-").map(Number);
  return { inicio: `${mes}-01`, fim: `${mes}-${String(ultimoDiaDoMes(a, m)).padStart(2, "0")}` };
}

/**
 * Os períodos de apuração da vigência, em ordem. Mês parcial (vigência começando no dia 15) é
 * recortado: compra antes do início não conta.
 */
export function periodosDoContrato(vigenciaInicio: DiaIso, vigenciaFim: DiaIso, apuracao: Periodo): PeriodoApuracao[] {
  const meses: Intervalo[] = [];
  for (let m = mesDoDia(vigenciaInicio); m <= mesDoDia(vigenciaFim); m = mesDoDia(somarMeses(`${m}-01`, 1))) {
    const i = intervaloDoMes(m);
    meses.push({ inicio: i.inicio < vigenciaInicio ? vigenciaInicio : i.inicio, fim: i.fim > vigenciaFim ? vigenciaFim : i.fim });
  }
  const tamanho = apuracao === "trimestral" ? 3 : 1;
  const periodos: PeriodoApuracao[] = [];
  for (let i = 0; i < meses.length; i += tamanho) {
    const grupo = meses.slice(i, i + tamanho);
    const primeiro = mesDoDia(grupo[0].inicio);
    const ultimo = mesDoDia(grupo[grupo.length - 1].inicio);
    periodos.push({
      inicio: grupo[0].inicio,
      fim: grupo[grupo.length - 1].fim,
      meses: grupo,
      rotulo: primeiro === ultimo ? rotuloDoMes(primeiro) : `${rotuloDoMes(primeiro)} a ${rotuloDoMes(ultimo)}`,
    });
  }
  return periodos;
}

/** O período que contém o mês ("2026-10"), ou null se o mês está fora da vigência. */
export function periodoDoMes(periodos: PeriodoApuracao[], mes: string): PeriodoApuracao | null {
  return periodos.find((p) => p.meses.some((m) => mesDoDia(m.inicio) === mes)) ?? null;
}

/** O período terminou? (Só se fecha o que acabou: mês corrente ainda recebe compra.) */
export const periodoEncerrado = (p: Intervalo, hoje: DiaIso) => p.fim < hoje;

/* ────────────────────────────── Itens ────────────────────────────── */

/** Como a classificação de um produto chega ao montador (Classificação de Fornecedores). */
export interface ProdutoClassificado {
  classe: ClasseProduto | null;
  codFabricante: number | null;
  descricao: string;
}

/** De onde saiu a política que decide a linha de uma devolução. */
export type OrigemDaPolitica = "nota_de_origem" | "ultima_compra" | "nao_encontrada";

export const ROTULO_ORIGEM_POLITICA: Record<OrigemDaPolitica, string> = {
  nota_de_origem: "pela nota de venda de origem",
  ultima_compra: "pela última compra do produto antes da devolução",
  nao_encontrada: "venda de origem não encontrada: tratada como fora de OL",
};

/** Devolução já resolvida para a apuração, com o caminho até a linha. */
export interface DevolucaoApurada extends DevolucaoErp {
  politica: string | null;
  origemPolitica: OrigemDaPolitica;
  /** Rótulo do período FECHADO a que pertencia, quando é acerto. */
  acertoDe: string | null;
}

const naJanela = (d: DiaIso, j: Intervalo) => d >= j.inicio && d <= j.fim;

/**
 * A política da venda de origem: a da nota de origem quando a consulta traz; senão a da última
 * compra do MESMO produto pela MESMA loja até o dia da devolução (a mais comum: devolução de entrega
 * recém-feita). Nunca uma compra posterior à devolução.
 */
export function politicaDaOrigem(d: DevolucaoErp, compras: CompraErp[]): { politica: string | null; origem: OrigemDaPolitica } {
  if (d.notaOrigem != null) {
    const daNota = compras.find(
      (c) => c.cnpj === d.cnpj && c.nota === d.notaOrigem && c.codProduto === d.codProduto && (d.serieOrigem == null || c.serie === d.serieOrigem),
    );
    if (daNota) return { politica: daNota.politica, origem: "nota_de_origem" };
  }
  const anteriores = compras
    .filter((c) => c.cnpj === d.cnpj && c.codProduto === d.codProduto && c.emissao <= d.entrada)
    .sort((a, b) => (a.emissao < b.emissao ? 1 : a.emissao > b.emissao ? -1 : b.nota - a.nota));
  if (anteriores.length) return { politica: anteriores[0].politica, origem: "ultima_compra" };
  return { politica: null, origem: "nao_encontrada" };
}

export interface ItensDoPeriodo {
  /** Um array por mês do período, como o motor espera. */
  meses: ItemCompra[][];
  devolucoes: DevolucaoApurada[];
}

/**
 * Compras e devoluções → itens do motor. Compras são somadas por loja × produto × política (o que a
 * memória lista); cada devolução vira um item próprio, com o protocolo, na linha da venda de origem.
 * `compras` pode trazer a janela com folga: só entra o que foi emitido dentro de cada mês, mas a folga
 * serve para achar a venda de origem de uma devolução.
 */
export function montarItens(
  periodo: PeriodoApuracao,
  compras: CompraErp[],
  devolucoes: (DevolucaoErp & { acertoDe?: string | null })[],
  produto: (cod: number) => ProdutoClassificado | null,
): ItensDoPeriodo {
  const classeDe = (cod: number) => produto(cod)?.classe ?? null;
  const resolvidas: DevolucaoApurada[] = [];

  const meses = periodo.meses.map((mes) => {
    const somados = new Map<string, ItemCompra>();
    for (const c of compras) {
      if (!naJanela(c.emissao, mes)) continue;
      const chave = `${c.cnpj}|${c.codProduto}|${c.politica ?? ""}`;
      const atual = somados.get(chave);
      if (atual) atual.valor += c.valor;
      else
        somados.set(chave, {
          cnpj: c.cnpj,
          valor: c.valor,
          devolucao: 0,
          politica: c.politica,
          classe: classeDe(c.codProduto),
          codFabricante: c.codFabricante ?? produto(c.codProduto)?.codFabricante ?? null,
          grupos: [],
          produto: { codigo: c.codProduto, descricao: c.descricao },
        });
    }
    const itens = Array.from(somados.values()).map((i) => ({ ...i, valor: Math.round(i.valor * 100) / 100 }));

    /* Acerto (devolução de mês já fechado) cai no PRIMEIRO mês do período aberto. */
    const primeiro = mes === periodo.meses[0];
    for (const d of devolucoes) {
      const doMes = d.acertoDe ? primeiro : naJanela(d.entrada, mes);
      if (!doMes) continue;
      const { politica, origem } = politicaDaOrigem(d, compras);
      const p = produto(d.codProduto);
      resolvidas.push({ ...d, politica, origemPolitica: origem, acertoDe: d.acertoDe ?? null });
      itens.push({
        cnpj: d.cnpj,
        valor: 0,
        devolucao: d.valor,
        politica,
        classe: p?.classe ?? null,
        codFabricante: p?.codFabricante ?? null,
        grupos: [],
        produto: { codigo: d.codProduto, descricao: p?.descricao ?? `Produto ${d.codProduto}` },
        protocolo: d.protocolo,
        acertoDe: d.acertoDe ?? undefined,
      });
    }
    return itens;
  });
  return { meses, devolucoes: resolvidas };
}

/* ────────────────────────────── Conferência ────────────────────────────── */

/**
 * Devoluções que apareceram DEPOIS do fechamento: protocolo com entrada no período fechado que a
 * apuração gravada não usou (lançamento retroativo, ou entrada digitada com data antiga).
 */
export function devolucoesNovas(usados: number[], atuais: DevolucaoErp[], periodo: Intervalo): DevolucaoErp[] {
  const ja = new Set(usados);
  return atuais.filter((d) => naJanela(d.entrada, periodo) && !ja.has(d.protocolo));
}

/** Mês anterior ao de hoje — o padrão da tela (o mês corrente ainda está recebendo compra). */
export const mesAnterior = (hoje: DiaIso) => mesDoDia(somarDias(`${mesDoDia(hoje)}-01`, -1));

/** Os últimos `n` meses até o de hoje, do mais recente ao mais antigo ("2026-11", "2026-10"…). */
export function ultimosMeses(hoje: DiaIso, n: number): string[] {
  const meses: string[] = [];
  for (let i = 0; i < n; i++) meses.push(mesDoDia(somarMeses(`${mesDoDia(hoje)}-01`, -i)));
  return meses;
}

/* ────────────────────────────── O que fica gravado ────────────────────────────── */

/**
 * Tudo o que a memória de uma apuração mostra (`repasses_apuracao.dados`). Inclui a FOTO da regra:
 * a apuração de ontem continua explicável depois que a regra mudar.
 */
export interface ApuracaoGravada {
  versao: 1;
  periodo: PeriodoApuracao;
  regra: RegrasDocumento;
  revisaoRegra: "a_revisar" | "conferida";
  resultado: ResultadoApuracao;
  /** Itens de cada mês do período (compras somadas por loja × produto × política + devoluções). */
  meses: ItemCompra[][];
  devolucoes: DevolucaoApurada[];
  /** Leituras globais em vigor naquele dia (A23, A25…). */
  leituras: Ambiguidade[];
  avisos: string[];
  /** O período ainda não tinha terminado quando foi apurado. */
  parcial: boolean;
}

/**
 * O que a pessoa precisa saber antes de confiar no número — cada aviso é algo que pode mudar o
 * resultado e que o portal não decide sozinho.
 */
export function avisosDaApuracao(a: {
  regra: RegrasDocumento;
  revisaoRegra: "a_revisar" | "conferida";
  meses: ItemCompra[][];
  devolucoes: DevolucaoApurada[];
  parcial: boolean;
}): string[] {
  const avisos: string[] = [];
  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (a.parcial) avisos.push("O período ainda não terminou: compras e devoluções podem mudar até o último dia.");
  if (a.regra.escopo.cnpjs.length === 0) {
    avisos.push("O contrato não tem nenhum CNPJ no escopo (ele não traz a lista): nada entra até o Trade cadastrar as lojas.");
  }
  if (a.revisaoRegra === "a_revisar") avisos.push("A regra deste contrato ainda não foi conferida pelo Trade contra o PDF.");
  const semCategoria = a.meses.flat().filter((i) => i.valor > 0 && i.classe == null);
  if (semCategoria.length) {
    const valor = semCategoria.reduce((s, i) => s + i.valor, 0);
    avisos.push(
      `${semCategoria.length} ${semCategoria.length === 1 ? "produto está" : "produtos estão"} sem categoria na Classificação de Fornecedores (${brl(valor)} em compras): só recebem repasse por fabricante citado no contrato. Classificar pode mudar o valor.`,
    );
  }
  if (a.regra.linhas.some((l) => l.seletor.excluiGrupos.length > 0)) {
    avisos.push(
      "O contrato exclui as linhas de fraldas, mas o grupo \"Fraldas\" ainda não existe na Classificação de Fornecedores: a exclusão não foi aplicada.",
    );
  }
  const semOrigem = a.devolucoes.filter((d) => d.origemPolitica === "nao_encontrada");
  if (semOrigem.length) {
    avisos.push(
      `${semOrigem.length} ${semOrigem.length === 1 ? "devolução sem" : "devoluções sem"} venda de origem encontrada: ${semOrigem.length === 1 ? "foi tratada" : "foram tratadas"} como fora de OL.`,
    );
  }
  return avisos;
}
