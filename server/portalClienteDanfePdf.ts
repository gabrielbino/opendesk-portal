/**
 * Desenho da DANFE em PDF do Portal do Cliente — retrato A4, no layout que o ERP imprime (que
 * segue o Manual de Orientação do Contribuinte da NF-e).
 *
 * Só POSICIONA: todo texto sai pronto de `montarDanfe` e as barras de `elementosCodigo128`
 * (`shared/`, testados). Mesma biblioteca do boleto (jsPDF).
 *
 * Paginação: as folhas seguintes repetem canhoto, cabeçalho e dados adicionais (como o ERP) e
 * continuam a tabela de produtos; o total de folhas é conhecido ANTES de desenhar, porque o
 * cabeçalho de cada folha diz "Folha x / N".
 *
 * Unidade: milímetros.
 */

import { jsPDF } from "jspdf";

import { elementosCodigo128 } from "@shared/codigo128";
import type { DanfePronta, ItemDanfe } from "@shared/portalClienteDanfe";
import { LOGO_EMAIL_COLORIDO, LOGO_EMAIL_PROPORCAO } from "./assets/logosEmail";

const M = 7;
const L = 196;
const DIR = M + L;
const ALT = 5.5;
/** Altura da faixa de título de bloco ("DESTINATÁRIO / REMETENTE", "CÁLCULO DO IMPOSTO"…). */
const TITULO = 3;
const COR_ROTULO = 70;

/** Módulo do código de barras da chave: 277 módulos × 0,26 = 72 mm, no quadro de 83 mm. */
const MODULO_CHAVE = 0.26;

/** Onde começa o cabeçalho (abaixo do canhoto e da linha de corte). */
const Y_CABECALHO = 26;

/**
 * Fim da área de produtos. Como no ERP, os dados adicionais saem só na ÚLTIMA folha: nas outras a
 * tabela vai até o rodapé.
 */
const Y_DADOS_ADICIONAIS = 251;
export const FIM_PRODUTOS_ULTIMA = Y_DADOS_ADICIONAIS - 4;
export const FIM_PRODUTOS = 289;
const Y_RODAPE = 293;

/** Colunas da tabela de produtos: rótulo (com quebra) + largura + alinhamento. */
const COLUNAS: { rotulo: string[]; largura: number; campo: keyof ItemDanfe | "descricao"; alinhar: "left" | "center" | "right" }[] = [
  { rotulo: ["CÓD."], largura: 8.5, campo: "codigo", alinhar: "center" },
  { rotulo: ["DESCRIÇÃO DO PRODUTO / SERVIÇO"], largura: 60, campo: "descricao", alinhar: "left" },
  { rotulo: ["NCM / SH"], largura: 10.4, campo: "ncm", alinhar: "center" },
  { rotulo: ["O/CST"], largura: 6.2, campo: "oCst", alinhar: "center" },
  { rotulo: ["CFOP"], largura: 6.4, campo: "cfop", alinhar: "center" },
  { rotulo: ["UNID."], largura: 6.9, campo: "unidade", alinhar: "center" },
  { rotulo: ["QUANT."], largura: 9.4, campo: "quantidade", alinhar: "right" },
  { rotulo: ["VLR. UNIT."], largura: 12.7, campo: "valorUnitario", alinhar: "right" },
  { rotulo: ["DESC."], largura: 11.5, campo: "desconto", alinhar: "right" },
  { rotulo: ["VALOR", "TOTAL"], largura: 13.2, campo: "valorTotal", alinhar: "right" },
  { rotulo: ["B.CÁLC.", "ICMS"], largura: 12.4, campo: "baseIcms", alinhar: "right" },
  { rotulo: ["VALOR", "ICMS"], largura: 10.8, campo: "valorIcms", alinhar: "right" },
  { rotulo: ["ALÍQ.", "ICMS"], largura: 10.9, campo: "aliquotaIcms", alinhar: "right" },
  { rotulo: ["VALOR", "IPI"], largura: 9, campo: "valorIpi", alinhar: "right" },
  { rotulo: ["ALÍQ.", "IPI"], largura: 7.7, campo: "aliquotaIpi", alinhar: "right" },
];
const LARGURA_DESCRICAO = 60 - 1.6;
const FONTE_ITEM = 6;
const LINHA_ITEM = 2.4;

type Celula = { rotulo: string; valor?: string; largura: number; alinhar?: "left" | "center" | "right"; negrito?: boolean };

function caber(doc: jsPDF, t: string, largura: number): string {
  if (doc.getTextWidth(t) <= largura) return t;
  let s = t;
  while (s.length > 1 && doc.getTextWidth(`${s}…`) > largura) s = s.slice(0, -1);
  return `${s}…`;
}

function fonte(doc: jsPDF, tamanho: number, negrito = false, cinza = false) {
  doc.setFont("helvetica", negrito ? "bold" : "normal");
  doc.setFontSize(tamanho);
  doc.setTextColor(cinza ? COR_ROTULO : 0);
}

function tituloDeBloco(doc: jsPDF, t: string, y: number) {
  fonte(doc, 6, true);
  doc.text(t, M, y + 2.3);
}

/** Uma linha de células com rótulo pequeno em cima e valor embaixo. */
function linhaDeCelulas(doc: jsPDF, y: number, celulas: Celula[], altura = ALT) {
  let x = M;
  for (const c of celulas) {
    doc.rect(x, y, c.largura, altura);
    fonte(doc, 4.6, false, true);
    doc.text(c.rotulo, x + 0.8, y + 1.9);
    if (c.valor) {
      fonte(doc, 7.2, c.negrito);
      const v = caber(doc, c.valor, c.largura - 1.6);
      const yv = y + altura - 1.1;
      if (c.alinhar === "right") doc.text(v, x + c.largura - 0.8, yv, { align: "right" });
      else if (c.alinhar === "center") doc.text(v, x + c.largura / 2, yv, { align: "center" });
      else doc.text(v, x + 0.8, yv);
    }
    x += c.largura;
  }
}

function codigoDeBarras(doc: jsPDF, texto: string, x: number, y: number, modulo: number, altura: number) {
  doc.setFillColor(0, 0, 0);
  let cursor = x;
  for (const e of elementosCodigo128(texto)) {
    const largura = e.modulos * modulo;
    if (e.barra) doc.rect(cursor, y, largura, altura, "F");
    cursor += largura;
  }
}

function canhoto(doc: jsPDF, d: DanfePronta): number {
  const y = 7;
  const larguraDireita = 36;
  const xDireita = DIR - larguraDireita;
  doc.rect(M, y, L, 15);
  doc.line(xDireita, y, xDireita, y + 15);

  fonte(doc, 5);
  const texto = [...doc.splitTextToSize(d.canhoto.recebemos, L - larguraDireita - 2), d.canhoto.destinatario];
  texto.slice(0, 3).forEach((l: string, i: number) => doc.text(caber(doc, l, L - larguraDireita - 2), M + 1, y + 2.4 + i * 2.1));

  const yLinha = y + 8;
  doc.line(M, yLinha, xDireita, yLinha);
  const larguras = [27, 28, L - larguraDireita - 55];
  const rotulos = ["DATA DE EMISSÃO", "DATA DE RECEBIMENTO", "IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR"];
  let x = M;
  larguras.forEach((w, i) => {
    if (i > 0) doc.line(x, yLinha, x, y + 15);
    fonte(doc, 4.6, false, true);
    doc.text(rotulos[i], x + 0.8, yLinha + 1.9);
    x += w;
  });
  fonte(doc, 7.2);
  doc.text(d.canhoto.emissao, M + 13.5, y + 13.8, { align: "center" });

  fonte(doc, 7.5);
  doc.text(d.canhoto.serieNumero, xDireita + larguraDireita / 2, y + 4.5, { align: "center" });
  if (d.canhoto.pedido) {
    fonte(doc, 10);
    doc.text(`PED. ${d.canhoto.pedido}`, xDireita + larguraDireita / 2, y + 10, { align: "center" });
  }

  /* Linha de corte do canhoto. */
  doc.setLineDashPattern([0.8, 0.8], 0);
  doc.line(M, y + 17, DIR, y + 17);
  doc.setLineDashPattern([], 0);
  return Y_CABECALHO;
}

/** Emitente + DANFE + chave + natureza/protocolo + inscrições. Devolve o y logo abaixo. */
function cabecalho(doc: jsPDF, d: DanfePronta, y0: number, folha: number, folhas: number): number {
  const h = 30;
  const xDanfe = M + 78;
  const xChave = M + 113;
  doc.rect(M, y0, L, h);
  doc.line(xDanfe, y0, xDanfe, y0 + h);
  doc.line(xChave, y0, xChave, y0 + h);

  /* Emitente. */
  const larguraLogo = 50;
  doc.addImage(LOGO_EMAIL_COLORIDO, "PNG", M + (78 - larguraLogo) / 2, y0 + 1.8, larguraLogo, larguraLogo / LOGO_EMAIL_PROPORCAO, "logo-opendesk", "FAST");
  fonte(doc, 7.5, true);
  doc.text(caber(doc, d.emitente.nome, 76), M + 39, y0 + 17.5, { align: "center" });
  fonte(doc, 6.5);
  d.emitente.linhas.slice(0, 3).forEach((l, i) => doc.text(caber(doc, l, 76), M + 39, y0 + 21 + i * 3, { align: "center" }));

  /* Quadro DANFE. */
  const cx = xDanfe + 17.5;
  fonte(doc, 14);
  doc.text("DANFE", cx, y0 + 5.6, { align: "center" });
  fonte(doc, 6.5);
  doc.text("Documento Auxiliar da Nota", cx, y0 + 9, { align: "center" });
  doc.text("Fiscal Eletrônica", cx, y0 + 11.6, { align: "center" });
  fonte(doc, 7);
  doc.text("0 - ENTRADA", xDanfe + 2, y0 + 16);
  doc.text("1 - SAÍDA", xDanfe + 2, y0 + 19.4);
  doc.rect(xDanfe + 24.5, y0 + 13.4, 7.5, 7);
  fonte(doc, 11);
  doc.text(d.tipo, xDanfe + 28.25, y0 + 18.6, { align: "center" });
  fonte(doc, 8, true);
  doc.text(`Nº. ${d.numero}`, cx, y0 + 23.6, { align: "center" });
  fonte(doc, 7.5);
  doc.text(`Série ${d.serie}`, cx, y0 + 26.4, { align: "center" });
  fonte(doc, 7);
  doc.text(`Folha ${folha} / ${folhas}`, cx, y0 + 29.2, { align: "center" });

  /* Código de barras + chave + consulta. */
  const larguraBarras = elementosCodigo128(d.chave).reduce((s, e) => s + e.modulos, 0) * MODULO_CHAVE;
  codigoDeBarras(doc, d.chave, xChave + (83 - larguraBarras) / 2, y0 + 1.5, MODULO_CHAVE, 11);
  doc.line(xChave, y0 + 13.5, DIR, y0 + 13.5);
  fonte(doc, 4.6, false, true);
  doc.text("CHAVE DE ACESSO", xChave + 0.8, y0 + 15.4);
  fonte(doc, 8, true);
  doc.text(d.chaveFormatada, xChave + 41.5, y0 + 18.8, { align: "center" });
  doc.line(xChave, y0 + 20, DIR, y0 + 20);
  fonte(doc, 6.5);
  doc.text("Consulta de autenticidade no portal nacional da NF-e", xChave + 41.5, y0 + 23.6, { align: "center" });
  doc.text("www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora", xChave + 41.5, y0 + 27.2, { align: "center" });

  let y = y0 + h;
  linhaDeCelulas(doc, y, [
    { rotulo: "NATUREZA DE OPERAÇÃO", valor: d.naturezaOperacao, largura: 113 },
    { rotulo: "PROTOCOLO DE AUTORIZAÇÃO DE USO", valor: d.protocolo, largura: L - 113, alinhar: "center", negrito: true },
  ]);
  y += ALT;
  linhaDeCelulas(doc, y, [
    { rotulo: "INSCRIÇÃO ESTADUAL", valor: d.emitente.ie, largura: 65, alinhar: "center" },
    { rotulo: "INSCRIÇÃO ESTADUAL DO SUBST. TRIB.", valor: d.emitente.ieSt, largura: 65, alinhar: "center" },
    { rotulo: "CNPJ", valor: d.emitente.cnpj, largura: L - 130, alinhar: "center" },
  ]);
  return y + ALT;
}

/** Destinatário, faturas, impostos e transporte (só na primeira folha). Devolve o y abaixo. */
function blocosDaPrimeiraFolha(doc: jsPDF, d: DanfePronta, y0: number): number {
  let y = y0;
  const dest = d.destinatario;
  tituloDeBloco(doc, "DESTINATÁRIO / REMETENTE", y);
  y += TITULO;
  linhaDeCelulas(doc, y, [
    { rotulo: "NOME / RAZÃO SOCIAL", valor: dest.nome, largura: 126 },
    { rotulo: "CNPJ / CPF", valor: dest.cnpj, largura: 40, alinhar: "center" },
    { rotulo: "DATA DA EMISSÃO", valor: dest.emissao, largura: 30, alinhar: "center" },
  ]);
  y += ALT;
  linhaDeCelulas(doc, y, [
    { rotulo: "ENDEREÇO", valor: dest.endereco, largura: 90 },
    { rotulo: "BAIRRO / DISTRITO", valor: dest.bairro, largura: 40 },
    { rotulo: "CEP", valor: dest.cep, largura: 36, alinhar: "center" },
    { rotulo: "DATA SAÍDA / ENTRADA", valor: dest.saida, largura: 30, alinhar: "center" },
  ]);
  y += ALT;
  linhaDeCelulas(doc, y, [
    { rotulo: "MUNICÍPIO", valor: dest.municipio, largura: 85 },
    { rotulo: "UF", valor: dest.uf, largura: 10, alinhar: "center" },
    { rotulo: "FONE / FAX", valor: dest.fone, largura: 35, alinhar: "center" },
    { rotulo: "INSCRIÇÃO ESTADUAL", valor: dest.ie, largura: 36, alinhar: "center" },
    { rotulo: "HORA DA SAÍDA", valor: dest.horaSaida, largura: 30, alinhar: "center" },
  ]);
  y += ALT;

  if (d.faturas.length) {
    tituloDeBloco(doc, "FATURA / DUPLICATA", y);
    y += TITULO;
    const largura = 30;
    const altura = 7.6;
    const porLinha = 6;
    d.faturas.forEach((f, i) => {
      const x = M + (i % porLinha) * (largura + 3.2);
      const yy = y + Math.floor(i / porLinha) * (altura + 0.6);
      doc.rect(x, yy, largura, altura);
      const linhas: [string, string][] = [
        ["Num.", f.numero],
        ["Venc.", f.vencimento],
        ["valor", f.valor],
      ];
      linhas.forEach(([r, v], j) => {
        fonte(doc, 5.5);
        doc.text(r, x + 1, yy + 2.4 + j * 2.4);
        doc.text(v, x + largura - 1, yy + 2.4 + j * 2.4, { align: "right" });
      });
    });
    y += Math.ceil(d.faturas.length / porLinha) * (altura + 0.6);
  }

  const imp = d.impostos;
  const w = L / 7;
  tituloDeBloco(doc, "CÁLCULO DO IMPOSTO", y);
  y += TITULO;
  linhaDeCelulas(
    doc,
    y,
    [
      ["BASE DE CÁLCULO DO ICMS", imp.baseIcms],
      ["VALOR DO ICMS", imp.valorIcms],
      ["BASE DE CÁLC. ICMS S.T.", imp.baseIcmsSt],
      ["VALOR DO ICMS SUBST.", imp.valorIcmsSt],
      ["VALOR IMP. IMPORTAÇÃO", imp.valorImportacao],
      ["VALOR DO PIS", imp.valorPis],
      ["VALOR TOTAL DOS PRODUTOS", imp.valorProdutos],
    ].map(([rotulo, valor]) => ({ rotulo, valor, largura: w, alinhar: "right" as const })),
  );
  y += ALT;
  linhaDeCelulas(
    doc,
    y,
    [
      ["VALOR DO FRETE", imp.frete],
      ["VALOR DO SEGURO", imp.seguro],
      ["DESCONTO", imp.desconto],
      ["OUTRAS DESPESAS", imp.outrasDespesas],
      ["VALOR TOTAL DO IPI", imp.valorIpi],
      ["VALOR DA COFINS", imp.valorCofins],
      ["VALOR TOTAL DA NOTA", imp.valorNota],
    ].map(([rotulo, valor], i) => ({ rotulo, valor, largura: w, alinhar: "right" as const, negrito: i === 6 })),
  );
  y += ALT;

  const t = d.transporte;
  tituloDeBloco(doc, "TRANSPORTADOR / VOLUMES TRANSPORTADOS", y);
  y += TITULO;
  linhaDeCelulas(doc, y, [
    { rotulo: "NOME / RAZÃO SOCIAL", valor: t.nome, largura: 85 },
    { rotulo: "FRETE POR CONTA", valor: t.modalidade, largura: 27, alinhar: "center" },
    { rotulo: "CÓDIGO ANTT", valor: t.antt, largura: 25, alinhar: "center" },
    { rotulo: "PLACA DO VEÍCULO", valor: t.placa, largura: 21, alinhar: "center" },
    { rotulo: "UF", valor: t.ufVeiculo, largura: 8, alinhar: "center" },
    { rotulo: "CNPJ / CPF", valor: t.cnpj, largura: 30, alinhar: "center" },
  ]);
  y += ALT;
  linhaDeCelulas(doc, y, [
    { rotulo: "ENDEREÇO", valor: t.endereco, largura: 100 },
    { rotulo: "MUNICÍPIO", valor: t.municipio, largura: 50, alinhar: "center" },
    { rotulo: "UF", valor: t.uf, largura: 16, alinhar: "center" },
    { rotulo: "INSCRIÇÃO ESTADUAL", valor: t.ie, largura: 30, alinhar: "center" },
  ]);
  y += ALT;
  linhaDeCelulas(doc, y, [
    { rotulo: "QUANTIDADE", valor: t.quantidade, largura: 25, alinhar: "center" },
    { rotulo: "ESPÉCIE", valor: t.especie, largura: 35, alinhar: "center" },
    { rotulo: "MARCA", valor: t.marca, largura: 35, alinhar: "center" },
    { rotulo: "NUMERAÇÃO", valor: t.numeracao, largura: 35, alinhar: "center" },
    { rotulo: "PESO BRUTO", valor: t.pesoBruto, largura: 33, alinhar: "right" },
    { rotulo: "PESO LÍQUIDO", valor: t.pesoLiquido, largura: L - 163, alinhar: "right" },
  ]);
  return y + ALT;
}

const ALTURA_CABECALHO_TABELA = 6;

/** Linhas de texto da descrição de cada item, já quebradas na largura da coluna. */
function linhasDoItem(doc: jsPDF, item: ItemDanfe): string[] {
  fonte(doc, FONTE_ITEM);
  return [
    ...doc.splitTextToSize(item.descricao, LARGURA_DESCRICAO),
    ...(item.detalhe ? doc.splitTextToSize(item.detalhe, LARGURA_DESCRICAO) : []),
  ];
}

const alturaDoItem = (linhas: number) => linhas * LINHA_ITEM + 1.2;

function cabecalhoDaTabela(doc: jsPDF, y: number) {
  tituloDeBloco(doc, "DADOS DO PRODUTO / SERVIÇOS", y);
  const yt = y + TITULO;
  let x = M;
  fonte(doc, 5.2);
  for (const c of COLUNAS) {
    doc.rect(x, yt, c.largura, ALTURA_CABECALHO_TABELA);
    const linhas = c.rotulo;
    linhas.forEach((l, i) => {
      const yy = yt + (linhas.length === 1 ? 3.8 : 2.5 + i * 2.3);
      doc.text(caber(doc, l, c.largura - 0.6), x + c.largura / 2, yy, { align: "center" });
    });
    x += c.largura;
  }
  return yt + ALTURA_CABECALHO_TABELA;
}

function linhaDoItem(doc: jsPDF, item: ItemDanfe, linhas: string[], y: number) {
  const altura = alturaDoItem(linhas.length);
  let x = M;
  for (const c of COLUNAS) {
    doc.line(x, y, x, y + altura);
    fonte(doc, FONTE_ITEM);
    if (c.campo === "descricao") {
      linhas.forEach((l, i) => doc.text(l, x + 0.8, y + 2.3 + i * LINHA_ITEM));
    } else {
      const v = caber(doc, item[c.campo], c.largura - 0.8);
      const yv = y + 2.3;
      if (c.alinhar === "right") doc.text(v, x + c.largura - 0.6, yv, { align: "right" });
      else if (c.alinhar === "center") doc.text(v, x + c.largura / 2, yv, { align: "center" });
      else doc.text(v, x + 0.6, yv);
    }
    x += c.largura;
  }
  doc.line(DIR, y, DIR, y + altura);
  doc.line(M, y + altura, DIR, y + altura);
  return y + altura;
}

function dadosAdicionais(doc: jsPDF, d: DanfePronta) {
  const y = Y_DADOS_ADICIONAIS;
  tituloDeBloco(doc, "DADOS ADICIONAIS", y - TITULO);
  const altura = 36;
  const larguraInfo = 130;
  doc.rect(M, y, L, altura);
  doc.line(M + larguraInfo, y, M + larguraInfo, y + altura);
  fonte(doc, 4.6, false, true);
  doc.text("INFORMAÇÕES COMPLEMENTARES", M + 0.8, y + 1.9);
  doc.text("RESERVADO AO FISCO", M + larguraInfo + 0.8, y + 1.9);
  fonte(doc, 6.2);
  const linhas = d.informacoesComplementares.flatMap((l) => doc.splitTextToSize(l, larguraInfo - 2) as string[]);
  const cabem = Math.floor((altura - 4) / 2.55);
  const visiveis = linhas.length > cabem ? [...linhas.slice(0, cabem - 1), `${linhas[cabem - 1]}…`] : linhas;
  visiveis.forEach((l, i) => doc.text(l, M + 1, y + 4.6 + i * 2.55));
}

function rodape(doc: jsPDF, d: DanfePronta) {
  fonte(doc, 5.5, false, true);
  doc.text(`Impresso em ${d.impressoEm} pelo Portal do Cliente OPENDESK`, M, Y_RODAPE);
  doc.text("XML NF-e 4.00", DIR, Y_RODAPE, { align: "right" });
}

function marcaHomologacao(doc: jsPDF) {
  fonte(doc, 34, true);
  doc.setTextColor(200, 40, 40);
  doc.text("SEM VALOR FISCAL", 105, 180, { align: "center", angle: 30 });
  doc.setTextColor(0);
}

/**
 * Folhas do documento: os índices dos itens de cada uma. Enche cada folha até o rodapé; se a última
 * não deixar espaço para os dados adicionais, os itens do fim descem para uma folha nova.
 */
export function paginarItens(alturas: number[], inicioPrimeira: number, inicioDemais: number): number[][] {
  const folhas: number[][] = [[]];
  const inicioDa = (f: number) => (f === 0 ? inicioPrimeira : inicioDemais);
  let y = inicioPrimeira;
  alturas.forEach((h, i) => {
    if (y + h > FIM_PRODUTOS && folhas[folhas.length - 1].length > 0) {
      folhas.push([]);
      y = inicioDemais;
    }
    folhas[folhas.length - 1].push(i);
    y += h;
  });

  const ultima = folhas[folhas.length - 1];
  const fimDa = (itens: number[], f: number) => itens.reduce((acc, i) => acc + alturas[i], inicioDa(f));
  const descem: number[] = [];
  while (ultima.length > 0 && fimDa(ultima, folhas.length - 1) > FIM_PRODUTOS_ULTIMA) descem.unshift(ultima.pop()!);
  if (descem.length) {
    /* Folha que ficou vazia (um único item alto) volta a levar o item: sem isso sobraria folha em branco. */
    if (ultima.length === 0) ultima.push(descem.shift()!);
    if (descem.length || fimDa(ultima, folhas.length - 1) > FIM_PRODUTOS_ULTIMA) folhas.push(descem);
  }
  return folhas;
}

/** A DANFE inteira em PDF. */
export function gerarDanfePdf(d: DanfePronta): Buffer {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: `DANFE ${d.serie}/${d.numero}`, subject: "DANFE", creator: "Portal do Cliente OPENDESK" });
  doc.setLineWidth(0.2);
  doc.setDrawColor(0);

  /* Mede numa folha de rascunho onde cada bloco termina, para paginar antes de desenhar. */
  const medida = new jsPDF({ unit: "mm", format: "a4" });
  const linhas = d.itens.map((item) => linhasDoItem(medida, item));
  const alturas = linhas.map((l) => alturaDoItem(l.length));
  const fimCabecalho = Y_CABECALHO + 30 + 2 * ALT;
  const fimPrimeira = blocosDaPrimeiraFolha(medida, d, fimCabecalho);
  const inicioTabela = (topo: number) => topo + TITULO + ALTURA_CABECALHO_TABELA;
  const folhas = paginarItens(alturas, inicioTabela(fimPrimeira), inicioTabela(fimCabecalho));

  folhas.forEach((indices, f) => {
    if (f > 0) doc.addPage();
    doc.setLineWidth(0.2);
    const yc = canhoto(doc, d);
    let y = cabecalho(doc, d, yc, f + 1, folhas.length);
    if (f === 0) y = blocosDaPrimeiraFolha(doc, d, y);
    y = cabecalhoDaTabela(doc, y);
    for (const i of indices) y = linhaDoItem(doc, d.itens[i], linhas[i], y);
    if (f === folhas.length - 1) dadosAdicionais(doc, d);
    rodape(doc, d);
    if (d.homologacao) marcaHomologacao(doc);
  });

  return Buffer.from(doc.output("arraybuffer"));
}
