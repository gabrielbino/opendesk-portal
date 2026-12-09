/**
 * Desenho do BOLETO EM PDF do Portal do Cliente — recibo do pagador + ficha de compensação com o
 * código de barras, no layout Febraban (o mesmo que o ERP imprime).
 *
 * Só POSICIONA: todo texto sai pronto de `montarBoleto` e as barras de `elementosItf`
 * (`shared/portalClienteBoleto.ts`, testados). jsPDF, que o projeto já usa no Mapa de Inventário,
 * roda igual no Node.
 *
 * Unidade: milímetros, A4 retrato. O código de barras segue a medida Febraban: módulo estreito de
 * 0,254 mm, largo 3× o estreito, 13 mm de altura — 44 dígitos dão ~103 mm de largura.
 */

import { jsPDF } from "jspdf";

import { elementosItf, type BoletoPronto } from "@shared/portalClienteBoleto";

const MARGEM = 10;
const LARGURA = 190;
/** Coluna da direita (vencimento, valores). */
const COLUNA_DIREITA = 50;
const X_DIREITA = MARGEM + LARGURA - COLUNA_DIREITA;
const ALTURA_LINHA = 8;

const COR_TRACO = 60;
const COR_ROTULO = 90;

const MODULO_ESTREITO = 0.254;
const MODULO_LARGO = MODULO_ESTREITO * 3;
const ALTURA_BARRAS = 13;

type Celula = { rotulo: string; valor?: string; largura: number; alinhar?: "left" | "right"; negrito?: boolean };

/** Corta o texto para caber na largura (com reticências), na fonte e tamanho já ativos. */
function caber(doc: jsPDF, texto: string, largura: number): string {
  if (doc.getTextWidth(texto) <= largura) return texto;
  let t = texto;
  while (t.length > 1 && doc.getTextWidth(`${t}…`) > largura) t = t.slice(0, -1);
  return `${t}…`;
}

function rotulo(doc: jsPDF, texto: string, x: number, y: number) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.5);
  doc.setTextColor(COR_ROTULO);
  doc.text(texto, x + 1, y + 2.4);
}

function valor(doc: jsPDF, texto: string, x: number, y: number, largura: number, opts: { alinhar?: "left" | "right"; negrito?: boolean; tamanho?: number } = {}) {
  doc.setFont("helvetica", opts.negrito ? "bold" : "normal");
  doc.setFontSize(opts.tamanho ?? 8);
  doc.setTextColor(0);
  const t = caber(doc, texto, largura - 2);
  if (opts.alinhar === "right") doc.text(t, x + largura - 1, y + 6.4, { align: "right" });
  else doc.text(t, x + 1, y + 6.4);
}

/** Uma linha da grade: as células da esquerda e a célula da coluna da direita. */
function linhaDaGrade(doc: jsPDF, y: number, esquerda: Celula[], direita: Celula, altura = ALTURA_LINHA) {
  let x = MARGEM;
  esquerda.forEach((c, i) => {
    if (i > 0) doc.line(x, y, x, y + altura);
    rotulo(doc, c.rotulo, x, y);
    if (c.valor) valor(doc, c.valor, x, y, c.largura, c);
    x += c.largura;
  });
  doc.line(X_DIREITA, y, X_DIREITA, y + altura);
  rotulo(doc, direita.rotulo, X_DIREITA, y);
  if (direita.valor) valor(doc, direita.valor, X_DIREITA, y, COLUNA_DIREITA, { alinhar: "right", ...direita });
  doc.line(MARGEM, y + altura, MARGEM + LARGURA, y + altura);
}

/**
 * Uma ficha completa (cabeçalho + grade + pagador). Devolve o y logo abaixo dela. O recibo e a ficha
 * de compensação têm a MESMA grade — é o que o pagador confere contra o caixa.
 */
function ficha(doc: jsPDF, b: BoletoPronto, y0: number): number {
  doc.setDrawColor(COR_TRACO);

  /* Cabeçalho: banco | código | linha digitável. */
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(0);
  doc.text(b.banco.nome, MARGEM, y0 + 6.5);
  const xCodigo = MARGEM + 42;
  doc.setLineWidth(0.5);
  doc.line(xCodigo, y0 + 1, xCodigo, y0 + 9);
  doc.line(xCodigo + 20, y0 + 1, xCodigo + 20, y0 + 9);
  doc.setFontSize(14);
  doc.text(b.banco.codigoComDv, xCodigo + 10, y0 + 7, { align: "center" });
  doc.setFontSize(10.5);
  doc.text(b.linhaDigitavel, MARGEM + LARGURA, y0 + 6.8, { align: "right" });
  doc.line(MARGEM, y0 + 9, MARGEM + LARGURA, y0 + 9);
  doc.setLineWidth(0.2);

  let y = y0 + 9;
  const larguraEsquerda = LARGURA - COLUNA_DIREITA;

  linhaDaGrade(doc, y, [{ rotulo: "Local de Pagamento", valor: b.localPagamento, largura: larguraEsquerda }], {
    rotulo: "Vencimento",
    valor: b.vencimento,
    largura: COLUNA_DIREITA,
    negrito: true,
  });
  y += ALTURA_LINHA;

  /* Com o endereço sob o nome (Sicredi), a linha do beneficiário ganha altura. */
  const alturaBeneficiario = b.enderecoBeneficiario ? ALTURA_LINHA + 3 : ALTURA_LINHA;
  linhaDaGrade(
    doc,
    y,
    [{ rotulo: "Beneficiário", valor: b.beneficiario, largura: larguraEsquerda }],
    { rotulo: "Agência / Código do Beneficiário", valor: b.agenciaCodigo, largura: COLUNA_DIREITA },
    alturaBeneficiario,
  );
  if (b.enderecoBeneficiario) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(0);
    doc.text(caber(doc, b.enderecoBeneficiario, larguraEsquerda - 2), MARGEM + 1, y + 9.4);
  }
  y += alturaBeneficiario;

  linhaDaGrade(
    doc,
    y,
    [
      { rotulo: "Data do Documento", valor: b.dataDocumento, largura: 27 },
      { rotulo: "Nº do Documento", valor: b.numeroDocumento, largura: 33 },
      { rotulo: "Espécie Doc.", valor: b.especieDoc, largura: 20 },
      { rotulo: "Aceite", valor: b.aceite, largura: 15 },
      { rotulo: "Data do Processamento", valor: b.dataProcessamento, largura: larguraEsquerda - 95 },
    ],
    { rotulo: "Nosso Número", valor: b.nossoNumero, largura: COLUNA_DIREITA },
  );
  y += ALTURA_LINHA;

  linhaDaGrade(
    doc,
    y,
    [
      { rotulo: "Uso do Banco", largura: 27 },
      { rotulo: "Carteira", valor: b.carteira, largura: 20 },
      { rotulo: "Espécie", valor: b.especie, largura: 18 },
      { rotulo: "Quantidade", largura: 30 },
      { rotulo: "Valor", largura: larguraEsquerda - 95 },
    ],
    { rotulo: "(=) Valor do Documento", valor: b.valorDocumento, largura: COLUNA_DIREITA, negrito: true },
  );
  y += ALTURA_LINHA;

  /* Instruções à esquerda; deduções/acréscimos em 5 faixas à direita (o caixa preenche). */
  const faixas = ["(-) Desconto / Abatimento", "(-) Outras Deduções", "(+) Mora / Multa", "(+) Outros Acréscimos", "(=) Valor Cobrado"];
  const alturaInstrucoes = faixas.length * 7;
  rotulo(doc, "Instruções de responsabilidade do BENEFICIÁRIO. Qualquer dúvida sobre este boleto, contate o BENEFICIÁRIO.", MARGEM, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(0);
  b.instrucoes.slice(0, 6).forEach((linha, i) => {
    doc.text(caber(doc, linha, larguraEsquerda - 4), MARGEM + 2, y + 9 + i * 4.2);
  });
  doc.line(X_DIREITA, y, X_DIREITA, y + alturaInstrucoes);
  faixas.forEach((f, i) => {
    rotulo(doc, f, X_DIREITA, y + i * 7);
    if (i < faixas.length - 1) doc.line(X_DIREITA, y + (i + 1) * 7, MARGEM + LARGURA, y + (i + 1) * 7);
  });
  y += alturaInstrucoes;
  doc.line(MARGEM, y, MARGEM + LARGURA, y);

  /* Pagador + sacador/avalista. */
  const alturaPagador = 21;
  rotulo(doc, "Pagador", MARGEM, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(0);
  b.pagador.forEach((linha, i) => doc.text(caber(doc, linha, 112), MARGEM + 12, y + 3.2 + i * 3.6));
  if (b.pagadorCnpj) doc.text(b.pagadorCnpj, MARGEM + 128, y + 3.2);
  if (b.referencias) doc.text(caber(doc, b.referencias, 60), MARGEM + 128, y + 3.2 + 2 * 3.6);
  rotulo(doc, "Sacador/Avalista", MARGEM, y + 13.5);
  doc.setFontSize(7.5);
  doc.setTextColor(0);
  if (b.sacador) doc.text(caber(doc, b.sacador, 105), MARGEM + 22, y + 15.9);
  doc.setFontSize(6);
  doc.text(`Código de Baixa: ${b.codigoBaixa}`, MARGEM + LARGURA - 1, y + 15.9, { align: "right" });
  y += alturaPagador;
  doc.setLineWidth(0.4);
  doc.line(MARGEM, y, MARGEM + LARGURA, y);
  doc.setLineWidth(0.2);

  /* Borda da grade. */
  doc.rect(MARGEM, y0 + 9, LARGURA, y - (y0 + 9));
  return y;
}

function codigoDeBarras(doc: jsPDF, codigo: string, x: number, y: number) {
  doc.setFillColor(0, 0, 0);
  let cursor = x;
  for (const e of elementosItf(codigo)) {
    const largura = e.largo ? MODULO_LARGO : MODULO_ESTREITO;
    if (e.barra) doc.rect(cursor, y, largura, ALTURA_BARRAS, "F");
    cursor += largura;
  }
}

/** O boleto inteiro em PDF (recibo do pagador em cima, ficha de compensação embaixo). */
export function gerarBoletoPdf(b: BoletoPronto): Buffer {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: `Boleto ${b.numeroDocumento}`, subject: "Boleto bancário", creator: "Portal do Cliente OPENDESK" });

  /* Recibo do pagador. */
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(COR_ROTULO);
  doc.text("Recibo do Pagador", MARGEM + LARGURA, 16, { align: "right" });
  let y = ficha(doc, b, 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  doc.setTextColor(COR_ROTULO);
  doc.text("Autenticação Mecânica", MARGEM + LARGURA - 1, y + 3, { align: "right" });

  /* Linha de corte. */
  y += 14;
  doc.setLineDashPattern([1, 1], 0);
  doc.setDrawColor(140);
  doc.line(MARGEM, y, MARGEM + LARGURA, y);
  doc.setLineDashPattern([], 0);
  doc.setFontSize(5.5);
  doc.text("Corte na linha pontilhada", MARGEM + LARGURA, y - 1, { align: "right" });

  /* Ficha de compensação. */
  y = ficha(doc, b, y + 8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  doc.setTextColor(COR_ROTULO);
  doc.text("Autenticação Mecânica / Ficha de Compensação", MARGEM + LARGURA - 1, y + 3, { align: "right" });
  codigoDeBarras(doc, b.codBarra, MARGEM, y + 5);

  return Buffer.from(doc.output("arraybuffer"));
}
