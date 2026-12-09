/**
 * Regras puras do relatório **Cadastro Fiscal - Produto** (Relatórios).
 *
 * O painel lista os produtos com a parametrização fiscal inconsistente que a consulta
 * `produto_farmacia_popular` (1040) devolve — hoje, os de classe tributária "FCIA POP" no
 * estabelecimento 1 (SC) **sem preço de referência da Farmácia Popular** (`Prc_RefFpb` zero ou
 * nulo). A consulta já devolve só os errados: lista vazia = cadastro em dia.
 *
 * Mora no `shared/` porque três pontas leem a mesma coisa: a tela (colunas), o export (colunas) e
 * o disparo agendado do WhatsApp (janela + mensagem).
 */

import { partesSP } from "./datas";
import { normalizarAgenda, type Agenda } from "./agenda";
import { contar } from "./plural";

/** Uma linha da consulta 1040, já normalizada na borda (`server/erpQueries.ts`). */
export interface ProdutoFiscal {
  codigo: number;
  ean: string | null;
  produto: string;
  fabricante: string | null;
  ncm: string | null;
  cest: string | null;
  /** "Nacional" | "Importado" | "Não classificado" — a consulta já devolve o texto. */
  origem: string | null;
  /** Código da classe tributária (CT). */
  ct: string | null;
  descricaoCt: string | null;
  /** Preço de referência da Farmácia Popular — é o campo que falta (0 ou nulo). */
  prcRefFcia: number | null;
}

/* ─────────────────────────────── Colunas ─────────────────────────────── */

/**
 * Registro ÚNICO das colunas — tabela e planilha saem daqui (coluna nova = 1 linha). `texto` é o
 * valor EXIBIDO, que é também o que o funil filtra e o que vai para a planilha.
 */
export interface ColunaFiscal {
  key: keyof ProdutoFiscal;
  rotulo: string;
  align?: "left" | "right";
  largura: number;
  /** Coluna categórica (poucos valores distintos) — ganha o funil de filtro. */
  filtravel?: boolean;
  /**
   * `false` = fica fora da GRADE (vai para a modal do produto e para a planilha). A grade mostra só
   * o que cabe na largura padrão das páginas sem barra de rolagem (pedido do negócio, out/2026).
   */
  naTabela?: boolean;
  texto: (p: ProdutoFiscal) => string;
}

const ou = (v: string | null) => v ?? "";

export function formatarPrecoRef(v: number | null): string {
  if (v == null) return "—";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/* Larguras da grade pensadas para caber, SOMADAS ao padding das células (16px cada), na largura
   padrão das páginas a partir do `xl` — abaixo disso a tela mostra cartões em vez de tabela. */
export const COLUNAS_FISCAL: ColunaFiscal[] = [
  { key: "codigo", rotulo: "Cód. Produto", align: "right", largura: 100, texto: (p) => String(p.codigo) },
  { key: "ean", rotulo: "EAN", largura: 130, naTabela: false, texto: (p) => ou(p.ean) },
  { key: "produto", rotulo: "Produto", largura: 260, texto: (p) => p.produto },
  { key: "fabricante", rotulo: "Fabricante", largura: 170, filtravel: true, texto: (p) => ou(p.fabricante) },
  { key: "ncm", rotulo: "NCM", largura: 90, filtravel: true, texto: (p) => ou(p.ncm) },
  { key: "cest", rotulo: "CEST", largura: 100, naTabela: false, texto: (p) => ou(p.cest) },
  { key: "origem", rotulo: "Origem (SC)", largura: 130, naTabela: false, texto: (p) => ou(p.origem) },
  { key: "ct", rotulo: "CT", largura: 64, filtravel: true, texto: (p) => ou(p.ct) },
  { key: "descricaoCt", rotulo: "Descrição CT", largura: 220, filtravel: true, texto: (p) => ou(p.descricaoCt) },
  {
    key: "prcRefFcia",
    rotulo: "Prç Ref. FCIA POP",
    align: "right",
    largura: 140,
    texto: (p) => formatarPrecoRef(p.prcRefFcia),
  },
];

/** As colunas da GRADE (as demais aparecem na modal do produto e na planilha). */
export const COLUNAS_FISCAL_TABELA = COLUNAS_FISCAL.filter((c) => c.naTabela !== false);

/** Texto exibido de uma coluna pela chave — alimenta funil, busca e ordenação de texto. */
export function textoDaColuna(p: ProdutoFiscal, key: string): string {
  return COLUNAS_FISCAL.find((c) => c.key === key)?.texto(p) ?? "";
}

/** Busca livre por código, EAN, produto ou fabricante (sem acento, sem caixa). */
export function casaBusca(p: ProdutoFiscal, busca: string): boolean {
  const q = normalizar(busca);
  if (!q) return true;
  return [String(p.codigo), p.ean, p.produto, p.fabricante].some((v) => v != null && normalizar(v).includes(q));
}

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/* ─────────────────────────────── Alerta ─────────────────────────────── */

/**
 * Padrão do alerta: de hora em hora, **seg a sex, das 08h às 18h** (decisão do negócio, out/2026).
 * Com `horaFimInclusiva` são 11 checagens por dia útil (08, 09, …, 18).
 */
export const AGENDA_ALERTA_PADRAO: Agenda = { diasSemana: [1, 2, 3, 4, 5], horaInicio: 8, horaFim: 18 };

/**
 * Esta é uma HORA de checagem? Dia marcado e hora (SP) entre `horaInicio` e `horaFim`, **as duas
 * pontas incluídas**.
 *
 * ⚠️ Diverge de propósito do `estaAtivoAgora` da `shared/agenda.ts`, onde o fim é EXCLUSIVO
 * (8→18 vale até 17:59). Aquela é uma JANELA contínua de monitoramento; isto aqui são checagens
 * pontuais de hora cheia, e o negócio pediu "08h às 18h" contando a das 18h. Usar a regra da
 * janela aqui faria a última checagem do dia sumir sem ninguém perceber.
 */
export function ehHoraDeChecar(agenda: Partial<Agenda> | null | undefined, quando: Date): boolean {
  const a = normalizarAgenda(agenda);
  const { hora, diaSemana } = partesSP(quando);
  if (!a.diasSemana.includes(diaSemana)) return false;
  return hora >= a.horaInicio && hora <= Math.min(a.horaFim, 23);
}

/**
 * Chave da hora em SP ("2026-10-15T08") — o disparo grava a última e não manda duas vezes na
 * mesma hora (cron repetido, reinício do serviço, alguém chamando o endpoint na mão).
 */
export function chaveDaHora(quando: Date): string {
  const p = partesSP(quando);
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${p.ano}-${dois(p.mes)}-${dois(p.dia)}T${dois(p.hora)}`;
}

/** O que o disparo agendado precisa saber da configuração salva. */
export interface EstadoDoAlerta extends Agenda {
  ativo: boolean;
  destinoIds: readonly number[];
  /** Hora (SP) do último envio — `chaveDaHora`. */
  ultimaHoraEnviada: string | null;
}

export type DecisaoDisparo =
  | { consultar: true; hora: string }
  | { consultar: false; motivo: "inativo" | "sem destinos WhatsApp" | "fora da agenda" | "já enviado nesta hora" };

/**
 * O cron chamou: vale consultar a 1040 agora? Decide ANTES da consulta (que é a parte cara) e é a
 * única regra que o disparo agendado usa — o teste que simula a semana inteira roda sobre ela.
 * Se a resposta for consultar e a lista vier com produto, envia e grava `hora`; lista vazia, nada.
 */
export function decidirDisparo(estado: EstadoDoAlerta, agora: Date): DecisaoDisparo {
  if (!estado.ativo) return { consultar: false, motivo: "inativo" };
  if (estado.destinoIds.length === 0) return { consultar: false, motivo: "sem destinos WhatsApp" };
  if (!ehHoraDeChecar(estado, agora)) return { consultar: false, motivo: "fora da agenda" };
  const hora = chaveDaHora(agora);
  if (estado.ultimaHoraEnviada === hora) return { consultar: false, motivo: "já enviado nesta hora" };
  return { consultar: true, hora };
}

/** Quantos produtos a mensagem lista antes do "…e mais N" (decisão do negócio, out/2026). */
export const MAX_PRODUTOS_NA_MENSAGEM = 10;

/**
 * Texto do WhatsApp: contagem + até 10 produtos (código – nome) + link para o painel.
 * Lista vazia não gera mensagem — quem chama nem deveria pedir, mas a regra fica aqui também.
 */
export function mensagemDoAlerta(
  produtos: readonly ProdutoFiscal[],
  linkPainel: string | null,
  teste = false,
): string | null {
  if (produtos.length === 0) return null;
  const titulo = `${teste ? "🔔 [TESTE] " : "⚠️ "}*Cadastro Fiscal - Produto*`;
  const resumo = `${contar(produtos.length, "produto", "produtos")} com classe tributária FCIA POP sem preço de referência da Farmácia Popular (SC).`;
  const lista = produtos
    .slice(0, MAX_PRODUTOS_NA_MENSAGEM)
    .map((p) => `• ${p.codigo} – ${p.produto}`);
  const resto = produtos.length - MAX_PRODUTOS_NA_MENSAGEM;
  const linhas = [titulo, resumo, "", ...lista];
  if (resto > 0) linhas.push(`…e mais ${contar(resto, "produto", "produtos")}.`);
  if (linkPainel) linhas.push("", `Veja no portal: ${linkPainel}`);
  return linhas.join("\n");
}

/**
 * Mensagem do "Enviar teste" quando a lista está VAZIA. Sem ela, o teste só funcionaria em dia de
 * problema — e o dia em que mais importa saber que o canal está vivo é justamente o dia em que
 * ninguém recebe nada (mesmo papel do teste do alerta CFV).
 */
export function mensagemDeTesteSemPendencias(linkPainel: string | null): string {
  const linhas = [
    "🔔 [TESTE] *Cadastro Fiscal - Produto*",
    "Canal de alerta OK. Agora não há nenhum produto FCIA POP sem preço de referência — enquanto for assim, o alerta não envia nada.",
  ];
  if (linkPainel) linhas.push("", `Painel: ${linkPainel}`);
  return linhas.join("\n");
}

/** Caminho do painel no portal (o link da mensagem é a base pública + isto). */
export const CAMINHO_PAINEL = "/relatorios/cadastro-fiscal";
