/**
 * Regras puras dos painéis BOLETOS e NOTAS FISCAIS do Portal do Cliente (out/2026).
 *
 * Fontes (docs/portal-externo.md, seção 9b): `portal_cliente_titulos`/1053 (tabela de títulos a receber),
 * `portal_cliente_notas`/1054 (notas de saída + XML autorizado) e `portal_cliente_xml`/1055.
 *
 * O ERP NÃO guarda a linha digitável nem o PDF do boleto — guarda o código de barras, e a linha sai
 * dele pela conta da Febraban (`linhaDigitavel`). Também não guarda a DANFE; o XML autorizado, sim.
 */

import { diaSP, fimDoDia, inicioDoDia, paraDiaIso, somarDias, type DiaIso } from "./datas";
import { lerXml, no, texto as textoXml, type NoXml } from "./xmlLeve";

// ─── Títulos (boletos) ───────────────────────────────────────────────────────

export type Titulo = {
  codDocumento: number;
  codEstabe: number | null;
  numDocumento: string;
  parcela: string;
  status: string;
  emissao: DiaIso | null;
  vencimento: DiaIso | null;
  valor: number;
  saldo: number;
  /** 44 dígitos, ou `null` quando o título ainda não virou boleto no banco. */
  codBarra: string | null;
  serieNota: string | null;
  numeroNota: number | null;
};

function texto(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  return s.toUpperCase() === "NULL" ? "" : s;
}

function numero(v: unknown): number | null {
  const s = texto(v);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function lerTitulo(l: Record<string, unknown>): Titulo | null {
  const codDocumento = numero(l.Cod_Documento);
  if (codDocumento === null) return null;
  const codBarra = texto(l.Cod_Barra).replace(/\D/g, "");
  const numNota = numero(l.Num_NfOrigem);
  return {
    codDocumento,
    codEstabe: numero(l.Cod_Estabe),
    numDocumento: texto(l.Num_Documento),
    parcela: texto(l.Par_Documento),
    status: texto(l.Status).toUpperCase(),
    emissao: paraDiaIso(l.Dat_Emissao),
    vencimento: paraDiaIso(l.Dat_Vencimento),
    valor: numero(l.Vlr_Documento) ?? 0,
    saldo: numero(l.Vlr_Saldo) ?? 0,
    codBarra: codBarra.length === 44 ? codBarra : null,
    serieNota: texto(l.Ser_NfOrigem) || null,
    numeroNota: numNota && numNota > 0 ? numNota : null,
  };
}

/**
 * Situação do título como o CLIENTE a vê.
 *
 * ⏳ Só `A` e `Q` têm significado confirmado (mais de 98% dos títulos). Os demais códigos do ERP
 * (`D`, `B`, `C` — e qualquer outro que aparecer) ficam como "em análise" até o financeiro
 * confirmar o que são (pergunta registrada em docs/portal-externo.md, seção 9b). Mudar o rótulo de
 * um código = mudar uma linha em `SITUACAO_POR_CODIGO`.
 */
export type SituacaoTitulo = "aberto" | "vencido" | "pago" | "em-analise";

const SITUACAO_POR_CODIGO: Record<string, Exclude<SituacaoTitulo, "vencido">> = {
  A: "aberto",
  Q: "pago",
};

export function situacaoDoTitulo(titulo: Pick<Titulo, "status" | "vencimento">, hoje: DiaIso): SituacaoTitulo {
  const base = SITUACAO_POR_CODIGO[titulo.status] ?? "em-analise";
  if (base === "aberto" && titulo.vencimento && titulo.vencimento < hoje) return "vencido";
  return base;
}

/**
 * O portal mostra SÓ os títulos a pagar (decisão de nov/2026): pagos e em situação não confirmada
 * saíram da tela. A consulta 1053 já traz só `Status = 'A'`; o filtro daqui é a segunda camada,
 * para um título que não seja "a pagar" nunca chegar ao cliente mesmo com a consulta antiga.
 */
export type SituacaoAPagar = Extract<SituacaoTitulo, "aberto" | "vencido">;

export function ehAPagar(situacao: SituacaoTitulo): situacao is SituacaoAPagar {
  return situacao === "aberto" || situacao === "vencido";
}

/**
 * O portal oferece a linha digitável deste título?
 *
 * Só para título EM ABERTO (vencido incluso) e com código de barras válido. Título em situação não
 * confirmada não ganha linha: um título em cartório, devolvido ou baixado induziria a pessoa a pagar
 * o que não deve ser pago pelo boleto original.
 */
export function podePagarPeloBoleto(titulo: Titulo, hoje: DiaIso): boolean {
  const s = situacaoDoTitulo(titulo, hoje);
  return (s === "aberto" || s === "vencido") && linhaDigitavel(titulo.codBarra) !== null;
}

// ─── Código de barras → linha digitável (padrão Febraban) ───────────────────

function modulo10(campo: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = campo.length - 1; i >= 0; i--) {
    const v = Number(campo[i]) * peso;
    soma += v > 9 ? v - 9 : v;
    peso = peso === 2 ? 1 : 2;
  }
  return (10 - (soma % 10)) % 10;
}

function modulo11(campo: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = campo.length - 1; i >= 0; i--) {
    soma += Number(campo[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const r = 11 - (soma % 11);
  return r === 0 || r === 10 || r === 11 ? 1 : r;
}

/**
 * O código de barras é de boleto bancário e o dígito verificador geral (5ª posição) confere?
 * Código que não passa aqui NÃO vira linha digitável: linha errada é pior que linha nenhuma — o
 * banco recusa, ou pior, o cliente digita e paga outra coisa.
 */
export function codigoDeBarrasValido(codBarra: string | null | undefined): codBarra is string {
  if (!codBarra || !/^\d{44}$/.test(codBarra)) return false;
  /* Começa com 8 = arrecadação (conta de consumo/tributo), outra regra — não é boleto. */
  if (codBarra[0] === "8") return false;
  return Number(codBarra[4]) === modulo11(codBarra.slice(0, 4) + codBarra.slice(5));
}

/**
 * Linha digitável (47 dígitos, formatada) a partir do código de barras (44).
 *
 * Campos: 1) banco + moeda + 5 primeiros do campo livre + DV; 2) campo livre 6–15 + DV;
 * 3) campo livre 16–25 + DV; 4) DV geral; 5) fator de vencimento + valor. DVs dos três primeiros
 * campos pelo módulo 10.
 */
export function linhaDigitavel(codBarra: string | null | undefined): string | null {
  if (!codigoDeBarrasValido(codBarra)) return null;
  const livre = codBarra.slice(19);
  const c1 = codBarra.slice(0, 4) + livre.slice(0, 5);
  const c2 = livre.slice(5, 15);
  const c3 = livre.slice(15, 25);
  const comDv = (c: string) => c + modulo10(c);
  const [d1, d2, d3] = [comDv(c1), comDv(c2), comDv(c3)];
  return `${d1.slice(0, 5)}.${d1.slice(5)} ${d2.slice(0, 5)}.${d2.slice(5)} ${d3.slice(0, 5)}.${d3.slice(5)} ${codBarra[4]} ${codBarra.slice(5, 19)}`;
}

/** Banco do boleto pelos 3 primeiros dígitos do código de barras. */
export function bancoDoBoleto(codBarra: string | null): string | null {
  if (!codBarra) return null;
  const NOMES: Record<string, string> = { "001": "Banco do Brasil", "341": "Itaú", "748": "Sicredi" };
  return NOMES[codBarra.slice(0, 3)] ?? `Banco ${codBarra.slice(0, 3)}`;
}

// ─── Notas fiscais ───────────────────────────────────────────────────────────

export type Nota = {
  codEstabe: number | null;
  serie: string;
  numero: number;
  emissao: DiaIso | null;
  valor: number;
  status: string;
  /** Chave de acesso de 44 dígitos — é por ela que o XML é pedido. */
  chave: string | null;
  temXml: boolean;
};

export function lerNota(l: Record<string, unknown>): Nota | null {
  const numeroNota = numero(l.Num_Nota);
  if (numeroNota === null) return null;
  const chave = texto(l.Chv_Acesso).replace(/\D/g, "");
  return {
    codEstabe: numero(l.Cod_Estabe),
    serie: texto(l.Ser_Nota),
    numero: numeroNota,
    emissao: paraDiaIso(l.Dat_Emissao),
    valor: numero(l.Vlr_TotalNota) ?? 0,
    status: texto(l.Status).toUpperCase(),
    chave: chave.length === 44 ? chave : null,
    temXml: numero(l.Tem_Xml) === 1,
  };
}

/**
 * Situação da nota no ERP (campo `Status` da nota), conferida no banco e nas telas do ERP (nov/2026):
 * - `F` fechada — nota emitida e autorizada;
 * - `C` cancelada — DOIS casos que o status não separa: autorizada e depois cancelada na Sefaz
 *   (série normal, retorno 101/135, COM XML) e nunca autorizada (série "ORC", rejeição, SEM XML);
 * - `A` em aberto — documento ainda não emitido (série "XXX", sem chave): baixa de estoque, saída
 *   interna; nenhum destinado a cliente.
 *
 * O cliente vê a fechada e a cancelada que EXISTIU (ele pode ter recebido a DANFE antes do
 * cancelamento e precisa saber que ela não vale). A nunca autorizada e a em aberto ficam de fora —
 * "Cancelada" para uma nota que ele nunca recebeu só confunde. O XML separa os dois casos de `C` sem
 * exceção (13/13 e 15/15 medidos).
 */
export type SituacaoNota = "emitida" | "cancelada";

export const ROTULO_SITUACAO_NOTA: Record<SituacaoNota, string> = {
  emitida: "Emitida",
  cancelada: "Cancelada",
};

/**
 * Situação para a tela, ou `null` quando a nota NÃO deve aparecer ao cliente. A consulta 1054 já filtra
 * assim; esta é a segunda camada, para valer mesmo com uma versão antiga da consulta.
 */
export function situacaoDaNota(nota: Pick<Nota, "status" | "temXml">): SituacaoNota | null {
  if (nota.status === "F") return "emitida";
  if (nota.status === "C" && nota.temXml) return "cancelada";
  return null;
}

/**
 * XML e DANFE desta nota podem ser baixados? Só nota emitida, com chave e com XML guardado no ERP — a
 * cancelada fica sem os dois, porque um documento cancelado com cara de válido é pior que nenhum.
 */
export function podeBaixarDocumentos(nota: Nota): boolean {
  return situacaoDaNota(nota) === "emitida" && nota.temXml && nota.chave !== null;
}

/** A nota pedida pela chave (1055) pode sair em XML/DANFE? A mesma régua, lida do status que a consulta devolve. */
export function statusPermiteDocumentos(status: string | null): boolean {
  return status === "F";
}

/**
 * Quanto para trás o portal mostra notas e oferece o XML: **60 dias** (decisão do negócio, nov/2026).
 * O ERP guarda o XML por 365, então o limite é do portal, não do arquivo —
 * nota mais antiga se pede ao financeiro.
 */
export const JANELA_NOTAS_DIAS = 60;

/**
 * Atalhos do filtro de período das notas (`IntervaloDataFilter`). Todos dentro da janela: oferecer
 * um atalho que o servidor recusa em seguida é pior que não oferecer.
 */
export const PRESETS_PERIODO_NOTAS: readonly {
  rotulo: string;
  intervalo: (agora: number) => { de: number; ate: number };
}[] = [7, 30, JANELA_NOTAS_DIAS].map((dias) => ({
  rotulo: `Últimos ${dias} dias`,
  intervalo: (agora: number) => {
    const hoje = diaSP(agora);
    return { de: inicioDoDia(somarDias(hoje, -dias)), ate: fimDoDia(hoje) };
  },
}));

/**
 * O período a pedir ao servidor a partir do que está no filtro de datas. Ponta vazia vira a ponta da
 * janela (filtro limpo = a janela inteira), e nada sai da janela — o calendário já trava, mas um
 * período escolhido ontem, com a tela aberta na virada do dia, começaria um dia antes do permitido e
 * o servidor recusaria.
 *
 * Com o filtro vazio dá EXATAMENTE o período do KPI da página — mesma chave de consulta, uma busca só.
 */
export function periodoDasNotas(
  intervalo: { de: number | null; ate: number | null },
  hoje: DiaIso,
): { de: DiaIso; ate: DiaIso } {
  const limite = somarDias(hoje, -JANELA_NOTAS_DIAS);
  const de = intervalo.de != null ? diaSP(intervalo.de) : limite;
  const ate = intervalo.ate != null ? diaSP(intervalo.ate) : hoje;
  return { de: de < limite ? limite : de, ate: ate > hoje ? hoje : ate };
}

// ─── Conferência do XML antes de entregar ────────────────────────────────────

/**
 * Teto do XML entregue, em caracteres. Medido em 16/11/2026 pela 1055 (76 XMLs reais, SC e RS, as
 * notas de maior valor de cada cliente da amostra): de 8,5 mil a 52 mil caracteres, mediana 17 mil.
 * O teto fica em 1 milhão: folga de quase 20 vezes sobre o maior medido e o dobro do limite de
 * mensagem da Sefaz para a NF-e (500 KB, rejeição 214) — uma nota autorizada não chega a ele, e o que
 * passa disso não é NF-e, é outra coisa gravada na coluna.
 */
export const TETO_XML_NOTA = 1_000_000;

/** Por que um XML foi recusado — vai só para o log; o cliente recebe sempre a mesma mensagem. */
export type MotivoRecusaXml =
  | "tamanho"
  | "dtd"
  | "malformado"
  | "raiz"
  | "sem-protocolo"
  | "chave-infNFe"
  | "chave-protocolo";

/**
 * O XML que a 1055 devolveu pode sair para o cliente? Até nov/2026 ele saía exatamente como estava no
 * ERP, sem conferência. Agora tem de ser uma NF-e autorizada (`nfeProc` com `protNFe`) DA chave
 * pedida — no `Id` do `infNFe` e no `chNFe` do protocolo —, sem DTD e dentro do teto.
 *
 * A ordem importa: o tamanho e o DTD são conferidos no TEXTO, antes de ler — é o que protege o leitor
 * de um documento enorme ou montado para expandir entidades. O `xmlLeve` já pula o `<!DOCTYPE` e só
 * resolve as 5 entidades padrão, mas um XML com DTD não é NF-e de verdade (o schema da Sefaz não tem
 * DTD), e pular calado entregaria ao cliente um arquivo que outro leitor expandiria.
 */
export function conferirXmlDaNota(
  xml: string,
  chave: string,
): { ok: true } | { ok: false; motivo: MotivoRecusaXml } {
  if (xml.length > TETO_XML_NOTA) return { ok: false, motivo: "tamanho" };
  if (/<!(DOCTYPE|ENTITY)/i.test(xml)) return { ok: false, motivo: "dtd" };
  let raiz: NoXml;
  try {
    raiz = lerXml(xml);
  } catch {
    return { ok: false, motivo: "malformado" };
  }
  if (raiz.nome !== "nfeProc") return { ok: false, motivo: "raiz" };
  const protocolo = no(raiz, "protNFe");
  if (!protocolo) return { ok: false, motivo: "sem-protocolo" };
  if (no(raiz, "NFe", "infNFe")?.atributos.Id !== `NFe${chave}`) return { ok: false, motivo: "chave-infNFe" };
  if (textoXml(protocolo, "infProt", "chNFe") !== chave) return { ok: false, motivo: "chave-protocolo" };
  return { ok: true };
}

/**
 * Consulta pública da NF-e no Portal Nacional (conferida em 16/11/2026: "Consultar NF-e", pede a chave
 * de 44 dígitos e um captcha). A página NÃO aceita a chave pela URL — por isso a tela oferece a chave
 * para copiar ao lado do link.
 */
export const URL_CONSULTA_NFE =
  "https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g=";

/** A chave em blocos de 4, como a DANFE imprime — legível para conferir de olho. */
export function chaveEmBlocos(chave: string): string {
  return chave.replace(/(\d{4})(?=\d)/g, "$1 ");
}

/** Nome do arquivo baixado: o padrão da Sefaz (chave + `-procNFe.xml`). */
export function nomeArquivoXml(chave: string): string {
  return `${chave}-procNFe.xml`;
}
