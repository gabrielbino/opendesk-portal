import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
} from "docx";
import { contar } from "@/lib/plural";
import { carregarLogoPdf } from "@/lib/logoPdf";
import { formatarDataHoraBr } from "@shared/datas";
import type { Area, Equipment, Setor } from "@shared/inventarioMapa";
import { perifericosDoEquipamento, type ColunaInventario } from "@shared/inventarioRelatorio";
import { PDF_MARGEM, cabecalhoPdf, estilosTabelaPdf, larguraDasColunas, rodapePdf } from "@shared/pdfRelatorio";

interface SetorGrupo {
  nome: string;
  itens: Equipment[];
}

interface AreaGrupo {
  nome: string;
  setores: SetorGrupo[];
}

/**
 * Agrupa os dados em Área → Setor → equipamentos, preservando a ordem.
 * Setores sem área e equipamentos sem setor caem em "Sem área" / "Sem setor".
 */
function agrupar(equipments: Equipment[], setores: Setor[], areas: Area[]): AreaGrupo[] {
  const itensPorSetor = new Map<string, Equipment[]>();
  const soltos: Equipment[] = [];
  const setorIds = new Set(setores.map((s) => s.id));

  equipments.forEach((eq) => {
    if (eq.setorId && setorIds.has(eq.setorId)) {
      const l = itensPorSetor.get(eq.setorId) ?? [];
      l.push(eq);
      itensPorSetor.set(eq.setorId, l);
    } else {
      soltos.push(eq);
    }
  });

  const setorGrupo = (s: Setor): SetorGrupo => ({ nome: s.nome, itens: itensPorSetor.get(s.id) ?? [] });

  const grupos: AreaGrupo[] = areas.map((a) => ({
    nome: a.nome,
    setores: setores.filter((s) => s.areaId === a.id).map(setorGrupo),
  }));

  const areaIds = new Set(areas.map((a) => a.id));
  const setoresSemArea = setores.filter((s) => !s.areaId || !areaIds.has(s.areaId)).map(setorGrupo);
  const semArea: SetorGrupo[] = [...setoresSemArea];
  if (soltos.length) semArea.push({ nome: "Sem setor", itens: soltos });
  if (semArea.length) grupos.push({ nome: "Sem área", setores: semArea });

  return grupos;
}

function slug(nome: string): string {
  return (
    nome
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase() || "inventario"
  );
}

function baixarBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Linha de contagem que os três formatos repetem no topo. */
function contagem(equipments: Equipment[], setores: Setor[], areas: Area[]): string {
  return (
    `${contar(equipments.length, "equipamento", "equipamentos")}` +
    ` · ${contar(setores.length, "setor", "setores")}` +
    ` · ${contar(areas.length, "área", "áreas")}`
  );
}

/* Excel (.xlsx) — Área e Setor sempre na frente, depois as colunas escolhidas. */
export function exportExcel(
  equipments: Equipment[],
  setores: Setor[],
  areas: Area[],
  colunas: readonly ColunaInventario[],
  nome = "inventario",
) {
  const grupos = agrupar(equipments, setores, areas);
  const cabecalho = ["Área", "Setor", ...colunas.map((c) => c.rotulo)];

  const linhas = grupos.flatMap((a) =>
    a.setores.flatMap((s) =>
      s.itens.map((eq) => [a.nome, s.nome, ...colunas.map((c) => (c.valorPlanilha ?? c.texto)(eq))]),
    ),
  );

  const perifRows = grupos.flatMap((a) =>
    a.setores.flatMap((s) =>
      s.itens.flatMap((eq) =>
        eq.perifericos.map((p) => ({
          Área: a.nome,
          Setor: s.nome,
          Computador: eq.geral.nome,
          Tipo: p.tipo,
          "Descrição / Modelo": p.descricao,
          Patrimônio: p.patrimonio,
        })),
      ),
    ),
  );

  const wb = XLSX.utils.book_new();

  const wsEquip = XLSX.utils.aoa_to_sheet([cabecalho, ...linhas]);
  wsEquip["!cols"] = cabecalho.map((rotulo, i) => ({
    wch: Math.min(50, Math.max(rotulo.length, ...linhas.map((l) => String(l[i] ?? "").length)) + 2),
  }));
  wsEquip["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: linhas.length, c: cabecalho.length - 1 } }) };
  XLSX.utils.book_append_sheet(wb, wsEquip, "Equipamentos");

  /* Aba de periféricos só quando a coluna foi escolhida: quem tirou "Periféricos" do relatório não
     quer a lista deles numa aba à parte. */
  if (colunas.some((c) => c.key === "perifericos" || c.key === "qtdPerifericos")) {
    const wsPerif = XLSX.utils.json_to_sheet(
      perifRows.length
        ? perifRows
        : [{ Área: "", Setor: "", Computador: "", Tipo: "", "Descrição / Modelo": "", Patrimônio: "" }],
    );
    wsPerif["!cols"] = [{ wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 26 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, wsPerif, "Periféricos");
  }

  XLSX.writeFile(wb, `${slug(nome)}.xlsx`);
}

/*
 * PDF — padrão dos relatórios (`shared/pdfRelatorio.ts`): logo, título, emissão, cada célula em uma
 * linha, páginas numeradas. Agrupado por Área → Setor; as larguras são calculadas UMA vez sobre todos
 * os equipamentos, para as colunas ficarem alinhadas de um setor para o outro.
 */
export async function exportPdf(
  equipments: Equipment[],
  setores: Setor[],
  areas: Area[],
  colunas: readonly ColunaInventario[],
  nome = "inventario",
) {
  const grupos = agrupar(equipments, setores, areas);
  const emitidoEm = new Date();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const M = PDF_MARGEM;
  const rodapeLivre = 12;

  let y = cabecalhoPdf(doc, {
    logo: await carregarLogoPdf(),
    titulo: "Inventário de Equipamentos",
    emitidoEm,
    contagem: contagem(equipments, setores, areas),
    filtros: "Por área e setor",
  });

  const cabecalho = colunas.map((c) => c.rotulo);
  const corpoDe = (itens: Equipment[]) => itens.map((eq) => colunas.map((c) => c.texto(eq)));
  const { letra, larguras } = larguraDasColunas(doc, cabecalho, corpoDe(equipments), pageWidth - 2 * M);
  const estilos = estilosTabelaPdf(letra, larguras, colunas.map((c) => c.align ?? "left"));

  const garantirEspaco = (altura: number) => {
    if (y > pageHeight - rodapeLivre - altura) {
      doc.addPage();
      y = M;
    }
  };

  grupos.forEach((area) => {
    garantirEspaco(22);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(area.nome.toUpperCase(), M, y + 4);
    y += 7;

    area.setores.forEach((setor) => {
      garantirEspaco(16);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(51, 65, 85);
      doc.text(`${setor.nome}  (${setor.itens.length})`, M, y + 3);
      y += 4.5;

      if (setor.itens.length === 0) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text("Nenhum equipamento neste setor.", M, y + 3);
        y += 7;
        return;
      }

      autoTable(doc, {
        startY: y,
        margin: { left: M, right: M, top: M, bottom: rodapeLivre },
        head: [cabecalho],
        body: corpoDe(setor.itens),
        ...estilos,
        showHead: "everyPage",
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
    });

    y += 2;
  });

  rodapePdf(doc, { origem: "Almoxarifado de TI → Mapa de Inventário", emitidoEm });
  doc.save(`${slug(nome)}.pdf`);
}

/* Word (.docx) */

/** No Word a célula comporta várias linhas: cada periférico numa linha, como sempre foi. */
function textoNoWord(c: ColunaInventario, eq: Equipment): string {
  return c.key === "perifericos" ? perifericosDoEquipamento(eq).join("\n") || "—" : c.texto(eq);
}

function docxCell(text: string, opts: { bold?: boolean } = {}) {
  return new TableCell({
    children: [
      new Paragraph({
        children: text
          .split("\n")
          .map((line, i) => new TextRun({ text: line, bold: opts.bold, size: 18, break: i > 0 ? 1 : 0 })),
      }),
    ],
  });
}

export async function exportDocx(
  equipments: Equipment[],
  setores: Setor[],
  areas: Area[],
  colunas: readonly ColunaInventario[],
  nome = "inventario",
) {
  const grupos = agrupar(equipments, setores, areas);

  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: "Inventário de Equipamentos", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Emitido em ${formatarDataHoraBr(new Date())} · ${contagem(equipments, setores, areas)}`,
          color: "777777",
          size: 18,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
  ];

  grupos.forEach((area) => {
    children.push(new Paragraph({ text: area.nome, heading: HeadingLevel.HEADING_1 }));

    area.setores.forEach((setor) => {
      children.push(new Paragraph({ text: `${setor.nome} (${setor.itens.length})`, heading: HeadingLevel.HEADING_2 }));

      if (setor.itens.length === 0) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: "Nenhum equipamento neste setor.", italics: true, color: "999999", size: 18 })],
          }),
        );
        return;
      }

      const headerRow = new TableRow({ tableHeader: true, children: colunas.map((c) => docxCell(c.rotulo, { bold: true })) });
      const rows = setor.itens.map((eq) => new TableRow({ children: colunas.map((c) => docxCell(textoNoWord(c, eq))) }));

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 2, color: "CBD5E1" },
            bottom: { style: BorderStyle.SINGLE, size: 2, color: "CBD5E1" },
            left: { style: BorderStyle.SINGLE, size: 2, color: "CBD5E1" },
            right: { style: BorderStyle.SINGLE, size: 2, color: "CBD5E1" },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "E2E8F0" },
            insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "E2E8F0" },
          },
          rows: [headerRow, ...rows],
        }),
      );
      children.push(new Paragraph({ text: "" }));
    });
  });

  const doc = new Document({ sections: [{ properties: {}, children }] });
  const blob = await Packer.toBlob(doc);
  baixarBlob(blob, `${slug(nome)}.docx`);
}
