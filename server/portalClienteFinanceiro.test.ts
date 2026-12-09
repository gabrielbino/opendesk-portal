/**
 * Boletos e notas do Portal do Cliente (shared/portalClienteFinanceiro.ts).
 *
 * As travas aqui pegam falhas SILENCIOSAS: uma linha digitável errada não dá erro na tela — o banco
 * recusa, ou o cliente paga outra coisa; e um título em situação não confirmada com linha de
 * pagamento induziria a pagar o que não deve ser pago pelo boleto original.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  TETO_XML_NOTA,
  chaveEmBlocos,
  codigoDeBarrasValido,
  conferirXmlDaNota,
  ehAPagar,
  JANELA_NOTAS_DIAS,
  PRESETS_PERIODO_NOTAS,
  periodoDasNotas,
  lerNota,
  lerTitulo,
  linhaDigitavel,
  nomeArquivoXml,
  podeBaixarDocumentos,
  podePagarPeloBoleto,
  situacaoDaNota,
  situacaoDoTitulo,
  statusPermiteDocumentos,
  type Titulo,
} from "../shared/portalClienteFinanceiro";

/* Código de barras de um boleto real do Banco do Brasil (vencimento 10/12/2026, R$ 266,39). */
const CODIGO = "00191165600000266390000007654321132910837617";
const HOJE = "2026-10-30";

function titulo(over: Partial<Titulo> = {}): Titulo {
  return {
    codDocumento: 1,
    codEstabe: 1,
    numDocumento: "1707751",
    parcela: "B",
    status: "A",
    emissao: "2026-10-08",
    vencimento: "2026-12-10",
    valor: 266.39,
    saldo: 266.39,
    codBarra: CODIGO,
    serieNota: "1",
    numeroNota: 1707751,
    ...over,
  };
}

describe("linha digitável a partir do código de barras", () => {
  /* TRAVA: conferida à mão contra o boleto real — DV geral, fator de vencimento e valor batem. */
  it("monta a linha do boleto real", () => {
    expect(linhaDigitavel(CODIGO)).toBe("00190.00009 07654.321137 29108.376178 1 16560000026639");
  });

  it("recusa código com o dígito verificador geral errado", () => {
    const errado = CODIGO.slice(0, 4) + "3" + CODIGO.slice(5);
    expect(codigoDeBarrasValido(errado)).toBe(false);
    expect(linhaDigitavel(errado)).toBeNull();
  });

  it("recusa o que não é boleto bancário", () => {
    expect(linhaDigitavel(null)).toBeNull();
    expect(linhaDigitavel("123")).toBeNull();
    expect(linhaDigitavel("8" + CODIGO.slice(1))).toBeNull(); // arrecadação (conta de consumo)
  });
});

describe("situação do título", () => {
  it("aberto antes do vencimento, vencido depois, pago quando quitado", () => {
    expect(situacaoDoTitulo(titulo(), HOJE)).toBe("aberto");
    expect(situacaoDoTitulo(titulo({ vencimento: "2026-10-29" }), HOJE)).toBe("vencido");
    expect(situacaoDoTitulo(titulo({ vencimento: HOJE }), HOJE)).toBe("aberto");
    expect(situacaoDoTitulo(titulo({ status: "Q" }), HOJE)).toBe("pago");
  });

  it("código ainda não confirmado pelo financeiro fica em análise", () => {
    for (const status of ["D", "B", "C", "X"]) {
      expect(situacaoDoTitulo(titulo({ status }), HOJE), status).toBe("em-analise");
    }
  });

  /* TRAVA: só título em aberto (vencido incluso) ganha linha de pagamento. */
  it("a linha de pagamento só sai para título em aberto com código válido", () => {
    expect(podePagarPeloBoleto(titulo(), HOJE)).toBe(true);
    expect(podePagarPeloBoleto(titulo({ vencimento: "2026-10-01" }), HOJE)).toBe(true);
    expect(podePagarPeloBoleto(titulo({ status: "Q" }), HOJE)).toBe(false);
    for (const status of ["D", "B", "C"]) {
      expect(podePagarPeloBoleto(titulo({ status }), HOJE), status).toBe(false);
    }
    expect(podePagarPeloBoleto(titulo({ codBarra: null }), HOJE)).toBe(false);
  });
});

/*
  TRAVA. O portal mostra só título a pagar (nov/2026): pago e situação não confirmada (D/B/C) não
  chegam ao cliente, mesmo que a consulta volte a trazê-los — o endpoint filtra por `ehAPagar`.
*/
describe("só título a pagar chega ao cliente", () => {
  it("em aberto e vencido passam; pago e em análise não", () => {
    expect(ehAPagar(situacaoDoTitulo(titulo(), HOJE))).toBe(true);
    expect(ehAPagar(situacaoDoTitulo(titulo({ vencimento: "2026-10-01" }), HOJE))).toBe(true);
    expect(ehAPagar(situacaoDoTitulo(titulo({ status: "Q" }), HOJE))).toBe(false);
    for (const status of ["D", "B", "C"]) {
      expect(ehAPagar(situacaoDoTitulo(titulo({ status }), HOJE)), status).toBe(false);
    }
  });

  /* Sem o filtro no endpoint nada quebra na tela — os pagos simplesmente voltam. Daí a varredura. */
  it("o endpoint de títulos filtra por ehAPagar", () => {
    const fonte = readFileSync(resolve(__dirname, "routers/cliente/financeiro.ts"), "utf8");
    const titulos = fonte.slice(fonte.indexOf("titulos: lojaProcedure"), fonte.indexOf("notas: lojaProcedure"));
    expect(titulos).toMatch(/if \(!ehAPagar\(situacao\)\) return \[\];/);
  });
});

describe("leitura das consultas 1053 e 1054", () => {
  it("lê o título como a 1053 devolve", () => {
    expect(
      lerTitulo({
        Status: "A",
        Num_NfOrigem: 1707751,
        Cod_Estabe: 1,
        Num_Documento: "1707751",
        Dat_Emissao: "2026-10-08 00:00:00.0",
        Vlr_Saldo: 266.39,
        Cod_Documento: 5251418,
        Dat_Vencimento: "2026-12-10 00:00:00.0",
        Ser_NfOrigem: "1",
        Vlr_Documento: 266.39,
        Cod_Barra: CODIGO,
        Par_Documento: "B",
      }),
    ).toMatchObject({
      codDocumento: 5251418,
      status: "A",
      emissao: "2026-10-08",
      vencimento: "2026-12-10",
      saldo: 266.39,
      codBarra: CODIGO,
      numeroNota: 1707751,
    });
  });

  it("código de barras vazio ou curto vira ausência de boleto", () => {
    expect(lerTitulo({ Cod_Documento: 1, Cod_Barra: "" })?.codBarra).toBeNull();
    expect(lerTitulo({ Cod_Documento: 1, Cod_Barra: "123" })?.codBarra).toBeNull();
  });

  it("lê a nota como a 1054 devolve", () => {
    const nota = lerNota({
      Status: "F",
      Ser_Nota: "1",
      Num_Nota: 1707751,
      Chv_Acesso: "42261009589145000225550010017077511865479410",
      Tem_Xml: 1,
      Cod_Estabe: 1,
      Dat_Emissao: "2026-10-08 00:00:00.0",
      Vlr_TotalNota: 532.78,
    });
    expect(nota).toMatchObject({ numero: 1707751, emissao: "2026-10-08", valor: 532.78, temXml: true });
    expect(nota && podeBaixarDocumentos(nota)).toBe(true);
  });
});

describe("período das notas (filtro de datas)", () => {
  const HOJE_SP = "2026-11-03";
  /* 12:00 em São Paulo. */
  const AGORA = Date.parse("2026-11-03T15:00:00Z");
  const VAZIO = { de: null, ate: null };

  it("filtro vazio = a janela inteira de 60 dias", () => {
    expect(periodoDasNotas(VAZIO, HOJE_SP)).toEqual({ de: "2026-09-04", ate: "2026-11-03" });
  });

  /* TRAVA: o KPI da página pede o período com o filtro vazio; o atalho de 60 dias tem de dar o
     MESMO período, senão a mesma pergunta vira duas consultas e os números podem divergir. */
  it("o atalho da janela inteira pede o mesmo período do filtro vazio", () => {
    const sessenta = PRESETS_PERIODO_NOTAS.find((p) => p.rotulo === `Últimos ${JANELA_NOTAS_DIAS} dias`)!;
    expect(periodoDasNotas(sessenta.intervalo(AGORA), HOJE_SP)).toEqual(periodoDasNotas(VAZIO, HOJE_SP));
  });

  it("os atalhos ficam dentro da janela", () => {
    expect(PRESETS_PERIODO_NOTAS.map((p) => p.rotulo)).toEqual(["Últimos 7 dias", "Últimos 30 dias", "Últimos 60 dias"]);
    for (const p of PRESETS_PERIODO_NOTAS) {
      const { de, ate } = periodoDasNotas(p.intervalo(AGORA), HOJE_SP);
      expect(de >= "2026-09-04" && ate === HOJE_SP, p.rotulo).toBe(true);
    }
    expect(periodoDasNotas(PRESETS_PERIODO_NOTAS[1].intervalo(AGORA), HOJE_SP).de).toBe("2026-10-04");
  });

  it("nada sai da janela — período de ontem com a tela aberta na virada do dia", () => {
    const deOntem = PRESETS_PERIODO_NOTAS[2].intervalo(AGORA - 24 * 3600 * 1000);
    expect(periodoDasNotas(deOntem, HOJE_SP).de).toBe("2026-09-04");
    expect(periodoDasNotas({ de: null, ate: AGORA + 5 * 24 * 3600 * 1000 }, HOJE_SP).ate).toBe(HOJE_SP);
  });
});

describe("situação da nota e documentos (XML e DANFE)", () => {
  const nota = lerNota({ Status: "F", Num_Nota: 1, Chv_Acesso: "4".repeat(44), Tem_Xml: 1 })!;

  it("só nota emitida, com chave e com XML, entrega XML e DANFE", () => {
    expect(podeBaixarDocumentos(nota)).toBe(true);
    expect(podeBaixarDocumentos({ ...nota, status: "C" })).toBe(false);
    expect(podeBaixarDocumentos({ ...nota, temXml: false })).toBe(false);
    expect(podeBaixarDocumentos({ ...nota, chave: null })).toBe(false);
  });

  /* TRAVA (medido em nov/2026): "C" com XML = autorizada e depois cancelada (o cliente pode ter a
     DANFE e precisa saber que não vale); "C" sem XML = nunca autorizada (série ORC, rejeição da Sefaz);
     "A" = documento interno ainda não emitido (série XXX). Os dois últimos NÃO aparecem: mostrar
     "Cancelada" para uma nota que o cliente nunca recebeu só confunde. */
  it("aparece a emitida e a cancelada que existiu; a nunca autorizada e a em aberto ficam de fora", () => {
    expect(situacaoDaNota({ status: "F", temXml: true })).toBe("emitida");
    expect(situacaoDaNota({ status: "C", temXml: true })).toBe("cancelada");
    expect(situacaoDaNota({ status: "C", temXml: false })).toBeNull();
    expect(situacaoDaNota({ status: "A", temXml: false })).toBeNull();
    expect(situacaoDaNota({ status: "X", temXml: true })).toBeNull();
  });

  /* TRAVA: a 1055 entrega o XML pela chave, e a chave de uma cancelada continua válida. Sem conferir o
     status, o portal entregaria XML e DANFE de nota cancelada com cara de válida — e status ausente
     (consulta antiga) tem de valer "não", nunca "sim". */
  it("XML/DANFE pela chave só saem de nota fechada; status ausente não libera", () => {
    expect(statusPermiteDocumentos("F")).toBe(true);
    expect(statusPermiteDocumentos("C")).toBe(false);
    expect(statusPermiteDocumentos("A")).toBe(false);
    expect(statusPermiteDocumentos(null)).toBe(false);
  });

  /* TRAVA de fonte: os dois endpoints passam pela mesma conferência. */
  it("o roteador confere a situação antes de entregar XML e DANFE", () => {
    const fonte = readFileSync(resolve(__dirname, "routers/cliente/financeiro.ts"), "utf8");
    const xml = fonte.slice(fonte.indexOf("  xml: lojaProcedure"), fonte.indexOf("  danfePdf: lojaProcedure"));
    const danfe = fonte.slice(fonte.indexOf("  danfePdf: lojaProcedure"), fonte.indexOf("  boletoPdf: lojaProcedure"));
    expect(xml).toContain("xmlEntregavel(");
    expect(danfe).toContain("xmlEntregavel(");
    expect(fonte).toMatch(/async function xmlEntregavel[\s\S]*statusPermiteDocumentos\(nota\.status\)/);
  });

  it("o arquivo segue o nome padrão da Sefaz", () => {
    expect(nomeArquivoXml("4".repeat(44))).toBe(`${"4".repeat(44)}-procNFe.xml`);
  });
});

describe("conferência do XML antes de entregar (XML e DANFE)", () => {
  /* NF-e SINTÉTICA na forma do ACBr (nfeProc > NFe/infNFe + protNFe/infProt); nada de nota real. */
  const CHAVE = "43261109589145000144550010011237761169169022";
  const OUTRA = "43261109589145000144550010011237761169169030";
  function proc(o: { idInf?: string; chProt?: string; protocolo?: boolean; antes?: string; recheio?: string } = {}) {
    const { idInf = `NFe${CHAVE}`, chProt = CHAVE, protocolo = true, antes = "", recheio = "" } = o;
    return (
      `<?xml version="1.0" encoding="UTF-8"?>${antes}<nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">` +
      `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="${idInf}" versao="4.00"><ide><nNF>1123776</nNF></ide>${recheio}</infNFe>` +
      `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo></SignedInfo></Signature></NFe>` +
      (protocolo ? `<protNFe versao="4.00"><infProt><chNFe>${chProt}</chNFe><cStat>100</cStat></infProt></protNFe>` : "") +
      `</nfeProc>`
    );
  }

  it("aceita a NF-e autorizada da chave pedida", () => {
    expect(conferirXmlDaNota(proc(), CHAVE)).toEqual({ ok: true });
  });

  it("recusa o que não é nfeProc com protNFe", () => {
    const soNfe = proc().replace(/<\/?nfeProc[^>]*>/g, "").replace(/<protNFe[\s\S]*<\/protNFe>/, "");
    expect(conferirXmlDaNota(soNfe, CHAVE)).toEqual({ ok: false, motivo: "raiz" });
    expect(conferirXmlDaNota(proc({ protocolo: false }), CHAVE)).toEqual({ ok: false, motivo: "sem-protocolo" });
    expect(conferirXmlDaNota("<nfeProc><NFe>", CHAVE)).toEqual({ ok: false, motivo: "malformado" });
    expect(conferirXmlDaNota("", CHAVE)).toEqual({ ok: false, motivo: "malformado" });
  });

  /* TRAVA: a 1055 filtra pela chave, mas o arquivo é o que está gravado no ERP — um XML trocado na
     linha de outra nota sairia para o cliente com o nome da chave que ele pediu, e a DANFE desenharia
     a nota errada com cara de certa. Vale para o Id do infNFe E para o chNFe do protocolo. */
  it("recusa o XML de outra chave, no infNFe ou no protocolo", () => {
    expect(conferirXmlDaNota(proc({ idInf: `NFe${OUTRA}` }), CHAVE)).toEqual({ ok: false, motivo: "chave-infNFe" });
    expect(conferirXmlDaNota(proc({ idInf: CHAVE }), CHAVE)).toEqual({ ok: false, motivo: "chave-infNFe" });
    expect(conferirXmlDaNota(proc({ chProt: OUTRA }), CHAVE)).toEqual({ ok: false, motivo: "chave-protocolo" });
    expect(conferirXmlDaNota(proc(), OUTRA)).toEqual({ ok: false, motivo: "chave-infNFe" });
  });

  /* TRAVA (verificada injetando a regressão): o leitor do portal pula o DOCTYPE calado e a NF-e
     continuaria "válida" — mas o arquivo vai ao cliente, e o leitor DELE pode expandir as entidades.
     A NF-e real não tem DTD; um XML com DTD é recusado, em qualquer caixa. */
  it("recusa XML com DOCTYPE ou ENTITY, mesmo que o resto seja uma NF-e perfeita", () => {
    const dtd = `<!DOCTYPE nfeProc [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;">]>`;
    expect(conferirXmlDaNota(proc({ antes: dtd }), CHAVE)).toEqual({ ok: false, motivo: "dtd" });
    expect(conferirXmlDaNota(proc({ antes: "<!doctype nfeProc>" }), CHAVE)).toEqual({ ok: false, motivo: "dtd" });
    expect(conferirXmlDaNota(proc({ recheio: "<!ENTITY x 'y'>" }), CHAVE)).toEqual({ ok: false, motivo: "dtd" });
  });

  it("recusa acima do teto e aceita no limite", () => {
    const base = proc();
    const enche = (n: number) => proc({ recheio: `<!--${"x".repeat(n - base.length - 7)}-->` });
    expect(enche(TETO_XML_NOTA).length).toBe(TETO_XML_NOTA);
    expect(conferirXmlDaNota(enche(TETO_XML_NOTA), CHAVE)).toEqual({ ok: true });
    expect(conferirXmlDaNota(enche(TETO_XML_NOTA + 1), CHAVE)).toEqual({ ok: false, motivo: "tamanho" });
  });

  /* TRAVA de fonte (verificada injetando a regressão): XML e DANFE passam pela conferência DENTRO de
     xmlEntregavel, ANTES de devolver o arquivo — e a recusa usa a mesma mensagem neutra do status. */
  it("xmlEntregavel confere o arquivo antes de entregar, com a mesma mensagem", () => {
    const fonte = readFileSync(resolve(__dirname, "routers/cliente/financeiro.ts"), "utf8");
    const corpo = fonte.slice(fonte.indexOf("async function xmlEntregavel"), fonte.indexOf("export const financeiroRouter"));
    const conferencia = corpo.indexOf("conferirXmlDaNota(nota.xml, chave)");
    expect(conferencia).toBeGreaterThan(-1);
    expect(conferencia).toBeLessThan(corpo.indexOf("return nota.xml"));
    expect(corpo).toMatch(/if \(!conferencia\.ok\) \{[\s\S]*?throw naoDisponivel\(\);/);
    expect(corpo.match(/new TRPCError/g)).toHaveLength(1);
  });

  it("a chave sai em blocos de 4, como na DANFE", () => {
    expect(chaveEmBlocos(CHAVE)).toBe("4326 1109 5891 4500 0144 5500 1001 1237 7611 6916 9022");
  });
});
