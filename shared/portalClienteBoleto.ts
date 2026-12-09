/**
 * BOLETO EM PDF do Portal do Cliente — regras puras (nov/2026).
 *
 * O ERP não guarda o PDF do boleto (`CTREC.Des_PdfInfBolet` vazio em 100%), mas guarda tudo o que
 * ele imprime, e a consulta `portal_cliente_boleto` traz numa linha só:
 *
 * | Campo do boleto | Origem no ERP |
 * |---|---|
 * | código de barras, nosso número, valor, datas, NF, pedido, vendedor | `CTREC` (o título) |
 * | juros por dia e multa | `CTREC.Per_Juros` / `Per_MulAtrPag` × valor do documento |
 * | beneficiário, agência/conta, carteira, aceite, local de pagamento, instruções fixas | `AGCOB` (agente de cobrança, por `CTREC.Cod_Agente`) |
 * | sacador/avalista | `ESTAB` do título — só quando o agente cobra em nome de OUTRO (`Flg_Cedente`, ex.: o FIDC) |
 * | pagador e endereço | `V_CLIEN` |
 *
 * Conferido campo a campo contra dois boletos que o próprio ERP gerou: título 5277648 (pedido
 * 8919555, FIDC Mercantil, Banco do Brasil) e título 5208856 (pedido 8825270, Sicredi, sem cessão).
 *
 * ⚠️ **Só os bancos de `BANCOS_COM_PDF`**: o código de barras e a linha digitável são Febraban para
 * todo banco, mas o formato do nosso número, do código do beneficiário e do código de baixa muda de
 * banco para banco. A vencer só há BB (~95%) e Sicredi — medido em nov/2026; os outros bancos só
 * aparecem em títulos antigos. Banco novo = 1 entrada no registro, DEPOIS de conferir contra um
 * boleto dele gerado pelo ERP.
 */

import { formatarCnpj, soDigitos } from "./cnpj";
import { formatarDataBr, paraDiaIso, type DiaIso } from "./datas";
import { codigoDeBarrasValido, linhaDigitavel, situacaoDoTitulo } from "./portalClienteFinanceiro";

// ─── Bancos com layout conferido ─────────────────────────────────────────────

export type LayoutBanco = {
  /** Nome no cabeçalho do boleto. */
  nome: string;
  /** Código do banco com o dígito, como sai no cabeçalho (`001-9`). */
  codigoComDv: string;
  /** "Agência / Código do Beneficiário". */
  agenciaCodigo: (dados: DadosBoleto, campoLivre: string) => string;
  nossoNumero: (dados: DadosBoleto, campoLivre: string) => string;
  /** Carteira impressa (o layout do Sicredi não tem o campo). */
  carteira: (dados: DadosBoleto) => string;
  codigoBaixa: (dados: DadosBoleto) => string;
  /** Imprime o endereço do beneficiário sob o nome? (Sicredi sim; o BB não.) */
  enderecoDoBeneficiario: boolean;
};

const numeroDoDocumento = (d: DadosBoleto) => `${d.numDocumento}${d.parcela}`;

/**
 * Bancos cujo boleto foi conferido contra um boleto real do ERP. Chave = 3 primeiros dígitos do
 * código de barras. O campo livre são as posições 20 a 44 do código — o que de fato paga.
 */
export const BANCOS_COM_PDF: Record<string, LayoutBanco> = {
  "001": {
    nome: "Banco do Brasil SA",
    codigoComDv: "001-9",
    agenciaCodigo: (d) => agenciaECodigo(d.agente.agencia, d.agente.conta),
    nossoNumero: (d) => (d.dvNossoNumero ? `${d.nossoNumero}-${d.dvNossoNumero}` : d.nossoNumero),
    carteira: (d) => d.agente.carteira,
    codigoBaixa: numeroDoDocumento,
    enderecoDoBeneficiario: false,
  },
  /*
    Sicredi: o campo livre traz tipo (1) · carteira (1) · nosso número (9) · cooperativa (4) · posto
    (2) · código do beneficiário (5) · 3 de controle. Agência/código e nosso número saem DELE, não do
    agente: assim o impresso nunca discorda do código que paga. Medido: no título 5208856 bate com
    `Num_Bloqueto` (262081787) e com o agente (022638 / 30272-9).
  */
  "748": {
    nome: "SICREDI",
    codigoComDv: "748-X",
    agenciaCodigo: (_d, cl) => `${cl.slice(11, 15)}.${cl.slice(15, 17)}.${cl.slice(17, 22)}`,
    nossoNumero: (_d, cl) => `${cl.slice(2, 4)}/${cl.slice(4, 10)}-${cl.slice(10, 11)}`,
    carteira: () => "",
    codigoBaixa: (d) => String(d.codDocumento),
    enderecoDoBeneficiario: true,
  },
};

/** O banco do código de barras tem boleto em PDF? Usado na LISTA (que não traz o agente). */
export function bancoTemPdf(codBarra: string | null | undefined): boolean {
  return !!codBarra && codBarra.slice(0, 3) in BANCOS_COM_PDF;
}

// ─── Leitura da consulta `portal_cliente_boleto` ────────────────────────────

export type DadosBoleto = {
  codDocumento: number;
  tipoDocumento: string;
  numDocumento: string;
  parcela: string;
  status: string;
  emissao: DiaIso | null;
  vencimento: DiaIso | null;
  valor: number;
  /** Percentual AO DIA. */
  percJuros: number;
  percMulta: number;
  codBarra: string | null;
  nossoNumero: string;
  dvNossoNumero: string;
  serieNota: string;
  numeroNota: number | null;
  pedido: number | null;
  vendedor: number | null;
  agente: {
    banco: number | null;
    agencia: string;
    conta: string;
    carteira: string;
    aceite: string;
    /** Cobra em nome de outro (cessão a um FIDC, por exemplo)? */
    cedente: boolean;
    nomeCedente: string;
    cnpjCedente: string;
    localPagamento: string;
    observacoes: string[];
  };
  estabelecimento: {
    razao: string;
    cnpj: string;
    endereco: string;
    numero: string;
    bairro: string;
    cidade: string;
    uf: string;
    cep: string;
  };
  pagador: {
    codCliente: number | null;
    razao: string;
    cnpj: string;
    endereco: string;
    bairro: string;
    cidade: string;
    uf: string;
    cep: string;
  };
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

function verdadeiro(v: unknown): boolean {
  const s = texto(v).toLowerCase();
  return s === "1" || s === "true" || s === "s";
}

/** Acha a coluna sem depender de caixa (a API pode devolver os nomes como vieram do SELECT). */
function coluna(l: Record<string, unknown>, nome: string): unknown {
  if (nome in l) return l[nome];
  const achada = Object.keys(l).find((k) => k.toLowerCase() === nome.toLowerCase());
  return achada ? l[achada] : null;
}

export function lerDadosBoleto(linha: Record<string, unknown>): DadosBoleto | null {
  const c = (nome: string) => coluna(linha, nome);
  const codDocumento = numero(c("Cod_Documento"));
  if (codDocumento === null) return null;
  const codBarra = texto(c("Cod_Barra")).replace(/\D/g, "");
  const nota = numero(c("Num_NfOrigem"));
  return {
    codDocumento,
    tipoDocumento: texto(c("Tip_Documento")).toUpperCase(),
    numDocumento: texto(c("Num_Documento")),
    parcela: texto(c("Par_Documento")),
    status: texto(c("Status")).toUpperCase(),
    emissao: paraDiaIso(c("Dat_Emissao")),
    vencimento: paraDiaIso(c("Dat_Vencimento")),
    valor: numero(c("Vlr_Documento")) ?? 0,
    percJuros: numero(c("Per_Juros")) ?? 0,
    percMulta: numero(c("Per_MulAtrPag")) ?? 0,
    codBarra: codBarra.length === 44 ? codBarra : null,
    nossoNumero: texto(c("Num_Bloqueto")),
    dvNossoNumero: texto(c("Dgv_Bloqueto")),
    serieNota: texto(c("Ser_NfOrigem")),
    numeroNota: nota && nota > 0 ? nota : null,
    pedido: numero(c("Cod_Pedido")),
    vendedor: numero(c("Cod_Vendedor")),
    agente: {
      banco: numero(c("Cod_Banco")),
      agencia: texto(c("Cod_Agencia")),
      conta: texto(c("Num_Conta")),
      carteira: texto(c("Cod_Carteira")),
      aceite: texto(c("Cod_Aceite")) || "N",
      cedente: verdadeiro(c("Flg_Cedente")),
      nomeCedente: texto(c("Des_Cedente")),
      cnpjCedente: soDigitos(texto(c("Cgc_Cpf_Cedente"))),
      localPagamento: texto(c("Blq_Msg1")),
      observacoes: ["Blq_Obs1", "Blq_Obs2", "Blq_Obs3", "Blq_Obs4", "Blq_Obs5"]
        .map((n) => texto(c(n)))
        .filter(Boolean),
    },
    estabelecimento: {
      razao: texto(c("Estab_Razao")),
      cnpj: soDigitos(texto(c("Estab_Cnpj"))),
      endereco: texto(c("Estab_Endereco")),
      numero: texto(c("Estab_Numero")),
      bairro: texto(c("Estab_Bairro")),
      cidade: texto(c("Estab_Cidade")),
      uf: texto(c("Estab_Uf")),
      cep: soDigitos(texto(c("Estab_Cep"))),
    },
    pagador: {
      codCliente: numero(c("Cod_Cliente")),
      razao: texto(c("Razao_Social")),
      cnpj: soDigitos(texto(c("CPF/CNPJ"))),
      endereco: texto(c("Endereco")),
      bairro: texto(c("Des_Bairro")),
      cidade: texto(c("Des_Cidade")),
      uf: texto(c("Cod_Estado")),
      cep: soDigitos(texto(c("Cep"))),
    },
  };
}

// ─── Quem pode virar PDF ─────────────────────────────────────────────────────

/**
 * O boleto deste título pode sair em PDF?
 *
 * - título em aberto (vencido incluso) com código de barras válido — a mesma régua da linha
 *   digitável (`podePagarPeloBoleto`);
 * - banco com layout conferido (`BANCOS_COM_PDF`);
 * - o banco do AGENTE é o mesmo do código de barras. Há títulos (medido: 5 do agente BB com código
 *   do Itaú) em que os dois divergem, e um PDF com a agência de um banco e o código de outro é um
 *   documento falso, ainda que o código pague.
 */
export function podeGerarBoletoPdf(dados: DadosBoleto, hoje: DiaIso): boolean {
  const situacao = situacaoDoTitulo(dados, hoje);
  if (situacao !== "aberto" && situacao !== "vencido") return false;
  if (!codigoDeBarrasValido(dados.codBarra) || !bancoTemPdf(dados.codBarra)) return false;
  return dados.agente.banco === Number(dados.codBarra.slice(0, 3));
}

// ─── Textos do boleto ────────────────────────────────────────────────────────

const VALOR = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `185,59` — o boleto imprime o valor sem "R$" nos campos de valor. */
export function valorBoleto(valor: number): string {
  return VALOR.format(valor);
}

/**
 * Percentual sobre o valor, em reais e arredondado ao centavo pela regra comum (meio para cima),
 * como o ERP: R$ 185,59 × 0,4% = 0,742 → **0,74**; × 2% = 3,7118 → **3,71**.
 */
export function percentualEmReais(valor: number, percentual: number): number {
  return Math.round(valor * percentual) / 100;
}

/** Espécie do documento como sai no boleto. `DP` (duplicata) sai `DM` — duplicata mercantil. */
const ESPECIE_POR_TIPO: Record<string, string> = { DP: "DM" };

/** Agência / código do beneficiário: `3226-3/090000-1` — a conta vai com 6 dígitos antes do DV. */
export function agenciaECodigo(agencia: string, conta: string): string {
  const [numeroConta, dv] = conta.split("-");
  const contaFormatada = dv !== undefined ? `${numeroConta.padStart(6, "0")}-${dv}` : conta;
  return `${agencia}/${contaFormatada}`;
}

/**
 * Instruções, na ordem do ERP: juros por dia, multa, e as observações fixas do agente. Juros e multa
 * só saem quando o título tem percentual.
 */
export function instrucoesDoBoleto(dados: DadosBoleto): string[] {
  const linhas: string[] = [];
  if (dados.percJuros > 0) {
    linhas.push(
      `APÓS O VENCIMENTO COBRAR R$ ${valorBoleto(percentualEmReais(dados.valor, dados.percJuros))} POR DIA DE ATRASO`,
    );
  }
  if (dados.percMulta > 0 && dados.vencimento) {
    linhas.push(
      `APÓS ${formatarDataBr(dados.vencimento)} COBRAR MULTA DE R$ ${valorBoleto(percentualEmReais(dados.valor, dados.percMulta))}`,
    );
  }
  return [...linhas, ...dados.agente.observacoes];
}

function cep(digitos: string): string {
  return digitos.length === 8 ? `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}-${digitos.slice(5)}` : digitos;
}

/**
 * Endereço do beneficiário como o ERP imprime no Sicredi: `RUA DAS INDUSTRIAS, 100, SAO LUIZ, CANOAS -
 * RS, Cep: 90000-000` (sem o complemento, e o CEP sem o ponto — diferente do CEP do pagador).
 */
function enderecoDoEstabelecimento(e: DadosBoleto["estabelecimento"]): string | null {
  if (!e.endereco) return null;
  const cidade = [e.cidade, e.uf].filter(Boolean).join(" - ");
  const cepTexto = e.cep.length === 8 ? `Cep: ${e.cep.slice(0, 5)}-${e.cep.slice(5)}` : "";
  return [e.endereco, e.numero, e.bairro, cidade, cepTexto].filter(Boolean).join(", ");
}

/** Tudo o que o boleto imprime, já em texto. O desenho do PDF só posiciona. */
export type BoletoPronto = {
  banco: LayoutBanco;
  linhaDigitavel: string;
  codBarra: string;
  localPagamento: string;
  beneficiario: string;
  /** Linha sob o nome do beneficiário, nos bancos que a imprimem. */
  enderecoBeneficiario: string | null;
  agenciaCodigo: string;
  dataDocumento: string;
  numeroDocumento: string;
  especieDoc: string;
  aceite: string;
  dataProcessamento: string;
  nossoNumero: string;
  carteira: string;
  especie: string;
  vencimento: string;
  valorDocumento: string;
  instrucoes: string[];
  pagador: string[];
  pagadorCnpj: string;
  referencias: string;
  sacador: string | null;
  codigoBaixa: string;
};

/**
 * Monta os textos do boleto. Chame só depois de `podeGerarBoletoPdf`.
 *
 * "Data do processamento" = o dia em que o boleto é GERADO (`hoje`). Medido nos dois boletos do ERP:
 * no do BB ela coincidia com a remessa e com o dia da geração; no do Sicredi, com o vencimento e com
 * o dia da geração (remessa em 08/09, impresso em 03/11). O único que explica os dois é a geração.
 */
export function montarBoleto(dados: DadosBoleto, hoje: DiaIso): BoletoPronto {
  const codBarra = dados.codBarra!;
  const banco = BANCOS_COM_PDF[codBarra.slice(0, 3)];
  const campoLivre = codBarra.slice(19);
  const numeroDocumento = numeroDoDocumento(dados);
  const estab = dados.estabelecimento;
  /* Sem cessão, quem recebe é o próprio estabelecimento, e não há sacador. */
  const beneficiario = dados.agente.cedente
    ? `${dados.agente.nomeCedente} - ${formatarCnpj(dados.agente.cnpjCedente)}`
    : `${estab.razao} - ${formatarCnpj(estab.cnpj)}`;
  const p = dados.pagador;
  const referencias = [
    dados.numeroNota ? `N.F.: ${dados.serieNota ? `${dados.serieNota}/` : ""}${dados.numeroNota}` : null,
    dados.pedido ? `PED.: ${dados.pedido}` : null,
    dados.vendedor ? `VEND: ${String(dados.vendedor).padStart(5, "0")}` : null,
  ]
    .filter(Boolean)
    .join("  ");

  return {
    banco,
    linhaDigitavel: linhaDigitavel(codBarra)!,
    codBarra,
    localPagamento: dados.agente.localPagamento || "PAGÁVEL EM QUALQUER BANCO",
    beneficiario,
    /* O endereço é do estabelecimento: com cessão não temos o do fundo, então não sai. */
    enderecoBeneficiario:
      banco.enderecoDoBeneficiario && !dados.agente.cedente ? enderecoDoEstabelecimento(estab) : null,
    agenciaCodigo: banco.agenciaCodigo(dados, campoLivre),
    dataDocumento: formatarDataBr(dados.emissao),
    numeroDocumento,
    especieDoc: ESPECIE_POR_TIPO[dados.tipoDocumento] ?? dados.tipoDocumento,
    aceite: dados.agente.aceite,
    dataProcessamento: formatarDataBr(hoje),
    nossoNumero: banco.nossoNumero(dados, campoLivre),
    carteira: banco.carteira(dados),
    especie: "R$",
    vencimento: formatarDataBr(dados.vencimento),
    valorDocumento: valorBoleto(dados.valor),
    instrucoes: instrucoesDoBoleto(dados),
    pagador: [
      [p.codCliente, p.razao].filter(Boolean).join(" "),
      p.endereco,
      [p.bairro, p.cidade, p.uf].filter(Boolean).join(" - ") + (p.cep ? `   CEP: ${cep(p.cep)}` : ""),
    ].filter(Boolean),
    pagadorCnpj: p.cnpj ? `C.N.P.J.: ${formatarCnpj(p.cnpj)}` : "",
    referencias,
    sacador: dados.agente.cedente && estab.razao ? `${estab.razao} - ${formatarCnpj(estab.cnpj)}` : null,
    codigoBaixa: banco.codigoBaixa(dados),
  };
}

// ─── Código de barras ITF (intercalado 2 de 5) ───────────────────────────────

/** Padrão de cada dígito no ITF: `n` = estreito, `w` = largo (5 elementos). */
const PADRAO_ITF = ["nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw", "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn"];

/**
 * Sequência de elementos do código de barras do boleto (ITF, 44 dígitos): cada item diz se é BARRA
 * (preta) ou espaço e se é LARGO. Começa e termina com barra. Pura e testada: o desenho só
 * multiplica pela largura do módulo.
 *
 * Início `nnnn` (barra-espaço-barra-espaço estreitos), pares de dígitos intercalados (o 1º do par
 * nas barras, o 2º nos espaços), fim `wnn` (barra larga, espaço e barra estreitos).
 */
export function elementosItf(codigo: string): { barra: boolean; largo: boolean }[] {
  if (!/^\d+$/.test(codigo) || codigo.length % 2 !== 0) {
    throw new Error("O código ITF precisa de uma quantidade par de dígitos.");
  }
  const saida: { barra: boolean; largo: boolean }[] = [];
  const empurrar = (padrao: string, primeiroEhBarra = true) => {
    for (let i = 0; i < padrao.length; i++) {
      saida.push({ barra: (i % 2 === 0) === primeiroEhBarra, largo: padrao[i] === "w" });
    }
  };
  empurrar("nnnn");
  for (let i = 0; i < codigo.length; i += 2) {
    const barras = PADRAO_ITF[Number(codigo[i])];
    const espacos = PADRAO_ITF[Number(codigo[i + 1])];
    for (let k = 0; k < 5; k++) {
      saida.push({ barra: true, largo: barras[k] === "w" });
      saida.push({ barra: false, largo: espacos[k] === "w" });
    }
  }
  empurrar("wnn");
  return saida;
}
