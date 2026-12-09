/**
 * PDF do relatório **Produtos Cadastrados**: A4 paisagem no padrão de PDF dos relatórios
 * (`shared/pdfRelatorio.ts` — logo, título, emissão no horário de Brasília, cada célula em uma linha,
 * páginas numeradas), com as colunas que a tela mostra, na ordem dela.
 */

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

import {
  PDF_MARGEM,
  cabecalhoPdf,
  estilosTabelaPdf,
  larguraDasColunas,
  rodapePdf,
} from "@shared/pdfRelatorio";
import type { ColunaProduto, ProdutoERP } from "@shared/produtosERP";
import { LOGO_EMAIL_COLORIDO, LOGO_EMAIL_PROPORCAO } from "./assets/logosEmail";

export function gerarPdfProdutosERP(args: {
  produtos: readonly ProdutoERP[];
  colunas: readonly ColunaProduto[];
  filtros: string;
  emitidoEm: Date;
}): Buffer {
  /* `compress`: sem ele o cadastro inteiro (4.988 produtos) dava um PDF de 17 MB. */
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const largura = doc.internal.pageSize.getWidth();

  const yTabela = cabecalhoPdf(doc, {
    logo: { png: LOGO_EMAIL_COLORIDO, proporcao: LOGO_EMAIL_PROPORCAO },
    titulo: "Produtos Cadastrados",
    emitidoEm: args.emitidoEm,
    contagem: `${args.produtos.length.toLocaleString("pt-BR")} produtos`,
    filtros: args.filtros,
  });

  const cabecalho = args.colunas.map((c) => c.rotulo);
  const corpo = args.produtos.map((p) => args.colunas.map((c) => c.texto(p)));
  const { letra, larguras } = larguraDasColunas(doc, cabecalho, corpo, largura - 2 * PDF_MARGEM);
  autoTable(doc, {
    startY: yTabela,
    margin: { left: PDF_MARGEM, right: PDF_MARGEM, top: PDF_MARGEM, bottom: 12 },
    head: [cabecalho],
    body: corpo,
    ...estilosTabelaPdf(letra, larguras, args.colunas.map((c) => c.align ?? "left")),
    showHead: "everyPage",
  });

  rodapePdf(doc, { origem: "Relatórios → Produtos Cadastrados", emitidoEm: args.emitidoEm });
  return Buffer.from(doc.output("arraybuffer"));
}
