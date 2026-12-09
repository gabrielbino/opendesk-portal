/**
 * DANFE do Portal do Cliente — a LEITURA do XML autorizado e a formatação de tudo que a DANFE
 * imprime. Regra pura; o desenho fica em `server/portalClienteDanfePdf.ts`.
 *
 * O ERP não guarda a DANFE: o ERP a monta na hora, a partir do mesmo XML que a consulta 1055
 * entrega (FortesReport, gravada só na pasta local de quem imprimiu). A DANFE é uma REPRESENTAÇÃO
 * do XML — todo valor aqui sai dele, nenhum é recalculado (base, imposto e total são os que a Sefaz
 * autorizou).
 *
 * Conferido campo a campo contra DANFEs impressas pelo ERP (nov/2026): venda com ST e 4
 * parcelas em duas folhas (nota 1.124.028, RS) e venda com diferimento parcial (nota 1.123.776, RS).
 * Os acréscimos que o ERP faz por conta própria e que o portal reproduz:
 * - nome do destinatário com o código do cliente e o alvará (`obsCont` COD_CLIENTE / NUM_ALVARA);
 * - descrição do item com lote, fabricação, validade, PMC, `infAdProd`, base/valor do ICMS-ST,
 *   CEST e EAN;
 * - informações complementares com o `infCpl` quebrado em linhas por `;`, o comercial com a rota e
 *   o pedido de venda (`obsCont` COMERCIAL / ROTA / PED.VENDA).
 *
 * ⚠️ O código de barras pequeno do canhoto do ERP NÃO entra: ele codifica o número da nota com um
 * dígito a mais cuja origem não foi possível confirmar (série ou tipo de emissão), e serve à baixa
 * de canhoto dentro do ERP — não ao cliente.
 */

import { formatarCnpj, soDigitos } from "./cnpj";
import { formatarDataHoraBr } from "./datas";
import { buscar, lerXml, no, nos, texto, type NoXml } from "./xmlLeve";

const DUAS_CASAS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QUATRO_CASAS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const QUANTIDADE = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 4 });
const PESO = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const num = (v: string): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const valorBr = (v: string | number): string => DUAS_CASAS.format(typeof v === "number" ? v : num(v));

/** `"2026-11-03T14:13:57-03:00"` ou `"2026-11-03"` → `"03/11/2026"` (lê o texto; o XML já vem no fuso da emissão). */
export function dataDoXml(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** Hora do texto do XML (`"…T14:13:57-03:00"` → `"14:13:57"`). */
export function horaDoXml(v: string): string {
  return /T(\d{2}:\d{2}:\d{2})/.exec(v)?.[1] ?? "";
}

export function formatarCpfCnpj(v: string): string {
  const d = soDigitos(v);
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return formatarCnpj(d);
}

export function formatarCep(v: string): string {
  const d = soDigitos(v);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : v;
}

/** Telefone como o ERP imprime: `(51)99999-0136`, `(55)3333-1691`. Formato desconhecido volta como veio. */
export function formatarFone(v: string): string {
  const d = soDigitos(v);
  if (d.length === 10) return `(${d.slice(0, 2)})${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `(${d.slice(0, 2)})${d.slice(2, 7)}-${d.slice(7)}`;
  return v;
}

/** Número da nota em 9 dígitos com pontos: `1123776` → `"001.123.776"`. */
export function numeroDaNota(nNF: string): string {
  const d = soDigitos(nNF).padStart(9, "0");
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
}

/** Chave em grupos de 4: `"4326 1104 …"`. */
export function chaveFormatada(chave: string): string {
  return chave.replace(/(\d{4})(?=\d)/g, "$1 ");
}

/** Modalidade do frete (`modFrete`), no rótulo curto que o ERP imprime. */
export const MODALIDADE_FRETE: Record<string, string> = {
  "0": "(0) Emitente",
  "1": "(1) Destinatário",
  "2": "(2) Terceiros",
  "3": "(3) Próprio Remetente",
  "4": "(4) Próprio Destinatário",
  "9": "(9) Sem Frete",
};

/**
 * `obsCont` que o ERP NÃO imprime nas informações complementares: os dois primeiros vão para o nome
 * do destinatário, os outros são de integração (VAN, e-mail da transportadora).
 */
const OBS_CONT_FORA = new Set(["COD_CLIENTE", "NUM_ALVARA", "xVAN", "EMAIL_TRANS"]);

export type ItemDanfe = {
  codigo: string;
  descricao: string;
  /** Lote, fabricação, validade, PMC, `infAdProd`, ST, CEST e EAN — a linha de baixo da descrição. */
  detalhe: string;
  ncm: string;
  oCst: string;
  cfop: string;
  unidade: string;
  quantidade: string;
  valorUnitario: string;
  desconto: string;
  valorTotal: string;
  baseIcms: string;
  valorIcms: string;
  aliquotaIcms: string;
  valorIpi: string;
  aliquotaIpi: string;
};

export type DanfePronta = {
  chave: string;
  chaveFormatada: string;
  numero: string;
  serie: string;
  /** `tpNF`: "0" entrada, "1" saída. */
  tipo: string;
  /** Homologação (tpAmb=2) leva a marca "SEM VALOR FISCAL". */
  homologacao: boolean;
  canhoto: { recebemos: string; destinatario: string; serieNumero: string; pedido: string | null; emissao: string };
  emitente: { nome: string; linhas: string[]; ie: string; ieSt: string; cnpj: string };
  naturezaOperacao: string;
  protocolo: string;
  destinatario: {
    nome: string;
    cnpj: string;
    emissao: string;
    endereco: string;
    bairro: string;
    cep: string;
    saida: string;
    municipio: string;
    uf: string;
    fone: string;
    ie: string;
    horaSaida: string;
  };
  faturas: { numero: string; vencimento: string; valor: string }[];
  impostos: {
    baseIcms: string;
    valorIcms: string;
    baseIcmsSt: string;
    valorIcmsSt: string;
    valorImportacao: string;
    valorPis: string;
    valorProdutos: string;
    frete: string;
    seguro: string;
    desconto: string;
    outrasDespesas: string;
    valorIpi: string;
    valorCofins: string;
    valorNota: string;
  };
  transporte: {
    nome: string;
    modalidade: string;
    antt: string;
    placa: string;
    ufVeiculo: string;
    cnpj: string;
    endereco: string;
    municipio: string;
    uf: string;
    ie: string;
    quantidade: string;
    especie: string;
    marca: string;
    numeracao: string;
    pesoBruto: string;
    pesoLiquido: string;
  };
  itens: ItemDanfe[];
  informacoesComplementares: string[];
  impressoEm: string;
};

function enderecoCom(...partes: string[]): string {
  return partes.filter(Boolean).join(", ");
}

/** Grupo do ICMS do item (`ICMS00`, `ICMS10`, `ICMSSN102`…) — o único filho de `<ICMS>`. */
function grupoIcms(imposto: NoXml | null): NoXml | null {
  return no(imposto, "ICMS")?.filhos[0] ?? null;
}

function lerItem(det: NoXml): ItemDanfe {
  const prod = no(det, "prod");
  const imposto = no(det, "imposto");
  const icms = grupoIcms(imposto);
  const ipi = no(imposto, "IPI", "IPITrib");

  const detalhe: string[] = [];
  for (const r of nos(prod, "rastro")) {
    detalhe.push(`Lote: ${texto(r, "nLote")} Fab: ${dataDoXml(texto(r, "dFab"))} Val: ${dataDoXml(texto(r, "dVal"))}`);
  }
  const pmc = texto(prod, "med", "vPMC");
  if (pmc) detalhe.push(`PMC: ${valorBr(pmc)}`);
  const adicional = texto(det, "infAdProd");
  if (adicional) detalhe.push(adicional);
  detalhe.push(`vBCST: ${valorBr(texto(icms, "vBCST"))} vICMSST: ${valorBr(texto(icms, "vICMSST"))}`);
  const cest = texto(prod, "CEST");
  if (cest) detalhe.push(`CEST: ${cest}`);
  const ean = texto(prod, "cEAN");
  if (ean && /^\d+$/.test(ean)) detalhe.push(`cEAN: ${ean}`);

  const vProd = num(texto(prod, "vProd"));
  const vDesc = num(texto(prod, "vDesc"));
  return {
    codigo: texto(prod, "cProd"),
    descricao: texto(prod, "xProd"),
    detalhe: detalhe.join(" "),
    ncm: texto(prod, "NCM"),
    oCst: `${texto(icms, "orig")}${texto(icms, "CST") || texto(icms, "CSOSN")}`,
    cfop: texto(prod, "CFOP"),
    unidade: texto(prod, "uCom"),
    quantidade: QUANTIDADE.format(num(texto(prod, "qCom"))),
    valorUnitario: QUATRO_CASAS.format(num(texto(prod, "vUnCom"))),
    desconto: `${valorBr(vProd > 0 ? (vDesc / vProd) * 100 : 0)}%`,
    valorTotal: valorBr(vProd),
    baseIcms: valorBr(texto(icms, "vBC")),
    valorIcms: valorBr(texto(icms, "vICMS")),
    aliquotaIcms: valorBr(texto(icms, "pICMS")),
    valorIpi: valorBr(texto(ipi, "vIPI")),
    aliquotaIpi: valorBr(texto(ipi, "pIPI")),
  };
}

/** `obsCont` por `xCampo`. */
function observacoes(infAdic: NoXml | null): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const o of nos(infAdic, "obsCont")) mapa.set(o.atributos.xCampo ?? "", texto(o, "xTexto"));
  return mapa;
}

/** As linhas do quadro "Informações complementares", na ordem em que o ERP imprime. */
export function informacoesComplementares(infAdic: NoXml | null): string[] {
  const linhas: string[] = [];
  const fisco = texto(infAdic, "infAdFisco");
  if (fisco) linhas.push(`Inf. Fisco: ${fisco}`);
  const partes = texto(infAdic, "infCpl")
    .split(";")
    .map((p) => p.trimEnd())
    .filter((p) => p.trim());
  partes.forEach((p, i) => linhas.push(i === 0 ? `Info. Contribuinte: ${p.trim()}` : p));

  const obs = observacoes(infAdic);
  const comercial = obs.get("COMERCIAL");
  const rota = obs.get("ROTA");
  if (comercial || rota) linhas.push([comercial, rota ? `Rota: ${rota}` : ""].filter(Boolean).join(" "));
  obs.forEach((valor, campo) => {
    if (OBS_CONT_FORA.has(campo) || campo === "COMERCIAL" || campo === "ROTA" || campo === "PED.VENDA") return;
    if (valor) linhas.push(`${campo}: ${valor}`);
  });
  const pedido = obs.get("PED.VENDA");
  if (pedido) linhas.push(`PED.VENDA: ${pedido}`);
  return linhas;
}

/**
 * Lê o XML autorizado (`nfeProc`) e devolve tudo o que a DANFE imprime, formatado. Lança quando o
 * documento não é uma NF-e autorizada (sem `infNFe` ou sem protocolo) — DANFE sem protocolo não
 * comprova nada e não deve sair.
 */
export function montarDanfe(xml: string, impressoEm: Date | number): DanfePronta {
  const raiz = lerXml(xml);
  const inf = buscar(raiz, "infNFe");
  const prot = buscar(raiz, "infProt");
  if (!inf) throw new Error("XML sem infNFe: não é uma NF-e.");
  if (!prot || !texto(prot, "nProt")) throw new Error("XML sem protocolo de autorização.");

  const chave = soDigitos(inf.atributos.Id ?? "") || texto(prot, "chNFe");
  const ide = no(inf, "ide");
  const emit = no(inf, "emit");
  const enderEmit = no(emit, "enderEmit");
  const dest = no(inf, "dest");
  const enderDest = no(dest, "enderDest");
  const total = no(inf, "total", "ICMSTot");
  const transp = no(inf, "transp");
  const transporta = no(transp, "transporta");
  const veiculo = no(transp, "veicTransp");
  const vol = no(transp, "vol");
  const infAdic = no(inf, "infAdic");
  const obs = observacoes(infAdic);

  const numero = numeroDaNota(texto(ide, "nNF"));
  const serie = texto(ide, "serie").padStart(3, "0");
  const emissaoIso = texto(ide, "dhEmi");
  const saidaIso = texto(ide, "dhSaiEnt");
  const emissao = dataDoXml(emissaoIso);
  const valorNota = valorBr(texto(total, "vNF"));

  const nomeDest = texto(dest, "xNome");
  const codCliente = obs.get("COD_CLIENTE");
  const alvara = obs.get("NUM_ALVARA");
  const nomeDestCompleto = [nomeDest, codCliente ? `(${codCliente})` : "", alvara ? `(ALVARA=${alvara})` : ""]
    .filter(Boolean)
    .join(" ");

  const emitenteNome = texto(emit, "xNome");
  const foneEmit = texto(enderEmit, "fone");
  const dhRecbto = texto(prot, "dhRecbto");

  return {
    chave,
    chaveFormatada: chaveFormatada(chave),
    numero,
    serie,
    tipo: texto(ide, "tpNF"),
    homologacao: texto(ide, "tpAmb") === "2",
    canhoto: {
      recebemos: `RECEBEMOS DE ${emitenteNome} OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA ABAIXO. EMISSÃO: ${emissao} VALOR TOTAL: R$ ${valorNota}`,
      destinatario: `DESTINATÁRIO: ${nomeDest} - ${enderecoCom(texto(enderDest, "xLgr"), texto(enderDest, "nro"))} ${texto(enderDest, "xBairro")} ${texto(enderDest, "xMun")}-${texto(enderDest, "UF")}`,
      serieNumero: `Sér/Nº. ${serie}/${numero}`,
      pedido: obs.get("PED.VENDA") || null,
      emissao,
    },
    emitente: {
      nome: emitenteNome,
      linhas: [
        enderecoCom(texto(enderEmit, "xLgr"), texto(enderEmit, "nro"), texto(enderEmit, "xCpl")),
        [texto(enderEmit, "xBairro"), formatarCep(texto(enderEmit, "CEP"))].filter(Boolean).join(" - "),
        `${texto(enderEmit, "xMun")} - ${texto(enderEmit, "UF")}${foneEmit ? ` Fone/Fax: ${formatarFone(foneEmit)}` : ""}`,
      ].filter(Boolean),
      ie: texto(emit, "IE"),
      ieSt: texto(emit, "IEST"),
      cnpj: formatarCpfCnpj(texto(emit, "CNPJ") || texto(emit, "CPF")),
    },
    naturezaOperacao: texto(ide, "natOp"),
    protocolo: `${texto(prot, "nProt")} - ${dataDoXml(dhRecbto)} ${horaDoXml(dhRecbto)}`.trim(),
    destinatario: {
      nome: nomeDestCompleto,
      cnpj: formatarCpfCnpj(texto(dest, "CNPJ") || texto(dest, "CPF") || texto(dest, "idEstrangeiro")),
      emissao,
      endereco: enderecoCom(texto(enderDest, "xLgr"), texto(enderDest, "nro"), texto(enderDest, "xCpl")),
      bairro: texto(enderDest, "xBairro"),
      cep: formatarCep(texto(enderDest, "CEP")),
      saida: dataDoXml(saidaIso),
      municipio: texto(enderDest, "xMun"),
      uf: texto(enderDest, "UF"),
      fone: formatarFone(texto(enderDest, "fone")),
      ie: texto(dest, "IE"),
      horaSaida: horaDoXml(saidaIso),
    },
    faturas: nos(no(inf, "cobr"), "dup").map((d) => ({
      numero: texto(d, "nDup"),
      vencimento: dataDoXml(texto(d, "dVenc")),
      valor: `R$ ${valorBr(texto(d, "vDup"))}`,
    })),
    impostos: {
      baseIcms: valorBr(texto(total, "vBC")),
      valorIcms: valorBr(texto(total, "vICMS")),
      baseIcmsSt: valorBr(texto(total, "vBCST")),
      valorIcmsSt: valorBr(texto(total, "vST")),
      valorImportacao: valorBr(texto(total, "vII")),
      valorPis: valorBr(texto(total, "vPIS")),
      valorProdutos: valorBr(texto(total, "vProd")),
      frete: valorBr(texto(total, "vFrete")),
      seguro: valorBr(texto(total, "vSeg")),
      desconto: valorBr(texto(total, "vDesc")),
      outrasDespesas: valorBr(texto(total, "vOutro")),
      valorIpi: valorBr(texto(total, "vIPI")),
      valorCofins: valorBr(texto(total, "vCOFINS")),
      valorNota,
    },
    transporte: {
      nome: texto(transporta, "xNome"),
      modalidade: MODALIDADE_FRETE[texto(transp, "modFrete")] ?? "",
      antt: texto(veiculo, "RNTC"),
      placa: texto(veiculo, "placa"),
      ufVeiculo: texto(veiculo, "UF"),
      cnpj: formatarCpfCnpj(texto(transporta, "CNPJ") || texto(transporta, "CPF")),
      endereco: texto(transporta, "xEnder"),
      municipio: texto(transporta, "xMun"),
      uf: texto(transporta, "UF"),
      ie: texto(transporta, "IE"),
      quantidade: texto(vol, "qVol"),
      especie: texto(vol, "esp"),
      marca: texto(vol, "marca"),
      numeracao: texto(vol, "nVol"),
      pesoBruto: texto(vol, "pesoB") ? PESO.format(num(texto(vol, "pesoB"))) : "",
      pesoLiquido: texto(vol, "pesoL") ? PESO.format(num(texto(vol, "pesoL"))) : "",
    },
    itens: nos(inf, "det").map(lerItem),
    informacoesComplementares: informacoesComplementares(infAdic),
    impressoEm: formatarDataHoraBr(impressoEm),
  };
}

/** Nome do arquivo, no padrão do ERP: `NFe<chave>.pdf`. */
export function nomeArquivoDanfe(chave: string): string {
  return `NFe${chave}.pdf`;
}
