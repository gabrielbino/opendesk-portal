/**
 * Regras puras da **Classificação de Fornecedores** (Gestão de Negócios).
 *
 * Objetivo central: dar a cada produto vendido uma categoria que o cálculo do repasse dos
 * contratos possa ler sem ambiguidade. A classificação tem TRÊS fontes, nesta ordem de prioridade:
 *
 *   1. **decisão da curadoria** sobre o produto (uma pessoa confirmou);
 *   2. **categoria do fornecedor** (planilha do Trade ou edição na tela);
 *   3. **sugestão** pelo NCM e pela classe tributária do produto (automática).
 *
 * A chave do fornecedor é o **código do FABRICANTE** do ERP (`PRODU.Cod_Fabricante`): é o único
 * código que o produto carrega. O cadastro de fornecedores (`FORNE`) tem várias razões sociais por
 * empresa (Teuto 4, Hypera 3) e o produto não aponta para nenhuma delas.
 *
 * Mora no `shared/` porque três pontas leem a mesma coisa: a tela (fila de curadoria, cobertura),
 * a importação da planilha (validação na leitura e de novo no servidor) e o alerta por WhatsApp.
 */

import { normalizarAgenda, estaAtivoAgora, type Agenda } from "./agenda";
import { contar } from "./plural";

/* ─────────────────────────────── Categorias ─────────────────────────────── */

/**
 * Catálogo FECHADO de categorias de produto. É o que o contrato combina em faixas de repasse
 * ("Genéricos, Similares e Alimentos", "exceto Higiene e Beleza"): por isso "não medicamento" NÃO
 * é uma categoria aqui, e sim um agrupamento das três últimas — o contrato escolhe o agrupamento.
 * Categoria nova = 1 linha (e o contrato passa a poder citá-la).
 */
export const CATEGORIAS_PRODUTO = [
  { valor: "MEDICAMENTO", rotulo: "Medicamento", medicamento: true },
  { valor: "ALIMENTO_SUPLEMENTO", rotulo: "Alimento e suplemento", medicamento: false },
  { valor: "HIGIENE_BELEZA", rotulo: "Higiene e beleza", medicamento: false },
  { valor: "CORRELATO", rotulo: "Correlato", medicamento: false },
] as const;

export type CategoriaProduto = (typeof CATEGORIAS_PRODUTO)[number]["valor"];

/**
 * Categoria do FORNECEDOR: as quatro de produto, mais "Não medicamento" — o que a lista atual do
 * Trade diz para a maioria dos fornecedores. Com ela, a subcategoria de cada produto (alimento,
 * higiene, correlato) sai da sugestão pelo NCM; só o produto que a sugestão chama de medicamento
 * vai para a curadoria. Assim a lista de hoje entra como está, sem o time refazer nada.
 */
export const CATEGORIAS_FORNECEDOR = [
  ...CATEGORIAS_PRODUTO,
  { valor: "NAO_MEDICAMENTO", rotulo: "Não medicamento (subcategoria pelo NCM)", medicamento: false },
] as const;

export type CategoriaFornecedor = (typeof CATEGORIAS_FORNECEDOR)[number]["valor"];

const VALORES_PRODUTO = new Set<string>(CATEGORIAS_PRODUTO.map((c) => c.valor));
const VALORES_FORNECEDOR = new Set<string>(CATEGORIAS_FORNECEDOR.map((c) => c.valor));

export function ehCategoriaProduto(v: unknown): v is CategoriaProduto {
  return typeof v === "string" && VALORES_PRODUTO.has(v);
}

export function ehCategoriaFornecedor(v: unknown): v is CategoriaFornecedor {
  return typeof v === "string" && VALORES_FORNECEDOR.has(v);
}

export function rotuloCategoria(v: CategoriaFornecedor | CategoriaProduto | null | undefined): string {
  if (!v) return "Sem categoria";
  return CATEGORIAS_FORNECEDOR.find((c) => c.valor === v)?.rotulo ?? v;
}

/** Rótulo curto (tabela, chip): o "(subcategoria pelo NCM)" só cabe na modal. */
export function rotuloCurto(v: CategoriaFornecedor | CategoriaProduto | null | undefined): string {
  if (v === "NAO_MEDICAMENTO") return "Não medicamento";
  return rotuloCategoria(v);
}

function semAcento(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Texto da planilha → categoria do fornecedor. Aceita o rótulo, o valor técnico e as formas que a
 * lista do Trade usa ("MEDICAMENTO", "NÃO MEDICAMENTO", "HB"). `null` = não reconhecida.
 *
 * Armadilha: "NÃO MEDICAMENTO" CONTÉM "MEDICAMENTO", então a negação é testada antes — a mesma do
 * `ehMedicamento` da Formação de Preço. Testar na ordem errada classificaria toda a lista como
 * medicamento, com a importação respondendo normalmente.
 */
export function lerCategoria(texto: unknown): CategoriaFornecedor | null {
  const t = semAcento(String(texto ?? ""));
  if (!t) return null;
  if (VALORES_FORNECEDOR.has(t.replace(/ /g, "_"))) return t.replace(/ /g, "_") as CategoriaFornecedor;
  if (/\bNAO\b/.test(t) && /\bMEDICAMENTOS?\b/.test(t)) return "NAO_MEDICAMENTO";
  if (/^MEDICAMENTOS?$/.test(t)) return "MEDICAMENTO";
  if (/\b(ALIMENTOS?|SUPLEMENTOS?|NUTRICAO)\b/.test(t)) return "ALIMENTO_SUPLEMENTO";
  if (/^HB$/.test(t) || /\b(HIGIENE|BELEZA|PERFUMARIA|COSMETICOS?|DERMOCOSMETICOS?)\b/.test(t))
    return "HIGIENE_BELEZA";
  if (/\bCORRELATOS?\b/.test(t)) return "CORRELATO";
  return null;
}

/* ─────────────────────────────── Sugestão ─────────────────────────────── */

export interface Sugestao {
  categoria: CategoriaProduto | null;
  /** Por que — aparece ao lado da sugestão na curadoria. */
  motivo: string;
}

const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/**
 * Sugestão de categoria pelo NCM (capítulo/posição) e pelo início da classe tributária do ERP
 * ("MED …", "ALI …", "PER …", "DOM …"). Medido em nov/2026: cobre 98,8% dos produtos ativos e
 * 99,9% da venda. É SUGESTÃO — quando contradiz o fornecedor, quem decide é a curadoria.
 *
 * A ordem importa: medicamento primeiro (NCM 3001–3004 ou classe MED), porque correlatos e
 * perfumaria dividem o capítulo 30/33 com ele.
 */
export function sugerirCategoria(ncm: unknown, claTri: unknown): Sugestao {
  const n = soDigitos(ncm);
  const t = semAcento(String(claTri ?? ""));
  if (/^MED\b/.test(t)) return { categoria: "MEDICAMENTO", motivo: "classe tributária MED" };
  if (/^300[1-4]/.test(n)) return { categoria: "MEDICAMENTO", motivo: `NCM ${n.slice(0, 4)} (medicamento)` };
  if (/^(0[4-9]|1\d|2[0-2])/.test(n)) return { categoria: "ALIMENTO_SUPLEMENTO", motivo: `NCM cap. ${n.slice(0, 2)} (alimento)` };
  if (/^ALI\b/.test(t)) return { categoria: "ALIMENTO_SUPLEMENTO", motivo: "classe tributária ALI" };
  if (/^(33|3401|3402|3808|9603|9605|9619|5601|8214|8212|4818)/.test(n))
    return { categoria: "HIGIENE_BELEZA", motivo: `NCM ${n.slice(0, 4)} (higiene/perfumaria)` };
  if (/^PER\b/.test(t)) return { categoria: "HIGIENE_BELEZA", motivo: "classe tributária PER" };
  if (/^(3005|3006|3822|90|3926|3924|4014|4015|4016|6307|6212|6115|4823)/.test(n))
    return { categoria: "CORRELATO", motivo: `NCM ${n.slice(0, 4)} (correlato)` };
  if (/ORTOPEDIC|PRESERVATIV|PRD FARM|^DOM\b/.test(t)) return { categoria: "CORRELATO", motivo: "classe tributária de correlato" };
  return { categoria: null, motivo: n ? `sem regra para o NCM ${n}` : "produto sem NCM" };
}

/* ─────────────────────────── Tipo do medicamento ─────────────────────────── */

export const TIPOS_MEDICAMENTO = [
  { valor: "GENERICO", rotulo: "Genérico" },
  { valor: "SIMILAR", rotulo: "Similar" },
  { valor: "REFERENCIA", rotulo: "Referência" },
  { valor: "OUTROS", rotulo: "Outros" },
] as const;

export type TipoMedicamento = (typeof TIPOS_MEDICAMENTO)[number]["valor"];

export function rotuloTipo(t: TipoMedicamento | null | undefined): string {
  return TIPOS_MEDICAMENTO.find((x) => x.valor === t)?.rotulo ?? "—";
}

/**
 * Tipo do medicamento pela classe tributária ("MED GEN …", "MED LIB SIM …", "MED LIB OUT …").
 * Automático — não passa por curadoria. `null` = não é medicamento pela classe tributária.
 */
export function tipoMedicamento(claTri: unknown): TipoMedicamento | null {
  const m = semAcento(String(claTri ?? "")).match(/^MED (?:LIB )?(GEN|SIM|REF|OUTROS|OUT)\b/);
  if (!m) return null;
  return ({ GEN: "GENERICO", SIM: "SIMILAR", REF: "REFERENCIA", OUT: "OUTROS", OUTROS: "OUTROS" } as const)[
    m[1] as "GEN" | "SIM" | "REF" | "OUT" | "OUTROS"
  ];
}

/**
 * O medicamento entra na faixa "Genéricos e Similares" dos contratos? Genérico e similar, sim;
 * referência, não. "Outros" (liberados) — R$ 14,3 mi em 12 meses — **sim por padrão** (decisão do
 * negócio, nov/2026, como na apuração manual), mas cada produto passa UMA vez pela curadoria; a
 * resposta fica gravada e não é perguntada de novo.
 */
export function genericoSimilarPadrao(tipo: TipoMedicamento | null): boolean | null {
  if (tipo === "GENERICO" || tipo === "SIMILAR" || tipo === "OUTROS") return true;
  if (tipo === "REFERENCIA") return false;
  return null;
}

/* ─────────────────────────── Classificação do produto ─────────────────────────── */

/** Um produto ativo como a consulta do ERP o devolve (já normalizado na borda). */
export interface ProdutoErp {
  codigo: number;
  descricao: string;
  codFabricante: number | null;
  fabricante: string;
  /** Razão social do fornecedor ligada ao fabricante (a mais recente, sem os "ZZ" desativados). */
  fornecedor: string;
  /** "Medicamentos" / "Não Medicamentos" — o que o ERP diz hoje (só referência). */
  categoriaErp: string;
  ncm: string;
  claTri: string;
  venda90d: number;
}

/** Decisão gravada da curadoria sobre um produto. */
export interface DecisaoProduto {
  categoria: CategoriaProduto;
  /** Só para medicamento: entra em "Genéricos e Similares"? `null` = não decidido. */
  genericoSimilar: boolean | null;
  /** NCM + classe tributária no momento da decisão — se mudar, a decisão volta para revisão. */
  assinatura: string;
}

export const MOTIVOS_PENDENCIA = {
  fornecedor_sem_categoria: "Fornecedor sem categoria",
  diverge_do_fornecedor: "Sugestão diverge do fornecedor",
  sem_sugestao: "Sem sugestão pelo NCM",
  medicamento_outros: "Medicamento \"Outros\": confirmar Genéricos e Similares",
  sinal_mudou: "NCM ou classe tributária mudou desde a decisão",
} as const;

export type MotivoPendencia = keyof typeof MOTIVOS_PENDENCIA;

export type OrigemCategoria = "curadoria" | "fornecedor" | "fornecedor_ncm";

export const ROTULO_ORIGEM: Record<OrigemCategoria, string> = {
  curadoria: "Curadoria",
  fornecedor: "Fornecedor",
  fornecedor_ncm: "Fornecedor + NCM",
};

export interface Classificacao {
  /** Categoria em vigor para o cálculo. `null` = ainda sem categoria (fica fora das faixas). */
  categoria: CategoriaProduto | null;
  origem: OrigemCategoria | null;
  sugestao: Sugestao;
  tipo: TipoMedicamento | null;
  /** Em vigor (medicamento): entra em "Genéricos e Similares"? `null` fora de medicamento. */
  genericoSimilar: boolean | null;
  /** O que a curadoria precisa olhar. Vazio = resolvido. */
  pendencias: MotivoPendencia[];
}

/** NCM + classe tributária, normalizados — a "impressão digital" fiscal do produto. */
export function assinaturaDoProduto(p: Pick<ProdutoErp, "ncm" | "claTri">): string {
  return `${soDigitos(p.ncm)}|${semAcento(p.claTri)}`;
}

/**
 * A regra central: categoria em vigor + o que falta decidir. Prioridade: curadoria > fornecedor >
 * sugestão. A sugestão nunca SOBREPÕE o fornecedor sozinha: quando discorda, o produto fica com a
 * categoria do fornecedor e vai para a fila — quem troca é uma pessoa, uma vez.
 */
export function classificarProduto(
  p: Pick<ProdutoErp, "ncm" | "claTri">,
  categoriaFornecedor: CategoriaFornecedor | null,
  decisao: DecisaoProduto | null,
): Classificacao {
  const sugestao = sugerirCategoria(p.ncm, p.claTri);
  const tipo = tipoMedicamento(p.claTri);
  const pendencias: MotivoPendencia[] = [];

  if (decisao) {
    const mudou = decisao.assinatura !== assinaturaDoProduto(p);
    if (mudou) pendencias.push("sinal_mudou");
    const ehMed = decisao.categoria === "MEDICAMENTO";
    if (ehMed && tipo === "OUTROS" && decisao.genericoSimilar == null && !mudou)
      pendencias.push("medicamento_outros");
    return {
      categoria: decisao.categoria,
      origem: "curadoria",
      sugestao,
      tipo,
      genericoSimilar: ehMed ? (decisao.genericoSimilar ?? genericoSimilarPadrao(tipo)) : null,
      pendencias,
    };
  }

  let categoria: CategoriaProduto | null = null;
  let origem: OrigemCategoria | null = null;
  if (categoriaFornecedor == null) {
    pendencias.push("fornecedor_sem_categoria");
  } else if (categoriaFornecedor === "NAO_MEDICAMENTO") {
    if (sugestao.categoria && sugestao.categoria !== "MEDICAMENTO") {
      categoria = sugestao.categoria;
      origem = "fornecedor_ncm";
    } else if (sugestao.categoria === "MEDICAMENTO") {
      pendencias.push("diverge_do_fornecedor");
    } else {
      pendencias.push("sem_sugestao");
    }
  } else {
    categoria = categoriaFornecedor;
    origem = "fornecedor";
    if (sugestao.categoria && sugestao.categoria !== categoriaFornecedor) pendencias.push("diverge_do_fornecedor");
  }

  if (categoria === "MEDICAMENTO" && tipo === "OUTROS") pendencias.push("medicamento_outros");
  return {
    categoria,
    origem,
    sugestao,
    tipo,
    genericoSimilar: categoria === "MEDICAMENTO" ? genericoSimilarPadrao(tipo) : null,
    pendencias,
  };
}

/* ─────────────────────────── Resumo por fornecedor ─────────────────────────── */

export interface ResumoFornecedor {
  codFabricante: number;
  fabricante: string;
  fornecedor: string;
  categoria: CategoriaFornecedor | null;
  produtos: number;
  venda90d: number;
  /** Quantos produtos por categoria SUGERIDA (o que mostra que o fornecedor é misto). */
  porSugestao: Partial<Record<CategoriaProduto | "SEM", { produtos: number; venda: number }>>;
  pendentes: number;
}

/** Fornecedor "misto": a sugestão espalha os produtos em mais de uma categoria. */
export function ehMisto(r: Pick<ResumoFornecedor, "porSugestao">): boolean {
  return Object.keys(r.porSugestao).filter((k) => k !== "SEM").length > 1;
}

/* ─────────────────────────── Importação da planilha ─────────────────────────── */

/** Cabeçalhos do modelo (o portal lê Código e Categoria; os outros são para a pessoa se achar). */
export const COLUNAS_MODELO = ["Código", "Fabricante", "Fornecedor", "Categoria"] as const;

export const MAX_LINHAS_PLANILHA = 5000;

export interface LinhaLida {
  linha: number;
  codFabricante: number;
  categoria: CategoriaFornecedor;
}

export interface Rejeitada {
  linha: number;
  texto: string;
  motivo: string;
}

export interface LeituraPlanilha {
  linhas: LinhaLida[];
  rejeitadas: Rejeitada[];
  /** Linhas com Código e Categoria em branco — não mexem em nada (vazio nunca apaga). */
  emBranco: number;
  /** Erro que impede a leitura inteira (cabeçalho ausente). */
  erro: string | null;
}

const norm = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Lê a planilha (matriz de células, `raw: true`). Procura nas 10 primeiras linhas o cabeçalho com
 * "Código" e "Categoria". Categoria em branco **não apaga** a do fornecedor (tirar categoria é gesto
 * explícito na tela, com permissão de excluir). Código repetido com categorias diferentes recusa as
 * duas linhas: não há como saber qual vale.
 */
export function lerPlanilhaFornecedores(matriz: readonly (readonly unknown[])[]): LeituraPlanilha {
  const saida: LeituraPlanilha = { linhas: [], rejeitadas: [], emBranco: 0, erro: null };
  let cab = -1;
  let iCod = -1;
  let iCat = -1;
  for (let i = 0; i < Math.min(10, matriz.length); i++) {
    const cels = (matriz[i] ?? []).map(norm);
    const c = cels.findIndex((x) => x === "codigo" || x === "cod" || x === "cod. fabricante" || x === "codigo do fabricante");
    const k = cels.findIndex((x) => x === "categoria");
    if (c >= 0 && k >= 0) {
      cab = i;
      iCod = c;
      iCat = k;
      break;
    }
  }
  if (cab < 0) {
    saida.erro = "Não achei as colunas \"Código\" e \"Categoria\" nas primeiras linhas. Use o modelo do portal.";
    return saida;
  }

  const porCodigo = new Map<number, LinhaLida>();
  const conflito = new Set<number>();
  for (let i = cab + 1; i < matriz.length; i++) {
    const cels = matriz[i] ?? [];
    const textoCod = String(cels[iCod] ?? "").trim();
    const textoCat = String(cels[iCat] ?? "").trim();
    const nLinha = i + 1;
    if (!textoCod && !textoCat) continue;
    if (!textoCat) {
      saida.emBranco++;
      continue;
    }
    const cod = /^\d+(\.0+)?$/.test(textoCod) ? Number(textoCod) : NaN;
    if (!Number.isInteger(cod) || cod <= 0) {
      saida.rejeitadas.push({ linha: nLinha, texto: textoCod || "(vazio)", motivo: "Código do fabricante inválido" });
      continue;
    }
    const categoria = lerCategoria(textoCat);
    if (!categoria) {
      saida.rejeitadas.push({ linha: nLinha, texto: textoCat, motivo: "Categoria não reconhecida" });
      continue;
    }
    const anterior = porCodigo.get(cod);
    if (anterior && anterior.categoria !== categoria) conflito.add(cod);
    if (!anterior) porCodigo.set(cod, { linha: nLinha, codFabricante: cod, categoria });
    if (porCodigo.size > MAX_LINHAS_PLANILHA) {
      saida.erro = `A planilha passa de ${MAX_LINHAS_PLANILHA} linhas.`;
      return saida;
    }
  }
  for (const cod of Array.from(conflito)) {
    const l = porCodigo.get(cod)!;
    saida.rejeitadas.push({ linha: l.linha, texto: String(cod), motivo: "Código repetido com categorias diferentes" });
    porCodigo.delete(cod);
  }
  saida.linhas = Array.from(porCodigo.values());
  saida.rejeitadas.sort((a, b) => a.linha - b.linha);
  return saida;
}

export interface Alteracao {
  codFabricante: number;
  de: CategoriaFornecedor | null;
  para: CategoriaFornecedor;
}

export interface ComparacaoImportacao {
  alterar: Alteracao[];
  iguais: number;
  /** Códigos que não são de nenhum fabricante com produto ativo. */
  desconhecidos: number[];
}

/**
 * O que a importação faria contra o cadastro atual. Usada na prévia (navegador) e de novo no
 * servidor ao gravar — a prévia não é garantia, é a mesma conta feita duas vezes.
 */
export function compararImportacao(
  linhas: readonly Pick<LinhaLida, "codFabricante" | "categoria">[],
  atuais: ReadonlyMap<number, CategoriaFornecedor>,
  conhecidos: ReadonlySet<number>,
): ComparacaoImportacao {
  const saida: ComparacaoImportacao = { alterar: [], iguais: 0, desconhecidos: [] };
  for (const l of linhas) {
    if (!conhecidos.has(l.codFabricante)) {
      saida.desconhecidos.push(l.codFabricante);
      continue;
    }
    const de = atuais.get(l.codFabricante) ?? null;
    if (de === l.categoria) saida.iguais++;
    else saida.alterar.push({ codFabricante: l.codFabricante, de, para: l.categoria });
  }
  return saida;
}

/* ─────────────────────────────── Alerta ─────────────────────────────── */

export const INTERVALO_MIN = { min: 5, max: 1440, padrao: 30 };

/** Padrão: seg a sex, 08h às 18h (janela contínua, fim exclusivo — a regra do Monitor). */
export const AGENDA_ALERTA_PADRAO: Agenda = { diasSemana: [1, 2, 3, 4, 5], horaInicio: 8, horaFim: 18 };

/**
 * O cron roda a cada 5 min; um envio às 10:00:02 e a rodada das 10:15:01 dariam 14:59 e a mensagem
 * escorregaria para 10:20. A folga absorve o atraso de disparo sem permitir dois envios por rodada.
 */
export const FOLGA_INTERVALO_MS = 60_000;

export interface ConfigAlerta extends Agenda {
  ativo: boolean;
  destinoIds: readonly number[];
  intervaloMin: number;
  avisarFornecedores: boolean;
  avisarCuradoria: boolean;
  avisarResolvido: boolean;
}

export interface EstadoAlerta {
  /** Envio do primeiro aviso do episódio atual; `null` = nada avisado. */
  avisadoEm: number | null;
  ultimoEnvioEm: number | null;
}

export interface Pendencias {
  /** Fornecedores com produto ativo e sem categoria (nome, para a mensagem). */
  fornecedores: readonly string[];
  /** Produtos aguardando curadoria. */
  produtos: number;
}

/** O que conta como pendência para ESTA configuração. */
export function contagemDoAlerta(cfg: Pick<ConfigAlerta, "avisarFornecedores" | "avisarCuradoria">, p: Pendencias): number {
  return (cfg.avisarFornecedores ? p.fornecedores.length : 0) + (cfg.avisarCuradoria ? p.produtos : 0);
}

export type DecisaoAlerta =
  | { acao: "avisar"; repeticao: boolean }
  | { acao: "resolvido" }
  | { acao: "limpar" }
  | { acao: "nada"; motivo: string };

/**
 * O que fazer nesta rodada. Pendência é CONDIÇÃO que dura: o primeiro aviso marca `avisadoEm`, os
 * seguintes saem a cada `intervaloMin`; quando zera, sai o "resolvido" — só se algo foi avisado
 * (quem não soube do problema não precisa saber que acabou) — e o estado é limpo.
 *
 * Fora da agenda nada sai, nem o resolvido: ele espera a próxima janela, e o estado fica até lá.
 */
export function decidirAlerta(cfg: ConfigAlerta, estado: EstadoAlerta, qtd: number, agora: Date): DecisaoAlerta {
  if (!cfg.ativo) return estado.avisadoEm != null ? { acao: "limpar" } : { acao: "nada", motivo: "inativo" };
  if (cfg.destinoIds.length === 0) return { acao: "nada", motivo: "sem destinos WhatsApp" };
  if (qtd === 0 && estado.avisadoEm == null) return { acao: "nada", motivo: "sem pendência" };
  if (!estaAtivoAgora(normalizarAgenda(cfg), agora)) return { acao: "nada", motivo: "fora da agenda" };
  if (qtd === 0) return cfg.avisarResolvido ? { acao: "resolvido" } : { acao: "limpar" };
  if (estado.avisadoEm == null) return { acao: "avisar", repeticao: false };
  const ultimo = estado.ultimoEnvioEm ?? estado.avisadoEm;
  if (agora.getTime() - ultimo + FOLGA_INTERVALO_MS >= cfg.intervaloMin * 60_000) return { acao: "avisar", repeticao: true };
  return { acao: "nada", motivo: "dentro do intervalo" };
}

/** Quantos fornecedores a mensagem lista antes do "…e mais N". */
export const MAX_NA_MENSAGEM = 10;

export const CAMINHO_PAINEL = "/negocios/fornecedores";

export function mensagemDoAlerta(
  cfg: Pick<ConfigAlerta, "avisarFornecedores" | "avisarCuradoria">,
  p: Pendencias,
  link: string | null,
  opcoes: { teste?: boolean; repeticao?: boolean } = {},
): string | null {
  if (contagemDoAlerta(cfg, p) === 0) return null;
  const linhas = [`${opcoes.teste ? "[TESTE] " : ""}*Classificação de Fornecedores*${opcoes.repeticao ? " (lembrete)" : ""}`];
  if (cfg.avisarFornecedores && p.fornecedores.length > 0) {
    linhas.push(`${contar(p.fornecedores.length, "fornecedor", "fornecedores")} com produto ativo sem categoria:`);
    for (const n of p.fornecedores.slice(0, MAX_NA_MENSAGEM)) linhas.push(`• ${n}`);
    const resto = p.fornecedores.length - MAX_NA_MENSAGEM;
    if (resto > 0) linhas.push(`…e mais ${contar(resto, "fornecedor", "fornecedores")}.`);
  }
  if (cfg.avisarCuradoria && p.produtos > 0) {
    if (linhas.length > 1) linhas.push("");
    linhas.push(`${contar(p.produtos, "produto", "produtos")} aguardando curadoria.`);
  }
  linhas.push("", "Sem categoria, o produto fica fora das faixas de repasse dos contratos.");
  if (link) linhas.push(`Classifique no portal: ${link}`);
  return linhas.join("\n");
}

export function mensagemResolvido(link: string | null, teste = false): string {
  const linhas = [
    `${teste ? "[TESTE] " : ""}*Classificação de Fornecedores* — resolvido`,
    "Não há mais pendência de classificação. Os avisos param até surgir um caso novo.",
  ];
  if (link) linhas.push("", `Painel: ${link}`);
  return linhas.join("\n");
}

/** Resumo de uma linha para o cartão do alerta. */
export function descreverAlerta(c: Pick<ConfigAlerta, "intervaloMin" | "avisarFornecedores" | "avisarCuradoria" | "avisarResolvido">): string {
  const dur = c.intervaloMin % 60 === 0 && c.intervaloMin >= 60 ? `${c.intervaloMin / 60} h` : `${c.intervaloMin} min`;
  const oque = [c.avisarFornecedores && "fornecedores", c.avisarCuradoria && "curadoria"].filter(Boolean).join(" + ");
  return `${oque || "nada marcado"} · a cada ${dur}${c.avisarResolvido ? " · avisa o resolvido" : ""}`;
}

export function problemaNoAlerta(c: ConfigAlerta): string | null {
  if (!Number.isInteger(c.intervaloMin) || c.intervaloMin < INTERVALO_MIN.min || c.intervaloMin > INTERVALO_MIN.max)
    return `O intervalo vai de ${INTERVALO_MIN.min} a ${INTERVALO_MIN.max} minutos.`;
  if (!c.ativo) return null;
  if (c.destinoIds.length === 0) return "Escolha ao menos um contato para receber o alerta.";
  if (c.diasSemana.length === 0) return "Marque ao menos um dia da semana.";
  if (c.horaFim <= c.horaInicio) return "O fim da janela tem de ser depois do início.";
  if (!c.avisarFornecedores && !c.avisarCuradoria) return "Marque o que o alerta vigia.";
  return null;
}
