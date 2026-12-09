/**
 * Regras puras do relatório **Estoque por Endereço** (Relatórios, nov/2026; nasceu "Quarentena
 * ERP" e foi renomeado em 26/11/2026 — a chave técnica `quarentena-erp` ficou).
 *
 * Lotes guardados numa RUA do armazém de um estabelecimento, ao vivo da consulta
 * `produtos_quarentena_erp` (1062). Estabelecimento e rua são PARÂMETROS escolhidos na tela
 * (decisão do negócio, 25/11/2026); o padrão é SC na rua 42, a rua de quarentena de SC.
 *
 * ⚠️ A consulta devolve só QUANTIDADES por lote — não há custo nem preço. Para valor em reais da
 * quarentena, o relatório é o Estoque Disponível × Quarentena (consulta 1048).
 *
 * Mora no `shared/` porque a tela (colunas, filtros, cartões) e a planilha leem o mesmo registro.
 */

import { formatarDataBr, type DiaIso } from "./datas";

/* Na tela e no código, "rua" (`cod_rua` da 1062) é o CÓDIGO DA ZONA do armazém (consulta 1063). */

/** Uma linha da 1062 (um LOTE num endereço), já normalizada na borda (`server/erpQueries.ts`). */
export interface LoteQuarentena {
  /**
   * Zona do armazém de onde o lote veio. A 1062 NÃO devolve a zona: o portal consulta uma zona por
   * vez e marca cada lote com a zona da consulta (ver `server/relatoriosQuarentenaERPFontes.ts`).
   */
  zona: number;
  /** Nome da zona no cadastro da 1063 (null se o cadastro não respondeu). */
  zonaNome: string | null;
  codigo: number;
  produto: string;
  fabricante: string | null;
  lote: string | null;
  /** Validade do lote; null = a consulta não trouxe (existe no ERP). */
  vencimento: DiaIso | null;
  /** Endereço físico no armazém (`Loc_Fis`, ex.: "87-01-1"). */
  endereco: string | null;
  /** Saldo do lote em UNIDADES (`Qtd_Saldo`). */
  saldo: number;
  /** Unidades por caixa (`Qtd_EmbFec`). */
  unPorCaixa: number | null;
  /**
   * Saldo em CAIXAS (`Qtd_CxaFec`), lido COMO A CONSULTA MANDA — a tela não recalcula. Medido em
   * 25/11/2026: com mais de 1 un./caixa costuma ser `saldo ÷ unPorCaixa`, fracionário (46 ÷ 24 =
   * 1,92); com 1 un./caixa vem 0 (saldo 3, 10…). ⏳ Confirmar com quem cuida do armazém o que o ERP
   * chama de "caixa fechada" antes de usar o número em alguma conta.
   */
  caixas: number | null;
}

/* ──────────────────────────── Parâmetros ──────────────────────────── */

/** Estabelecimentos da consulta (`cod_estab`). */
export const ESTABELECIMENTOS_QUARENTENA = [
  { valor: 1, sigla: "SC" },
  { valor: 2, sigla: "RS" },
] as const;

export type EstabelecimentoQuarentena = (typeof ESTABELECIMENTOS_QUARENTENA)[number]["valor"];

/**
 * Estabelecimento com que a tela abre. Zona não tem padrão: a tela abre VAZIA e só pesquisa com
 * filtro (decisão do negócio, 26/11/2026). O `cod_rua` da 1062 é o código da ZONA (ver `ZonaArmazem`).
 */
export const ESTAB_PADRAO: EstabelecimentoQuarentena = 1;
export const RUA_MAX = 9999;

/**
 * Quantas zonas de uma vez. ⚠️ A API recusa lista no `cod_rua` (HTTP 400 "For input string:
 * \"41,42\"" — o parâmetro está cadastrado como NÚMERO, o mesmo caso da 1058), mesmo com o SQL em
 * `IN`. Por isso o portal faz UMA consulta por zona e junta. O teto cobre "marcar todas" do maior
 * estabelecimento (SC tem 41 zonas) com folga — é só a trava contra pedido absurdo na API.
 */
export const ZONAS_MAX = 100;

/**
 * Acima de quantas zonas a pesquisa EXIGE fabricante ou produto (decisão do negócio, 26/11/2026: "a
 * tela abre vazia e obriga algum filtro para a pesquisa não ficar lenta"). Medido: todas as 41 zonas
 * de SC = 41 consultas, ~12 s e ~17 mil lotes; com o filtro, o servidor devolve só os lotes dele.
 */
export const ZONAS_SEM_FILTRO = 10;

/**
 * Filtro de fabricante/produto da PESQUISA (múltipla escolha, em cascata). As opções saem do catálogo
 * da consulta 1048 (`ProdutoCatalogo`): a 1062 só responde depois de escolhidas as zonas.
 */
export interface FiltroPesquisa {
  fabricantes: string[];
  produtos: number[];
}

/** Um produto do catálogo que alimenta os filtros (consulta 1048 do estado). */
export interface ProdutoCatalogo {
  codigo: number;
  produto: string;
  fabricante: string;
}

/**
 * Aplica o filtro da pesquisa: fabricante entre os escolhidos (se houver) E produto entre os
 * escolhidos (se houver) — a mesma cascata da tela, onde os produtos oferecidos são só os dos
 * fabricantes marcados.
 */
export function aplicarFiltroPesquisa<T extends Pick<LoteQuarentena, "codigo" | "fabricante">>(
  lotes: readonly T[],
  filtro: FiltroPesquisa,
): T[] {
  const fab = new Set(filtro.fabricantes);
  const prod = new Set(filtro.produtos);
  if (fab.size === 0 && prod.size === 0) return [...lotes];
  return lotes.filter((l) => (fab.size === 0 || fab.has(l.fabricante ?? "")) && (prod.size === 0 || prod.has(l.codigo)));
}

/** Mensagem de por que a pesquisa não pode sair; null = pode. Mesma regra na tela e no servidor. */
export function motivoParaNaoPesquisar(zonas: number, filtro: FiltroPesquisa): string | null {
  if (zonas === 0) return "Escolha ao menos uma zona.";
  if (zonas > ZONAS_MAX) return `Escolha no máximo ${ZONAS_MAX} zonas.`;
  if (zonas > ZONAS_SEM_FILTRO && filtro.fabricantes.length === 0 && filtro.produtos.length === 0) {
    return `Com mais de ${ZONAS_SEM_FILTRO} zonas, escolha ao menos um fabricante ou produto.`;
  }
  return null;
}

/**
 * Zonas por chamada ao servidor. A pesquisa é percorrida em PARTES conduzidas pela tela (o mesmo
 * desenho do Vendas por Fabricante): cada parte dura ~1–2 s e alimenta uma barra de progresso real,
 * em vez de uma requisição de 10+ s sem nada para mostrar. Igual à concorrência do servidor
 * (6 consultas em paralelo), então cada parte é uma "rodada" dele.
 */
export const ZONAS_POR_PARTE = 6;

/** Divide as zonas da pesquisa em partes de `tamanho`, na ordem recebida (sem repetidas). */
export function partesDaPesquisa(zonas: readonly number[], tamanho = ZONAS_POR_PARTE): number[][] {
  const unicas = Array.from(new Set(zonas));
  const partes: number[][] = [];
  for (let i = 0; i < unicas.length; i += tamanho) partes.push(unicas.slice(i, i + tamanho));
  return partes;
}

/** "42 · AVARIA IDENTF CLIENT", ou só o código quando o cadastro não deu o nome. */
export function textoDaZona(l: Pick<LoteQuarentena, "zona" | "zonaNome">): string {
  return l.zonaNome ? `${l.zona} · ${l.zonaNome}` : String(l.zona);
}

export function siglaDoEstab(estab: number): string {
  return ESTABELECIMENTOS_QUARENTENA.find((e) => e.valor === estab)?.sigla ?? String(estab);
}

/* ──────────────────────────── Zonas do armazém (consulta 1063) ──────────────────────────── */

/**
 * Uma ZONA do armazém, do cadastro da consulta 1063. ⚠️ O `cod_rua` que a 1062 recebe é o CÓDIGO
 * DA ZONA (`Cod_Zon`), não o número da rua física — medido em 25/11/2026: a "rua 42" de SC é a zona
 * 42 "AVARIA IDENTF CLIENT", ruas físicas 87 a 87, e os lotes vêm nos endereços `87-01-x`.
 * Chave = (estabelecimento, zona), como no ERP.
 */
export interface ZonaArmazem {
  estab: number;
  codigo: number;
  descricao: string;
  /** Faixa de ruas FÍSICAS da zona (`Num_RuaIni`–`Num_RuaFim`). */
  ruaIni: number | null;
  ruaFim: number | null;
}

/**
 * As zonas de UM estabelecimento, uma por código, em ordem de código. A 1063 ignora o parâmetro e
 * devolve todos os estabelecimentos (inclusive o 0), então o recorte é aqui.
 *
 * ⚠️ O mesmo (estabelecimento, zona) aparece em mais de um DEPÓSITO (`Cod_Dep`), às vezes com NOME
 * diferente — medido: a zona 1 do RS é "TRS" no depósito 0 e "PULMÃO" nos depósitos 1 e 2. Como a
 * 1062 recebe só estabelecimento e zona, ela traz os lotes de todos os depósitos; então a tela
 * mostra a zona UMA vez, com os nomes distintos juntos ("TRS / PULMÃO") e a faixa de ruas somada.
 * Ficar com o primeiro nome esconderia parte do que a consulta devolve.
 */
export function zonasDoEstab(zonas: readonly ZonaArmazem[], estab: number): ZonaArmazem[] {
  const porCodigo = new Map<number, ZonaArmazem>();
  for (const z of zonas) {
    if (z.estab !== estab) continue;
    const ja = porCodigo.get(z.codigo);
    if (!ja) {
      porCodigo.set(z.codigo, { ...z });
      continue;
    }
    if (!ja.descricao.split(" / ").includes(z.descricao)) ja.descricao = `${ja.descricao} / ${z.descricao}`;
    const menor = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.min(a, b));
    const maior = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.max(a, b));
    ja.ruaIni = menor(ja.ruaIni, z.ruaIni);
    ja.ruaFim = maior(ja.ruaFim, z.ruaFim);
  }
  return Array.from(porCodigo.values()).sort((a, b) => a.codigo - b.codigo);
}

/** "rua 87" ou "ruas 20 a 30" — a faixa física da zona, para o seletor. */
export function ruasDaZona(z: Pick<ZonaArmazem, "ruaIni" | "ruaFim">): string {
  if (z.ruaIni == null && z.ruaFim == null) return "";
  if (z.ruaIni == null || z.ruaFim == null || z.ruaIni === z.ruaFim) return `rua ${z.ruaIni ?? z.ruaFim}`;
  return `ruas ${z.ruaIni} a ${z.ruaFim}`;
}

/** "42 · AVARIA IDENTF CLIENT" — o nome da zona no seletor e no título. */
export function rotuloZona(z: Pick<ZonaArmazem, "codigo" | "descricao">): string {
  return `${z.codigo} · ${z.descricao}`;
}

/* ──────────────────────────── Vencimento ──────────────────────────── */

/** Lote vencido = validade ANTES de hoje (no dia do vencimento ainda vale). Sem validade, não é. */
export function estaVencido(l: Pick<LoteQuarentena, "vencimento">, hoje: DiaIso): boolean {
  return l.vencimento != null && l.vencimento < hoje;
}

/* ──────────────────────────── Totais (cartões) ──────────────────────────── */

export interface TotaisQuarentena {
  lotes: number;
  produtos: number;
  fabricantes: number;
  unidades: number;
  lotesVencidos: number;
  unidadesVencidas: number;
}

/** Os cartões somam o que está EM TELA (o pai passa as linhas já filtradas). */
export function totalizarQuarentena(lotes: readonly LoteQuarentena[], hoje: DiaIso): TotaisQuarentena {
  const produtos = new Set<number>();
  const fabricantes = new Set<string>();
  let unidades = 0;
  let lotesVencidos = 0;
  let unidadesVencidas = 0;
  for (const l of lotes) {
    produtos.add(l.codigo);
    if (l.fabricante) fabricantes.add(l.fabricante);
    unidades += l.saldo;
    if (estaVencido(l, hoje)) {
      lotesVencidos++;
      unidadesVencidas += l.saldo;
    }
  }
  return { lotes: lotes.length, produtos: produtos.size, fabricantes: fabricantes.size, unidades, lotesVencidos, unidadesVencidas };
}

/* ──────────────────────────── Colunas ──────────────────────────── */

const NUM = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const DUAS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatarCaixas(v: number | null): string {
  return v == null ? "" : DUAS.format(v);
}

/**
 * Registro ÚNICO das colunas — grade e planilha saem daqui (coluna nova = 1 linha). `texto` é o
 * valor EXIBIDO, que é também o que o funil filtra; `planilha` é o valor da célula (número como
 * número, para a planilha somar e ordenar).
 */
export interface ColunaQuarentena {
  key: keyof LoteQuarentena;
  rotulo: string;
  align?: "left" | "right";
  largura: number;
  /** Coluna categórica (poucos valores distintos) — ganha o funil de filtro. */
  filtravel?: boolean;
  texto: (l: LoteQuarentena) => string;
  planilha: (l: LoteQuarentena) => string | number;
}

const ou = (v: string | null) => v ?? "";

/* Ordem = o PADRÃO da tela para todos (decisão do negócio, 26/11/2026): Endereço · Cód. Produto ·
   Produto · Fabricante · Lote · Vencimento · Saldo Lote; Zona, Caixas e Un./caixa vêm por último e
   nascem ocultas (`COLUNAS_OCULTAS_PADRAO`). */
export const COLUNAS_QUARENTENA: ColunaQuarentena[] = [
  { key: "endereco", rotulo: "Endereço", largura: 100, filtravel: true, texto: (l) => ou(l.endereco), planilha: (l) => ou(l.endereco) },
  { key: "codigo", rotulo: "Cód. Produto", align: "right", largura: 100, texto: (l) => String(l.codigo), planilha: (l) => l.codigo },
  { key: "produto", rotulo: "Produto", largura: 320, texto: (l) => l.produto, planilha: (l) => l.produto },
  { key: "fabricante", rotulo: "Fabricante", largura: 170, filtravel: true, texto: (l) => ou(l.fabricante), planilha: (l) => ou(l.fabricante) },
  { key: "lote", rotulo: "Lote", largura: 120, texto: (l) => ou(l.lote), planilha: (l) => ou(l.lote) },
  {
    key: "vencimento",
    rotulo: "Vencimento",
    largura: 110,
    filtravel: true,
    texto: (l) => (l.vencimento ? formatarDataBr(l.vencimento) : ""),
    planilha: (l) => l.vencimento ?? "",
  },
  { key: "saldo", rotulo: "Saldo Lote", align: "right", largura: 100, texto: (l) => NUM.format(l.saldo), planilha: (l) => l.saldo },
  { key: "zona", rotulo: "Zona", largura: 200, filtravel: true, texto: textoDaZona, planilha: textoDaZona },
  { key: "caixas", rotulo: "Caixas", align: "right", largura: 90, texto: (l) => formatarCaixas(l.caixas), planilha: (l) => l.caixas ?? "" },
  {
    key: "unPorCaixa",
    rotulo: "Un./caixa",
    align: "right",
    largura: 90,
    texto: (l) => (l.unPorCaixa == null ? "" : NUM.format(l.unPorCaixa)),
    planilha: (l) => l.unPorCaixa ?? "",
  },
];

/** Colunas que nascem OCULTAS para quem ainda não arrumou a grade (seguem no botão "Colunas"). */
export const COLUNAS_OCULTAS_PADRAO: readonly string[] = ["zona", "caixas", "unPorCaixa"];

/** Texto exibido de uma coluna pela chave — alimenta funil e ordenação de texto. */
export function textoDaColunaQuarentena(l: LoteQuarentena, key: string): string {
  return COLUNAS_QUARENTENA.find((c) => c.key === key)?.texto(l) ?? "";
}

/**
 * Colunas da PLANILHA = as da tela, na ordem e com as ocultas de fora (pedido do negócio, 26/11/2026:
 * "exportar conforme está na tela"). Recebe as chaves que a grade desenha; chave desconhecida ou
 * repetida é ignorada. Sem chave válida (nada informado, ou tudo oculto) volta ao registro inteiro —
 * planilha sem coluna não serve a ninguém.
 */
export function colunasParaExportar(chaves?: readonly string[]): ColunaQuarentena[] {
  const porChave = new Map<string, ColunaQuarentena>(COLUNAS_QUARENTENA.map((c) => [c.key, c]));
  const escolhidas = Array.from(new Set(chaves ?? [])).flatMap((k) => porChave.get(k) ?? []);
  return escolhidas.length > 0 ? escolhidas : COLUNAS_QUARENTENA;
}

/**
 * Chave estável da linha: zona + produto + lote + endereço (um lote num endereço é único dentro de
 * uma zona — medido: 478/478 sem repetição; a zona entra porque a tela junta várias).
 */
export function chaveDoLote(l: LoteQuarentena): string {
  return `${l.zona}|${l.codigo}|${l.lote ?? ""}|${l.endereco ?? ""}`;
}

/**
 * Junta o resultado de várias consultas de zona numa lista só, marcando cada lote com a zona e o
 * nome dela. Um lote que viesse em duas zonas (não deveria: a zona é uma faixa de ruas) aparece uma
 * vez, na primeira.
 */
export function juntarZonas(
  porZona: readonly { zona: number; lotes: readonly Omit<LoteQuarentena, "zona" | "zonaNome">[] }[],
  nomes: ReadonlyMap<number, string>,
): LoteQuarentena[] {
  const vistos = new Set<string>();
  const saida: LoteQuarentena[] = [];
  for (const { zona, lotes } of porZona) {
    for (const l of lotes) {
      const chave = chaveSemZona(l);
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      saida.push({ ...l, zona, zonaNome: nomes.get(zona) ?? null });
    }
  }
  return saida;
}

/** O mesmo lote físico (produto + lote + endereço), venha de que zona vier. */
function chaveSemZona(l: Pick<LoteQuarentena, "codigo" | "lote" | "endereco">): string {
  return `${l.codigo}|${l.lote ?? ""}|${l.endereco ?? ""}`;
}

/**
 * Junta as partes da pesquisa (cada uma já juntada no servidor por `juntarZonas`) com a MESMA regra
 * de repetido: lote que apareça em zonas de partes diferentes entra uma vez, na 1ª. Sem isto a
 * pesquisa em partes daria um total diferente da pesquisa inteira.
 */
export function juntarPartes(partes: readonly (readonly LoteQuarentena[])[]): LoteQuarentena[] {
  const vistos = new Set<string>();
  const saida: LoteQuarentena[] = [];
  for (const parte of partes) {
    for (const l of parte) {
      const chave = chaveSemZona(l);
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      saida.push(l);
    }
  }
  return saida;
}

/** Busca livre por código, produto, fabricante ou lote (sem acento, sem caixa). */
export function casaBuscaQuarentena(l: LoteQuarentena, busca: string): boolean {
  const q = normalizar(busca);
  if (!q) return true;
  return [String(l.codigo), l.produto, l.fabricante, l.lote].some((v) => v != null && normalizar(v).includes(q));
}

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Para mostrar "x unidades" sem casa decimal. */
export function formatarUnidades(n: number): string {
  return NUM.format(n);
}
