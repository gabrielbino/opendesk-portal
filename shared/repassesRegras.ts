/**
 * Regras ESTRUTURADAS do contrato de repasse (nov/2026) — puras, valendo no servidor e na tela.
 * A transcrição de cada contrato, com o trecho de origem e as dúvidas, está em
 * docs/repasses-regras-contratos.md.
 *
 * Decisões do negócio (13/11/2026) que este arquivo carrega:
 * - **O contrato manda, ao pé da letra.** Cada parte da regra guarda o trecho de onde saiu.
 * - Texto que não decide vira **AMBÍGUO** na própria parte: a pergunta e a leitura adotada até a
 *   resposta. A conta segue a leitura; a tela mostra o selo.
 * - Ajuste que contraria o texto vira **NÃO CONFORME**, com o motivo, quem e quando.
 *
 * Vocabulário: o contrato tem ESCOPO (CNPJs), META (todas as compras do escopo, com mínimo), FAIXAS
 * (degraus pelo volume da meta), LINHAS (que produtos recebem repasse e quanto em cada faixa),
 * CONDIÇÕES e PAGAMENTO. O motor de apuração (`apurarPeriodo`) usa só isso.
 */
import { z } from "zod";

import { cnpjValido, formatarCnpj, soDigitos } from "./cnpj";

/* ────────────────────────────── Anotações ────────────────────────────── */

export const ambiguidadeSchema = z.object({
  /** Código da dúvida na transcrição (ex.: "A4") — a mesma dúvida em vários contratos. */
  codigo: z.string().trim().min(1).max(10),
  pergunta: z.string().trim().min(1).max(1000),
  /** O que a conta faz até a resposta. */
  leitura: z.string().trim().min(1).max(1000),
});

export const naoConformeSchema = z.object({
  motivo: z.string().trim().min(3).max(1000),
  por: z.string().max(255).nullable(),
  em: z.number().int(),
});

/**
 * Dúvida RESPONDIDA pelo negócio: sai de `ambiguos` e fica registrada aqui, com a pergunta, a
 * resposta, quem e quando. Não some: o operador precisa ver por que a regra está como está.
 */
export const respostaSchema = z.object({
  codigo: z.string().trim().min(1).max(10),
  pergunta: z.string().trim().min(1).max(1000),
  resposta: z.string().trim().min(1).max(1000),
  por: z.string().max(255).nullable(),
  em: z.number().int(),
});

/** O que toda parte da regra pode carregar: a origem no texto e os selos. */
export const notaSchema = z.object({
  trecho: z.string().trim().max(2000).nullable().default(null),
  /** Uma parte pode ter mais de uma dúvida (ex.: "Alimentos" e a marca MOVA na mesma linha). */
  ambiguos: z.array(ambiguidadeSchema).max(5).default([]),
  respostas: z.array(respostaSchema).max(10).default([]),
  naoConforme: naoConformeSchema.nullable().default(null),
});
export type Nota = z.output<typeof notaSchema>;
export type Ambiguidade = z.output<typeof ambiguidadeSchema>;
export type Resposta = z.output<typeof respostaSchema>;

const nota = notaSchema.default({ trecho: null, ambiguos: [], respostas: [], naoConforme: null });

/* ────────────────────────────── Produto ────────────────────────────── */

/**
 * Classe do produto para o contrato — derivada da Classificação de Fornecedores
 * (`classificarProduto`): medicamento se divide pelo `genericoSimilar` ("Outros" entra em G+S por
 * padrão, como decidido lá), o resto é a categoria.
 */
export const CLASSES_PRODUTO = [
  { valor: "MED_GENERICO_SIMILAR", rotulo: "Genéricos e Similares", medicamento: true },
  { valor: "MED_REFERENCIA", rotulo: "Medicamentos de referência", medicamento: true },
  { valor: "ALIMENTO_SUPLEMENTO", rotulo: "Alimentos e suplementos", medicamento: false },
  { valor: "HIGIENE_BELEZA", rotulo: "Higiene e beleza", medicamento: false },
  { valor: "CORRELATO", rotulo: "Correlatos", medicamento: false },
] as const;
export type ClasseProduto = (typeof CLASSES_PRODUTO)[number]["valor"];
const VALORES_CLASSE = CLASSES_PRODUTO.map((c) => c.valor) as [ClasseProduto, ...ClasseProduto[]];

/** "Medicamentos" e "Não medicamentos" dos contratos, como conjuntos de classes. */
export const MEDICAMENTOS: ClasseProduto[] = CLASSES_PRODUTO.filter((c) => c.medicamento).map((c) => c.valor);
export const NAO_MEDICAMENTOS: ClasseProduto[] = CLASSES_PRODUTO.filter((c) => !c.medicamento).map((c) => c.valor);

export function classeDoProduto(
  categoria: "MEDICAMENTO" | "ALIMENTO_SUPLEMENTO" | "HIGIENE_BELEZA" | "CORRELATO" | null,
  genericoSimilar: boolean | null,
): ClasseProduto | null {
  if (categoria == null) return null;
  if (categoria === "MEDICAMENTO") return genericoSimilar === false ? "MED_REFERENCIA" : "MED_GENERICO_SIMILAR";
  return categoria;
}

/** Grupos de produtos curados (ex.: "Linhas de Fraldas" da Farmalan) — ver docs §6. */
export const GRUPOS_PRODUTO = [{ valor: "FRALDAS", rotulo: "Linhas de fraldas" }] as const;
export type GrupoProduto = (typeof GRUPOS_PRODUTO)[number]["valor"];
const VALORES_GRUPO = GRUPOS_PRODUTO.map((g) => g.valor) as [GrupoProduto, ...GrupoProduto[]];

/** Fabricante citado pelo nome no contrato, com os códigos (`PRODU.Cod_Fabricante`) que o ERP usa. */
export const fabricanteSchema = z.object({
  nome: z.string().trim().min(1).max(120),
  codigos: z.array(z.number().int().positive()).min(1).max(20),
});
export type FabricanteCitado = z.output<typeof fabricanteSchema>;

/**
 * Os que os contratos de nov/2026 citam (medido no ERP em 13/11/2026). A MOVA (538525) é marca da
 * Ecofitus e entra junto (A20, respondida pelo negócio em 13/11/2026).
 */
export const FABRICANTES_CITADOS = {
  ECOFITUS: { nome: "Ecofitus", codigos: [10, 538525] },
  MAXINUTRI: { nome: "Maxinutri", codigos: [176] },
} as const satisfies Record<string, FabricanteCitado>;

/* ────────────────────────────── Seletor de linha ────────────────────────────── */

export const NEGOCIACOES = ["qualquer", "ol", "fora_ol"] as const;
export type Negociacao = (typeof NEGOCIACOES)[number];

/**
 * Que produtos uma linha aceita. Dentro de `inclui`, classes e fabricantes somam (OU): "Genéricos,
 * Similares, Ecofitus e Maxinutri" = classe G+S **ou** fabricante Ecofitus/Maxinutri. Vazio = todos.
 * `exclui` tira depois ("exceto Higiene e Beleza", "Linhas de Fraldas").
 */
export const seletorSchema = z.object({
  negociacao: z.enum(NEGOCIACOES),
  /**
   * Só com `negociacao: "ol"`: termos procurados no NOME da política OL do item ("TEUTO" pega a
   * PDVLINK_TEUTO). Vazio = qualquer OL. "Demais OLs" é a linha de OL sem termo DEPOIS da
   * específica — a primeira linha que aceita leva o item.
   */
  olIndustrias: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  incluiClasses: z.array(z.enum(VALORES_CLASSE)).max(10).default([]),
  incluiFabricantes: z.array(fabricanteSchema).max(20).default([]),
  excluiClasses: z.array(z.enum(VALORES_CLASSE)).max(10).default([]),
  excluiGrupos: z.array(z.enum(VALORES_GRUPO)).max(10).default([]),
});
export type Seletor = z.output<typeof seletorSchema>;

/* ────────────────────────────── Documento da regra ────────────────────────────── */

export const PERIODOS = ["mensal", "trimestral"] as const;
export type Periodo = (typeof PERIODOS)[number];

export const PAGADORES = ["opendesk", "industria"] as const;

export const faixaSchema = z.object({
  /** Valor da meta a partir do qual a faixa vale. 0 = desde o primeiro real. */
  apartirDe: z.number().min(0),
  /** "acima de R$ X" = false (X não entra); "a partir de"/"de X a" = true. */
  inclusivo: z.boolean(),
});

export const linhaSchema = z.object({
  rotulo: z.string().trim().min(1).max(255),
  seletor: seletorSchema,
  /** Um percentual por faixa, na ordem das faixas. `null` = sem repasse nessa faixa. */
  percentuais: z.array(z.number().min(0).max(100).nullable()).min(1).max(10),
  /** Teto da BASE da linha em % das compras totais do período (Serena: OL ≤ 10%). */
  tetoBasePctMeta: z.number().min(0).max(100).nullable().default(null),
  /** Quem paga: a OpenDesk, ou a indústria ("OL GEOLAB … ATRAVÉS DA INDÚSTRIA"). */
  pagoPor: z.enum(PAGADORES).default("opendesk"),
  nota,
});
export type LinhaRegra = z.output<typeof linhaSchema>;

export const minimoSchema = z.object({
  valor: z.number().positive(),
  periodo: z.enum(PERIODOS),
});

export const cnpjEscopoSchema = z.object({
  cnpj: z
    .string()
    .transform(soDigitos)
    .refine((v) => v.length === 14, "CNPJ do escopo com 14 dígitos."),
  nome: z.string().trim().max(255).nullable().default(null),
});

export const regrasDocumentoSchema = z
  .object({
    versao: z.literal(1),
    fonte: z.object({
      arquivo: z.string().max(512).nullable(),
      /** Como a transcrição leu o PDF: texto extraído ou imagem (escaneado). */
      leitura: z.enum(["texto", "imagem", "sem_pdf"]),
    }),
    escopo: z.object({ cnpjs: z.array(cnpjEscopoSchema).max(2000), nota }),
    vigencia: z.object({ nota }),
    meta: z.object({
      /** A meta conta todas as compras faturadas do escopo, de qualquer categoria. */
      descontaDevolucao: z.boolean(),
      minimos: z.array(minimoSchema).max(2),
      nota,
      notaDevolucao: nota,
    }),
    faixas: z.array(faixaSchema).min(1).max(10),
    faixasNota: nota,
    linhas: z.array(linhaSchema).max(20),
    condicoes: z.object({ semDebitosPendentes: z.boolean(), nota }),
    /**
     * `apuracao` = o período em que meta e faixa são medidas; `periodicidade` = de quanto em quanto
     * se paga. Diferem na Farmalan: "compras acima de R$ 20.000,00 mensais" e "(Pagamento
     * Trimestral)" — apura por mês, soma os três meses no pagamento.
     */
    pagamento: z.object({ apuracao: z.enum(PERIODOS), periodicidade: z.enum(PERIODOS), nota }),
    /** O que o contrato diz e não entra na conta (compromisso total, rateio interno…). */
    observacoes: z.array(z.object({ texto: z.string().trim().min(1).max(2000), nota })).max(20),
  })
  .superRefine((d, ctx) => {
    for (let i = 1; i < d.faixas.length; i++) {
      if (d.faixas[i].apartirDe <= d.faixas[i - 1].apartirDe) {
        ctx.addIssue({ code: "custom", message: "As faixas precisam estar em ordem crescente.", path: ["faixas", i] });
      }
    }
    d.linhas.forEach((l, i) => {
      if (l.percentuais.length !== d.faixas.length) {
        ctx.addIssue({
          code: "custom",
          message: `A linha "${l.rotulo}" precisa de um percentual por faixa (${d.faixas.length}).`,
          path: ["linhas", i, "percentuais"],
        });
      }
      if (l.seletor.negociacao !== "ol" && l.seletor.olIndustrias.length > 0) {
        ctx.addIssue({ code: "custom", message: "Indústria de OL só em linha de OL.", path: ["linhas", i] });
      }
    });
  });
export type RegrasDocumento = z.output<typeof regrasDocumentoSchema>;
export type RegrasDocumentoEntrada = z.input<typeof regrasDocumentoSchema>;

/* ────────────────────────────── Leitura das notas ────────────────────────────── */

export interface NotaLocalizada {
  parte: string;
  nota: Nota;
}

/** Todas as notas do documento com o nome da parte — o que a tela conta e lista. */
export function notasDoDocumento(d: RegrasDocumento): NotaLocalizada[] {
  return [
    { parte: "Escopo", nota: d.escopo.nota },
    { parte: "Vigência", nota: d.vigencia.nota },
    { parte: "Meta", nota: d.meta.nota },
    { parte: "Devoluções", nota: d.meta.notaDevolucao },
    { parte: "Faixas", nota: d.faixasNota },
    ...d.linhas.map((l) => ({ parte: `Linha "${l.rotulo}"`, nota: l.nota })),
    { parte: "Condições", nota: d.condicoes.nota },
    { parte: "Pagamento", nota: d.pagamento.nota },
    ...d.observacoes.map((o) => ({ parte: "Observação", nota: o.nota })),
  ];
}

export function contarSelos(d: RegrasDocumento): { ambiguos: number; respondidas: number; naoConformes: number } {
  const notas = notasDoDocumento(d);
  return {
    ambiguos: notas.reduce((s, n) => s + n.nota.ambiguos.length, 0),
    /* A mesma resposta em várias partes (A24 em meta e devolução) conta uma vez. */
    respondidas: new Set(notas.flatMap((n) => n.nota.respostas.map((r) => r.codigo))).size,
    naoConformes: notas.filter((n) => n.nota.naoConforme).length,
  };
}

/* ────────────────────────────── Descrição em texto ────────────────────────────── */

const rotuloClasse = (c: ClasseProduto) => CLASSES_PRODUTO.find((x) => x.valor === c)!.rotulo;
const rotuloGrupo = (g: GrupoProduto) => GRUPOS_PRODUTO.find((x) => x.valor === g)!.rotulo;

function juntar(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** O seletor em português — a tela e a memória de cálculo mostram a MESMA frase. */
export function descreverSeletor(s: Seletor): string {
  const partes: string[] = [];
  if (s.negociacao === "ol") {
    partes.push(s.olIndustrias.length ? `OL ${juntar(s.olIndustrias)}` : "OL (qualquer indústria)");
  }
  const inclui = [...s.incluiClasses.map(rotuloClasse), ...s.incluiFabricantes.map((f) => f.nome)];
  if (inclui.length) partes.push(juntar(inclui));
  else if (s.negociacao !== "ol") partes.push("todas as categorias");
  if (s.negociacao === "fora_ol") partes.push("fora de OL");
  const exclui = [...s.excluiClasses.map(rotuloClasse), ...s.excluiGrupos.map(rotuloGrupo)];
  if (exclui.length) partes.push(`exceto ${juntar(exclui)}`);
  return partes.join(" · ");
}

export function descreverFaixa(f: { apartirDe: number; inclusivo: boolean }): string {
  if (f.apartirDe === 0) return "desde o primeiro real";
  const valor = f.apartirDe.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return f.inclusivo ? `a partir de ${valor}` : `acima de ${valor}`;
}

/* ────────────────────────────── Motor ────────────────────────────── */

/** Item de compra visto pela regra (uma linha de nota do escopo, já classificada). */
export interface ItemCompra {
  cnpj: string;
  /** Valor da compra (mercadoria). */
  valor: number;
  /** Valor devolvido deste item no período (abate se o contrato manda). */
  devolucao: number;
  /** Nome da política comercial do item (`POCOM`), ou null. */
  politica: string | null;
  classe: ClasseProduto | null;
  codFabricante: number | null;
  grupos: GrupoProduto[];
  /** Só para a memória (abrir o produto): o motor não lê. */
  produto?: { codigo: number; descricao: string };
  /** Item de devolução: o protocolo no ERP. */
  protocolo?: number;
  /** Devolução de um período já FECHADO que abate neste (acerto): o rótulo daquele período. */
  acertoDe?: string;
}

/** OL = política com "OL" como palavra no nome (as políticas OL casam 1:1 com os layouts das indústrias). */
export function ehPoliticaOl(politica: string | null): boolean {
  return politica != null && /(^|[^A-Z0-9])OL([^A-Z0-9]|$)/i.test(politica);
}

type ItemParaSeletor = Pick<ItemCompra, "politica" | "classe" | "codFabricante" | "grupos">;

/**
 * A decisão de UMA linha sobre um item, com o porquê em português — é o que a memória de cálculo
 * mostra ao abrir um produto ("não é OL", "Higiene e beleza está excluída"…). O motivo da recusa é
 * o PRIMEIRO critério que falha, na ordem em que o seletor é lido.
 */
export function avaliarSeletor(s: Seletor, item: ItemParaSeletor): { aceita: boolean; motivo: string } {
  const ol = ehPoliticaOl(item.politica);
  const motivos: string[] = [];
  if (s.negociacao === "ol") {
    if (!ol) return { aceita: false, motivo: "não foi comprado em política OL" };
    const nome = (item.politica ?? "").toUpperCase();
    if (s.olIndustrias.length && !s.olIndustrias.some((t) => nome.includes(t.toUpperCase()))) {
      return { aceita: false, motivo: `a política ${item.politica} não é OL ${juntar(s.olIndustrias)}` };
    }
    motivos.push(`OL (${item.politica})`);
  }
  if (s.negociacao === "fora_ol") {
    if (ol) return { aceita: false, motivo: `foi comprado em OL (${item.politica}), negociação à parte` };
    motivos.push("fora de OL");
  }
  const temInclusao = s.incluiClasses.length > 0 || s.incluiFabricantes.length > 0;
  if (temInclusao) {
    const porClasse = item.classe != null && s.incluiClasses.includes(item.classe);
    const fabricante =
      item.codFabricante != null ? s.incluiFabricantes.find((f) => f.codigos.includes(item.codFabricante!)) : undefined;
    if (!porClasse && !fabricante) {
      return {
        aceita: false,
        motivo:
          item.classe == null
            ? "o produto está sem categoria na Classificação de Fornecedores"
            : `${rotuloClasse(item.classe)} não está nesta linha`,
      };
    }
    motivos.push(porClasse ? rotuloClasse(item.classe!) : `fabricante ${fabricante!.nome}`);
  }
  if (item.classe != null && s.excluiClasses.includes(item.classe)) {
    return { aceita: false, motivo: `${rotuloClasse(item.classe)} está excluída desta linha` };
  }
  const grupo = item.grupos.find((g) => s.excluiGrupos.includes(g));
  if (grupo) return { aceita: false, motivo: `${rotuloGrupo(grupo)} está excluída desta linha` };
  return { aceita: true, motivo: motivos.join(" · ") || "a linha aceita todos os produtos" };
}

export function seletorAceita(s: Seletor, item: ItemParaSeletor): boolean {
  return avaliarSeletor(s, item).aceita;
}

/** Como cada linha, na ordem, decidiu sobre o item — e qual o levou. */
export interface ExplicacaoDoItem {
  linha: number | null;
  avaliacoes: { linha: number; rotulo: string; aceita: boolean; motivo: string }[];
}

/**
 * O caminho de um produto pelas linhas: as anteriores à que o levou dizem por que recusaram, e as
 * seguintes nem são avaliadas (a primeira que aceita leva o item).
 */
export function explicarItem(linhas: LinhaRegra[], item: ItemParaSeletor): ExplicacaoDoItem {
  const avaliacoes: ExplicacaoDoItem["avaliacoes"] = [];
  for (let i = 0; i < linhas.length; i++) {
    const r = avaliarSeletor(linhas[i].seletor, item);
    avaliacoes.push({ linha: i, rotulo: linhas[i].rotulo, ...r });
    if (r.aceita) return { linha: i, avaliacoes };
  }
  return { linha: null, avaliacoes };
}

/**
 * A linha que leva o item: **a primeira que aceita**, na ordem do contrato. Por isso "OL Teuto" vem
 * antes de "Demais OLs". `null` = o item conta para a meta e não gera repasse.
 *
 * ⚠️ OL é negociação à parte em todos os contratos de nov/2026: item comprado em OL só cai em linha
 * que nomeia OL. Linha sem OL no texto é `fora_ol` — a regra pura não deduz isso, quem transcreve
 * declara.
 */
export function linhaDoItem(linhas: LinhaRegra[], item: ItemCompra): number | null {
  const i = linhas.findIndex((l) => seletorAceita(l.seletor, item));
  return i === -1 ? null : i;
}

/** A maior faixa que a meta alcança, ou null. Degrau: a faixa atingida vale para a base inteira. */
export function faixaAtingida(faixas: { apartirDe: number; inclusivo: boolean }[], meta: number): number | null {
  let achada: number | null = null;
  faixas.forEach((f, i) => {
    if (f.inclusivo ? meta >= f.apartirDe : meta > f.apartirDe) achada = i;
  });
  return achada;
}

const centavos = (v: number) => Math.round(v * 100) / 100;

export interface ResultadoLinha {
  rotulo: string;
  /** Compras e devoluções dos itens que esta linha levou. */
  compras: number;
  devolucoes: number;
  itens: number;
  /** Base antes do teto (igual a `base` quando não há teto ou ele não bateu). */
  baseSemTeto: number;
  base: number;
  percentual: number | null;
  valor: number;
  pagoPor: "opendesk" | "industria";
}

/** Situação de um passo da conta: passou, barrou o repasse, ou só informa. */
export type SituacaoPasso = "ok" | "barrou" | "info";

export type EtapaApuracao = "escopo" | "meta" | "minimo" | "faixa" | "linha" | "sem_linha" | "condicao" | "resultado";

/**
 * Um passo da **memória de cálculo**: o que foi decidido, com que conta, por qual regra e de qual
 * trecho do contrato ela saiu. A tela desenha esta lista como está, na ordem — o motor é a única
 * fonte da explicação, então a explicação não tem como divergir da conta.
 */
export interface PassoApuracao {
  etapa: EtapaApuracao;
  titulo: string;
  /** A conta em palavras ("R$ 30.000,00 em compras − R$ 1.200,00 de devoluções"); null = decisão sem conta. */
  conta: string | null;
  /** O número que sai do passo; null = passo de decisão. */
  valor: number | null;
  situacao: SituacaoPasso;
  /** A regra aplicada, em português. */
  regra: string;
  /** O trecho do contrato e os selos da parte da regra usada (null = não vem do contrato). */
  nota: Nota | null;
}

export interface ResultadoApuracao {
  /** Compras do escopo (antes das devoluções). */
  compras: number;
  devolucoes: number;
  meta: number;
  /** Meta de cada mês do período, na ordem recebida. */
  metaPorMes: number[];
  /** O que ficou de fora por não ser CNPJ do escopo (só informativo). */
  foraDoEscopo: { itens: number; valor: number };
  minimosAtingidos: boolean;
  faixa: number | null;
  linhas: ResultadoLinha[];
  semLinha: number;
  /** Total a repassar pela OpenDesk (o que é da indústria fica fora). */
  total: number;
  /** "devido"; "zero" = objetivo não atingido; "suspenso" = débito pendente. */
  status: "devido" | "zero" | "suspenso";
  passos: PassoApuracao[];
  /**
   * As leituras AMBÍGUAS de que este resultado depende (sem repetir código): se a resposta do Trade
   * for outra, o número muda. Só entram as partes que pesaram na conta — linha que não levou nenhum
   * item não depende da sua dúvida.
   */
  ambiguosUsados: Ambiguidade[];
  /** Quantas partes usadas estão marcadas como NÃO CONFORME com o contrato. */
  naoConformesUsados: number;
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const ROTULO_MES = ["1º mês", "2º mês", "3º mês"];

/**
 * Apura UM período de APURAÇÃO (1 mês, ou os 3 de um trimestre). `meses` traz os itens de cada mês;
 * só entram itens de CNPJ do escopo. Devolve o resultado e a memória da conta, passo a passo.
 */
export function apurarPeriodo(
  regra: RegrasDocumento,
  meses: ItemCompra[][],
  /** `null` = não verificado (a memória diz isso, em vez de afirmar que não há débito). */
  opcoes: { debitosPendentes: boolean | null },
): ResultadoApuracao {
  const passos: PassoApuracao[] = [];
  const notasUsadas: Nota[] = [regra.escopo.nota, regra.vigencia.nota, regra.meta.nota, regra.faixasNota];
  const desconta = regra.meta.descontaDevolucao;
  const liquido = (i: ItemCompra) => i.valor - (desconta ? i.devolucao : 0);

  /* 1. Escopo */
  const escopo = new Set(regra.escopo.cnpjs.map((c) => c.cnpj));
  const itensPorMes = meses.map((m) => m.filter((i) => escopo.has(soDigitos(i.cnpj))));
  const fora = meses.flat().filter((i) => !escopo.has(soDigitos(i.cnpj)));
  const foraDoEscopo = { itens: fora.length, valor: centavos(fora.reduce((s, i) => s + i.valor, 0)) };
  const lojasComCompra = new Set(itensPorMes.flat().map((i) => soDigitos(i.cnpj))).size;
  passos.push({
    etapa: "escopo",
    titulo: "Escopo",
    conta: `${lojasComCompra} de ${escopo.size} CNPJs do contrato compraram no período`,
    valor: null,
    situacao: escopo.size === 0 ? "barrou" : "info",
    regra:
      escopo.size === 0
        ? "O contrato não tem CNPJ no escopo: nenhuma compra entra."
        : "Entram só as compras dos CNPJs do escopo do contrato.",
    nota: regra.escopo.nota,
  });

  /* 2. Meta */
  const todos = itensPorMes.flat();
  const compras = centavos(todos.reduce((s, i) => s + i.valor, 0));
  const devolucoes = centavos(todos.reduce((s, i) => s + i.devolucao, 0));
  const metaPorMes = itensPorMes.map((m) => centavos(m.reduce((s, i) => s + liquido(i), 0)));
  const meta = centavos(metaPorMes.reduce((s, v) => s + v, 0));
  if (desconta || devolucoes > 0) notasUsadas.push(regra.meta.notaDevolucao);
  passos.push({
    etapa: "meta",
    titulo: "Meta do período",
    conta: desconta ? `${brl(compras)} em compras − ${brl(devolucoes)} de devoluções` : `${brl(compras)} em compras`,
    valor: meta,
    situacao: "info",
    regra: desconta
      ? "Todas as compras faturadas dos CNPJs do escopo, de qualquer categoria, menos as devoluções."
      : `Todas as compras faturadas dos CNPJs do escopo, de qualquer categoria${devolucoes > 0 ? ` (as devoluções de ${brl(devolucoes)} não descontam)` : ""}.`,
    nota: desconta || devolucoes > 0 ? juntarNotas(regra.meta.nota, regra.meta.notaDevolucao) : regra.meta.nota,
  });

  const acertos = todos.filter((i) => i.acertoDe && i.devolucao > 0);
  if (acertos.length) {
    const de = Array.from(new Set(acertos.map((i) => i.acertoDe!)));
    const valor = centavos(acertos.reduce((s, i) => s + i.devolucao, 0));
    passos.push({
      etapa: "meta",
      titulo: "Devoluções lançadas depois do fechamento",
      conta: `${acertos.length} ${acertos.length === 1 ? "devolução" : "devoluções"} de ${de.join(", ")}: ${brl(valor)}`,
      valor,
      situacao: "info",
      regra: desconta
        ? "O período delas já estava fechado: abatem neste, que é o primeiro aberto. Já estão nas devoluções acima."
        : "O período delas já estava fechado. O contrato não desconta devolução: ficam só registradas.",
      nota: null,
    });
  }

  /* 3. Mínimos */
  let minimosAtingidos = true;
  for (const m of regra.meta.minimos) {
    const porMes = m.periodo === "mensal" && metaPorMes.length > 1;
    const ok = m.periodo === "mensal" ? metaPorMes.every((v) => v >= m.valor) : meta >= m.valor;
    if (!ok) minimosAtingidos = false;
    passos.push({
      etapa: "minimo",
      titulo: `Compra mínima ${m.periodo}`,
      conta: porMes
        ? metaPorMes.map((v, i) => `${ROTULO_MES[i] ?? `mês ${i + 1}`} ${brl(v)}`).join(" · ")
        : `${brl(meta)} ${ok ? "≥" : "<"} ${brl(m.valor)}`,
      valor: m.valor,
      situacao: ok ? "ok" : "barrou",
      regra: ok
        ? `Mínimo ${m.periodo} de ${brl(m.valor)} atingido${porMes ? " em todos os meses" : ""}.`
        : `Mínimo ${m.periodo} de ${brl(m.valor)} não atingido${porMes ? " em algum mês" : ""}: sem repasse no período.`,
      nota: regra.meta.nota,
    });
  }

  /* 4. Faixa — sem compra não há objetivo atingido, nem no contrato que "paga desde o primeiro real". */
  const faixa = minimosAtingidos && meta > 0 ? faixaAtingida(regra.faixas, meta) : null;
  if (minimosAtingidos) {
    const primeira = regra.faixas[0];
    passos.push({
      etapa: "faixa",
      titulo: regra.faixas.length > 1 ? "Faixa atingida" : "Objetivo",
      conta:
        meta <= 0
          ? "Nenhuma compra no período"
          : faixa == null
          ? `${brl(meta)} não passa da 1ª faixa (${descreverFaixa(primeira)})`
          : regra.faixas.length > 1
            ? `${brl(meta)}: faixa ${faixa + 1} de ${regra.faixas.length} (${descreverFaixa(regra.faixas[faixa])})`
            : primeira.apartirDe === 0
              ? null
              : `${brl(meta)} ${primeira.inclusivo ? "≥" : ">"} ${brl(primeira.apartirDe)}`,
      valor: null,
      situacao: faixa == null ? "barrou" : "ok",
      regra:
        faixa == null
          ? "Nenhuma faixa atingida: sem repasse no período."
          : regra.faixas.length > 1
            ? "Vale a maior faixa alcançada, e o percentual dela vale para a base inteira."
            : primeira.apartirDe === 0
              ? "Sem valor de entrada: o repasse vale desde o primeiro real."
              : `Repasse para compras ${descreverFaixa(primeira)}.`,
      nota: regra.faixasNota,
    });
  }

  /* 5. Linhas — cada item na primeira linha que o aceita */
  const linhas: ResultadoLinha[] = regra.linhas.map((l) => ({
    rotulo: l.rotulo,
    compras: 0,
    devolucoes: 0,
    itens: 0,
    baseSemTeto: 0,
    base: 0,
    percentual: faixa == null ? null : l.percentuais[faixa],
    valor: 0,
    pagoPor: l.pagoPor,
  }));
  const sem = { compras: 0, devolucoes: 0, itens: 0, liquido: 0 };
  for (const item of todos) {
    const i = linhaDoItem(regra.linhas, item);
    if (i == null) {
      sem.compras += item.valor;
      sem.devolucoes += item.devolucao;
      sem.itens++;
      sem.liquido += liquido(item);
    } else {
      linhas[i].compras += item.valor;
      linhas[i].devolucoes += item.devolucao;
      linhas[i].itens++;
      linhas[i].baseSemTeto += liquido(item);
    }
  }

  let total = 0;
  regra.linhas.forEach((l, i) => {
    const r = linhas[i];
    r.compras = centavos(r.compras);
    r.devolucoes = centavos(r.devolucoes);
    r.baseSemTeto = centavos(r.baseSemTeto);
    r.base = r.baseSemTeto;
    let contaTeto = "";
    if (l.tetoBasePctMeta != null) {
      const teto = centavos((meta * l.tetoBasePctMeta) / 100);
      if (r.base > teto) {
        r.base = teto;
        contaTeto = `, limitada a ${pct(l.tetoBasePctMeta)} da meta (${brl(teto)})`;
      }
    }
    if (minimosAtingidos && faixa != null) {
      r.valor = r.percentual == null ? 0 : centavos((Math.max(r.base, 0) * r.percentual) / 100);
    }
    if (l.pagoPor === "opendesk") total += r.valor;
    if (r.itens > 0) notasUsadas.push(l.nota);

    const baseTexto = desconta && r.devolucoes > 0 ? `(${brl(r.compras)} − ${brl(r.devolucoes)})` : brl(r.baseSemTeto);
    passos.push({
      etapa: "linha",
      titulo: `Linha ${i + 1} · ${l.rotulo}`,
      conta:
        r.itens === 0
          ? "Nenhum item caiu nesta linha"
          : r.percentual == null || faixa == null
            ? `Base ${baseTexto}${contaTeto}`
            : `${pct(r.percentual)} × ${contaTeto ? brl(r.base) : baseTexto}${contaTeto}`,
      valor: r.valor,
      situacao: r.itens === 0 ? "info" : r.percentual == null || faixa == null ? "info" : "ok",
      regra: `${descreverSeletor(l.seletor)}${l.pagoPor === "industria" ? " · pago pela indústria, fora do total da OpenDesk" : ""}${r.percentual == null && faixa != null ? " · sem percentual nesta faixa" : ""}.`,
      nota: l.nota,
    });
  });
  total = centavos(total);

  passos.push({
    etapa: "sem_linha",
    titulo: "Sem linha de repasse",
    conta: sem.itens === 0 ? "Nenhum item" : `${sem.itens} ${sem.itens === 1 ? "item" : "itens"}: ${brl(centavos(sem.liquido))}`,
    valor: centavos(sem.liquido),
    situacao: "info",
    regra: "Contam para a meta e não geram repasse: nenhuma linha do contrato os aceita.",
    nota: null,
  });

  /* 6. Condições */
  let status: ResultadoApuracao["status"] = "devido";
  if (!minimosAtingidos || faixa == null) {
    status = "zero";
    total = 0;
    for (const r of linhas) r.valor = 0;
  } else if (regra.condicoes.semDebitosPendentes) {
    notasUsadas.push(regra.condicoes.nota);
    const pendente = opcoes.debitosPendentes;
    if (pendente === true) status = "suspenso";
    passos.push({
      etapa: "condicao",
      titulo: "Débitos pendentes",
      conta:
        pendente === null
          ? "Não verificado"
          : pendente
            ? "Há débitos pendentes na data do pagamento"
            : "Nenhum débito pendente",
      valor: null,
      situacao: pendente === null ? "info" : pendente ? "barrou" : "ok",
      regra:
        pendente === null
          ? "O contrato exige não haver débitos pendentes na data do pagamento. O portal ainda não consulta os títulos: confira antes de pagar."
          : pendente
            ? "O contrato exige não haver débitos pendentes: o repasse fica suspenso até a regularização."
            : "O contrato exige não haver débitos pendentes na data do pagamento.",
      nota: regra.condicoes.nota,
    });
  }

  passos.push({
    etapa: "resultado",
    titulo: status === "suspenso" ? "Repasse suspenso" : "Repasse do período",
    conta:
      status === "zero"
        ? "Objetivo não atingido"
        : linhas.filter((r) => r.valor > 0 && r.pagoPor === "opendesk").map((r) => brl(r.valor)).join(" + ") || null,
    valor: total,
    situacao: status === "devido" ? "ok" : "barrou",
    regra:
      status === "zero"
        ? "O contrato só paga quando o objetivo é atingido."
        : "Soma das linhas pagas pela OpenDesk.",
    nota: null,
  });

  const ambiguosUsados = Array.from(new Map(notasUsadas.flatMap((n) => n.ambiguos).map((a) => [a.codigo, a])).values());
  return {
    compras,
    devolucoes,
    meta,
    metaPorMes,
    foraDoEscopo,
    minimosAtingidos,
    faixa,
    linhas,
    semLinha: centavos(sem.liquido),
    total,
    status,
    passos,
    ambiguosUsados,
    naoConformesUsados: notasUsadas.filter((n) => n.naoConforme).length,
  };
}

/** Uma nota só com o trecho e os selos de duas partes (meta + devolução, no mesmo passo). */
function juntarNotas(a: Nota, b: Nota): Nota {
  return {
    trecho: [a.trecho, b.trecho].filter(Boolean).join(" / ") || null,
    ambiguos: [...a.ambiguos, ...b.ambiguos],
    respostas: [...a.respostas, ...b.respostas],
    naoConforme: a.naoConforme ?? b.naoConforme,
  };
}

/* ────────────────────────────── Escopo entre contratos ────────────────────────────── */

export interface ContratoParaEscopo {
  id: number;
  parceiro: string;
  vigenciaInicio: string;
  vigenciaFim: string;
  /** CNPJ do titular (o do cadastro do contrato). */
  titular: string;
  /** CNPJs do escopo da regra. */
  cnpjs: string[];
}

/** Vigências que se cruzam (o dia do fim vale). */
export function vigenciasSeCruzam(a: { vigenciaInicio: string; vigenciaFim: string }, b: { vigenciaInicio: string; vigenciaFim: string }): boolean {
  return a.vigenciaInicio <= b.vigenciaFim && b.vigenciaInicio <= a.vigenciaFim;
}

export type PapelNoContrato = "titular" | "loja";

/** O mesmo CNPJ em dois contratos de vigência cruzada, com o papel em cada um. */
export interface CruzamentoDeEscopo {
  cnpj: string;
  contratoId: number;
  parceiro: string;
  papelAqui: PapelNoContrato;
  papelLa: PapelNoContrato;
  /**
   * Titular de um e loja do outro: **aceito** (decisão do negócio, 13/11/2026 — a Morada tem como
   * loja o titular da CRUZ VERDE, cadastrado assim de propósito), e a compra conta nos dois. Qualquer
   * outro cruzamento é conflito: loja dos dois paga a mesma compra duas vezes; titular dos dois é
   * contrato cadastrado em duplicidade.
   */
  aceito: boolean;
}

function papeis(c: ContratoParaEscopo): Map<string, PapelNoContrato> {
  const m = new Map<string, PapelNoContrato>();
  for (const cnpj of c.cnpjs) m.set(soDigitos(cnpj), "loja");
  /* O titular entra mesmo fora da lista do escopo (A3): é o que denuncia o contrato duplicado. */
  m.set(soDigitos(c.titular), "titular");
  return m;
}

/** Os cruzamentos do contrato com os outros de vigência cruzada — conflitos primeiro. */
export function cruzamentosDeEscopo(alvo: ContratoParaEscopo, outros: ContratoParaEscopo[]): CruzamentoDeEscopo[] {
  const meus = papeis(alvo);
  const achados: CruzamentoDeEscopo[] = [];
  for (const o of outros) {
    if (o.id === alvo.id || !vigenciasSeCruzam(alvo, o)) continue;
    for (const [cnpj, papelLa] of Array.from(papeis(o))) {
      const papelAqui = meus.get(cnpj);
      if (!papelAqui) continue;
      achados.push({
        cnpj: formatarCnpj(cnpj),
        contratoId: o.id,
        parceiro: o.parceiro,
        papelAqui,
        papelLa,
        aceito: papelAqui !== papelLa,
      });
    }
  }
  return achados.sort((a, b) => Number(a.aceito) - Number(b.aceito));
}

/** A frase do cruzamento, igual na tela e na memória da apuração. */
export function descreverCruzamento(c: CruzamentoDeEscopo): string {
  const outro = `#${c.contratoId} (${c.parceiro})`;
  if (c.aceito) {
    return c.papelAqui === "titular"
      ? `É o titular deste contrato e loja do contrato ${outro}: aceito, a compra conta nos dois.`
      : `É loja deste contrato e o titular do contrato ${outro}: aceito, a compra conta nos dois.`;
  }
  return c.papelAqui === "titular"
    ? `É o titular deste contrato e também do contrato ${outro}, com vigência que se cruza: contrato cadastrado em duplicidade?`
    : `É loja deste contrato e também do contrato ${outro}, com vigência que se cruza: a mesma compra seria paga duas vezes.`;
}

/** CNPJs do escopo que não fecham o dígito verificador. */
export function cnpjsInvalidos(d: RegrasDocumento): string[] {
  return d.escopo.cnpjs.filter((c) => !cnpjValido(c.cnpj)).map((c) => c.cnpj);
}
