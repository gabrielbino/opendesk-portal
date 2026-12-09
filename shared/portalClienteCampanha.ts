/**
 * Regras puras do MEDIDOR DE CAMPANHAS do Portal do Cliente (nov/2026): o funil de cada campanha
 * de divulgação (`?o=` no link, ex.: `nf` = QR do folheto na nota fiscal), visto em
 * Administração → Contas de clientes → Campanhas. Desenho em docs/divulgacao-folheto-nf.md.
 *
 * | Etapa | De onde vem |
 * |---|---|
 * | Leram o QR | `externo_campanha_evento`, etapa `leitura` — registrada quando a página abre com `?o=` |
 * | Pediram o código | `externo_campanha_evento`, etapa `pedido_codigo` — registrada no `acesso.pedirCodigo` |
 * | Criaram conta | `externo_conta.origem` — a conta é a fonte segura, não um evento |
 *
 * As duas primeiras contam **aparelhos**, não cliques: cada evento leva um identificador anônimo
 * sorteado no navegador (`visitante`), e a UNIQUE (origem, etapa, visitante) faz quem recarrega a
 * página dez vezes contar uma. Nada de CNPJ, e-mail ou IP no evento.
 *
 * Entra no bundle do cliente: nada de `node:*` aqui.
 */

import { diaSP, somarDias, type DiaIso } from "./datas";
import { CAMPANHAS_CONHECIDAS } from "./portalCliente";

export const ETAPAS_CAMPANHA = ["leitura", "pedido_codigo"] as const;
export type EtapaCampanha = (typeof ETAPAS_CAMPANHA)[number];

// ─── Visitante ──────────────────────────────────────────────────────────────

/** 16 bytes em hex, sorteados no navegador (`crypto.getRandomValues`). */
const FORMATO_VISITANTE = /^[0-9a-f]{32}$/;

/**
 * O identificador do aparelho, se estiver no formato; senão `null`, e o evento é DESCARTADO em
 * silêncio. Medidor nunca atrapalha o acesso: quem mandou lixo só não é contado.
 */
export function visitanteValido(valor: unknown): string | null {
  return typeof valor === "string" && FORMATO_VISITANTE.test(valor) ? valor : null;
}

// ─── Dia civil de São Paulo, calculado no SQL ───────────────────────────────

const DIA_MS = 86_400_000;

/**
 * Fuso de São Paulo em ms. Constante porque o Brasil não tem mais horário de verão — a mesma
 * premissa do agrupamento diário do Suporte.
 */
export const OFFSET_SP_MS = -3 * 3_600_000;

/**
 * Dias desde 01/01/1970 no calendário de SP. O SQL agrupa pela mesma conta
 * (`FLOOR((ms + OFFSET_SP_MS) / 86400000)`), que não depende do fuso da sessão do MySQL nem do
 * processo — a VM roda em UTC e o dev em BRT (ver "Conta de DIA" no CLAUDE.md).
 */
export function numeroDoDiaSP(ms: number): number {
  return Math.floor((ms + OFFSET_SP_MS) / DIA_MS);
}

/** O dia de calendário de um número de `numeroDoDiaSP`. */
export function diaDoNumero(numero: number): DiaIso {
  return somarDias("1970-01-01", numero);
}

// ─── Funil ──────────────────────────────────────────────────────────────────

export interface ContagemCampanha {
  leituras: number;
  pedidos: number;
  contas: number;
}

export interface EtapaFunil {
  chave: keyof ContagemCampanha;
  rotulo: string;
  qtd: number;
  /** Largura da barra, 0–1, relativa à maior etapa. */
  fracao: number;
}

export interface Funil {
  etapas: EtapaFunil[];
  /** Quantos ficaram entre uma etapa e a seguinte (`quedas[0]` = leram e não pediram o código). */
  quedas: number[];
  /** Contas ÷ leituras. `null` sem leitura — não é 0% nem 100%. */
  conversao: number | null;
}

export const ROTULOS_FUNIL: Record<keyof ContagemCampanha, string> = {
  leituras: "Leram o QR",
  pedidos: "Pediram o código",
  contas: "Criaram conta",
};

/**
 * O funil da campanha. A barra é relativa à MAIOR etapa, não às leituras: se um registro de
 * leitura se perdeu (rede caiu no meio), a etapa seguinte pode passar a anterior, e a barra não
 * pode estourar a largura. A queda nunca é negativa pelo mesmo motivo.
 */
export function funilDaCampanha(c: ContagemCampanha): Funil {
  const ordem: (keyof ContagemCampanha)[] = ["leituras", "pedidos", "contas"];
  const maior = Math.max(c.leituras, c.pedidos, c.contas);
  return {
    etapas: ordem.map((chave) => ({
      chave,
      rotulo: ROTULOS_FUNIL[chave],
      qtd: c[chave],
      fracao: maior > 0 ? c[chave] / maior : 0,
    })),
    quedas: [Math.max(0, c.leituras - c.pedidos), Math.max(0, c.pedidos - c.contas)],
    conversao: c.leituras > 0 ? c.contas / c.leituras : null,
  };
}

/** Parte das contas novas do período que veio da campanha. `null` quando não houve conta nova. */
export function participacao(contasDaCampanha: number, contasNoPeriodo: number): number | null {
  return contasNoPeriodo > 0 ? contasDaCampanha / contasNoPeriodo : null;
}

// ─── Série diária ───────────────────────────────────────────────────────────

export interface PontoCampanha {
  dia: DiaIso;
  leituras: number;
  contas: number;
}

/**
 * Teto de dias do gráfico. Campanha de mais de um ano mostra o último ano: 366 barras já são o
 * limite do que se lê numa tela.
 */
export const MAX_DIAS_SERIE = 366;

/**
 * Um ponto por dia, de `inicio` a `fim`, com ZERO nos dias sem movimento.
 *
 * ⚠️ É o oposto da série de vendas dos Relatórios, que nunca inventa dia — lá o dia sem linha é
 * fim de semana sem faturamento e a barra vazia confundiria. Aqui o zero É a informação: "ninguém
 * leu o QR na terça" é exatamente o que quem acompanha a campanha precisa ver.
 */
export function serieDaCampanha(p: {
  inicio: DiaIso;
  fim: DiaIso;
  leituras: ReadonlyMap<DiaIso, number>;
  contas: ReadonlyMap<DiaIso, number>;
}): PontoCampanha[] {
  if (p.fim < p.inicio) return [];
  const primeiro = p.fim > somarDias(p.inicio, MAX_DIAS_SERIE - 1) ? somarDias(p.fim, -(MAX_DIAS_SERIE - 1)) : p.inicio;
  const serie: PontoCampanha[] = [];
  for (let dia = primeiro; dia <= p.fim; dia = somarDias(dia, 1)) {
    serie.push({ dia, leituras: p.leituras.get(dia) ?? 0, contas: p.contas.get(dia) ?? 0 });
  }
  return serie;
}

/**
 * Onde a série começa: no início do período escolhido ou, em "todo o histórico", no primeiro dia
 * com movimento da campanha (sem movimento nenhum, hoje). Nunca depois do fim.
 */
export function inicioDaSerie(p: { de: number | null; ate: number; primeiroDia: DiaIso | null }): DiaIso {
  const fim = diaSP(p.ate);
  const inicio = p.de != null ? diaSP(p.de) : (p.primeiroDia ?? fim);
  return inicio > fim ? fim : inicio;
}

// ─── Lista de campanhas ─────────────────────────────────────────────────────

export interface CampanhaResumo {
  origem: string;
  leituras: number;
  contas: number;
}

/**
 * As campanhas do seletor: as que têm movimento no banco + as conhecidas por nome, mesmo zeradas.
 * Ordem: mais movimento primeiro; empate pela origem, para a lista não pular entre cargas.
 */
export function campanhasParaListar(doBanco: readonly CampanhaResumo[]): CampanhaResumo[] {
  const porOrigem = new Map(doBanco.map((c) => [c.origem, c]));
  for (const origem of CAMPANHAS_CONHECIDAS) {
    if (!porOrigem.has(origem)) porOrigem.set(origem, { origem, leituras: 0, contas: 0 });
  }
  return Array.from(porOrigem.values()).sort(
    (a, b) => b.leituras + b.contas - (a.leituras + a.contas) || a.origem.localeCompare(b.origem),
  );
}
