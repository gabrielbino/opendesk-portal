/**
 * Padrão de PDF dos relatórios do portal — vale no servidor (Produtos Cadastrados) e no navegador
 * (Almoxarifado de TI), por isso mora em `shared/` e recebe o `jsPDF` e o logo de fora.
 *
 * - cabeçalho: logo colorido da OpenDesk, título, "Emitido em dd/mm/aaaa hh:mm" (horário de Brasília —
 *   `formatarDataHoraBr`, a VM roda em UTC), contagem à direita e a linha dos filtros;
 * - tabela com **cada célula em UMA linha** (`larguraDasColunas`): a quebra dentro da célula
 *   ("Medicament/o", EAN partido) deixava a tabela ilegível;
 * - rodapé em toda página com a origem e "Página X de Y".
 *
 * O logo vem de fora porque cada lado o tem de um jeito: o servidor embute o PNG
 * (`server/assets/logosEmail.ts`), o navegador o extrai do SVG público (`carregarLogoPdf`).
 */

import type { jsPDF } from "jspdf";

import { formatarDataHoraBr } from "./datas";

/** Margem da página (mm). */
export const PDF_MARGEM = 10;
/** Folga lateral da célula (mm) — o `cellPadding` horizontal da tabela. */
export const PDF_PAD_X = 0.8;
const LETRA_MAX = 8;
const LETRA_MIN = 4.5;

export type LogoPdf = { png: string; proporcao: number };

/** Desenha o cabeçalho na página atual e devolve o Y onde a tabela começa. */
export function cabecalhoPdf(
  doc: jsPDF,
  args: { logo: LogoPdf | null; titulo: string; emitidoEm: Date; contagem: string; filtros?: string },
): number {
  const M = PDF_MARGEM;
  const largura = doc.internal.pageSize.getWidth();
  const alturaLogo = 11;
  let xTexto = M;
  if (args.logo) {
    const larguraLogo = alturaLogo * args.logo.proporcao;
    doc.addImage(args.logo.png, "PNG", M, M, larguraLogo, alturaLogo, "logo-opendesk", "FAST");
    xTexto = M + larguraLogo + 8;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(args.titulo, xTexto, M + 5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Emitido em ${formatarDataHoraBr(args.emitidoEm)}`, xTexto, M + 10.5);
  doc.text(args.contagem, largura - M, M + 5, { align: "right" });
  let y = M + alturaLogo + 6;
  if (args.filtros) {
    doc.setFontSize(8);
    const linhas = doc.splitTextToSize(args.filtros, largura - 2 * M);
    doc.text(linhas, M, y);
    y += linhas.length * 3.5;
  }
  return y + 2;
}

/**
 * Letra e largura de cada coluna para **nenhuma célula quebrar de linha**: mede a maior largura de
 * cada coluna (cabeçalho em negrito e conteúdo) e escolhe a MAIOR letra (8 → 4,5 pt) em que todas
 * cabem lado a lado. Se nem na mínima couberem, as colunas mais largas são aparadas num teto comum e
 * o excesso vira reticências (`overflow: "ellipsize"` na tabela). Sobrando espaço, as colunas esticam
 * na proporção, para a tabela ocupar a largura da folha.
 */
export function larguraDasColunas(
  doc: jsPDF,
  cabecalho: readonly string[],
  corpo: readonly (readonly string[])[],
  disponivel: number,
): { letra: number; larguras: number[] } {
  const k = doc.internal.scaleFactor;
  const medir = (t: string) => doc.getStringUnitWidth(t) / k; // largura em mm com letra 1
  doc.setFont("helvetica", "bold");
  const unidades = cabecalho.map(medir);
  doc.setFont("helvetica", "normal");
  for (const linha of corpo) {
    linha.forEach((t, i) => {
      if (t) unidades[i] = Math.max(unidades[i], medir(t));
    });
  }
  const folgas = 2 * PDF_PAD_X * unidades.length;
  const soma = unidades.reduce((a, b) => a + b, 0) || 1;
  const letra = Math.min(LETRA_MAX, Math.max(LETRA_MIN, (disponivel - folgas) / soma));
  let larguras = unidades.map((u) => u * letra + 2 * PDF_PAD_X + 0.3);
  const total = larguras.reduce((a, b) => a + b, 0);
  if (total > disponivel) {
    /* Teto comum para as colunas largas: soma(min(largura, teto)) = disponível. */
    const ordenadas = [...larguras].sort((a, b) => a - b);
    let resto = disponivel;
    let teto = disponivel;
    for (let i = 0; i < ordenadas.length; i++) {
      const restantes = ordenadas.length - i;
      if (ordenadas[i] * restantes > resto) {
        teto = resto / restantes;
        break;
      }
      resto -= ordenadas[i];
    }
    larguras = larguras.map((l) => Math.min(l, teto));
  } else {
    larguras = larguras.map((l) => (l * disponivel) / total);
  }
  return { letra, larguras };
}

/** Estilos da tabela no padrão (cabeçalho escuro, zebra, uma linha por célula). */
export function estilosTabelaPdf(letra: number, larguras: readonly number[], alinhamentos: readonly ("left" | "right" | "center")[]) {
  return {
    theme: "striped" as const,
    styles: {
      font: "helvetica",
      fontSize: letra,
      cellPadding: { top: 1, bottom: 1, left: PDF_PAD_X, right: PDF_PAD_X },
      overflow: "ellipsize" as const,
      textColor: [15, 23, 42] as [number, number, number],
    },
    headStyles: { fillColor: [15, 23, 42] as [number, number, number], textColor: 255, fontStyle: "bold" as const },
    alternateRowStyles: { fillColor: [248, 250, 252] as [number, number, number] },
    columnStyles: Object.fromEntries(larguras.map((w, i) => [i, { halign: alinhamentos[i] ?? "left", cellWidth: w }])),
  };
}

/** Rodapé em todas as páginas: origem à esquerda, "Página X de Y" à direita. Chamar no fim. */
export function rodapePdf(doc: jsPDF, args: { origem: string; emitidoEm: Date }): void {
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`OpenDesk · ${args.origem} · emitido em ${formatarDataHoraBr(args.emitidoEm)}`, PDF_MARGEM, altura - 5);
    doc.text(`Página ${i} de ${paginas}`, largura - PDF_MARGEM, altura - 5, { align: "right" });
  }
}
