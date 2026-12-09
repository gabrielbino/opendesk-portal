import { useEffect, useState } from "react";
import { FileSpreadsheet, FileText, FileType, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogRodape, DialogTitle } from "@/components/ui/dialog";
import SegmentedTabs from "@/components/SegmentedTabs";
import { contar } from "@/lib/plural";
import {
  COLUNAS_INVENTARIO,
  COLUNAS_INVENTARIO_PADRAO,
  colunasEscolhidas,
} from "@shared/inventarioRelatorio";
import type { Area, Equipment, Setor } from "@shared/inventarioMapa";
import { exportDocx, exportExcel, exportPdf } from "../lib/reportExport";

export type FormatoRelatorio = "pdf" | "excel" | "docx";

/** A escolha de colunas fica no navegador de quem exporta — é preferência de leitura, não dado. */
const CHAVE_COLUNAS = "inventario:relatorio:colunas";

function lerColunasSalvas(): string[] {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_COLUNAS) ?? "null");
    if (Array.isArray(salvo)) return colunasEscolhidas(salvo).map((c) => c.key);
  } catch {
    /* sem armazenamento: vale o padrão */
  }
  return [...COLUNAS_INVENTARIO_PADRAO];
}

const FORMATOS = [
  { value: "pdf", label: "PDF", icon: <FileText size={14} className="text-red-500" /> },
  { value: "excel", label: "Excel", icon: <FileSpreadsheet size={14} className="text-emerald-500" /> },
  { value: "docx", label: "Word", icon: <FileType size={14} className="text-indigo-500" /> },
];

/**
 * Antes de exportar, o operador escolhe o formato e as COLUNAS do relatório — valem igual nos três
 * formatos e ficam lembradas para a próxima vez. Área e Setor não entram na lista: o PDF e o Word
 * agrupam por eles e o Excel os traz sempre (ver `shared/inventarioRelatorio.ts`).
 */
export function ExportarRelatorioDialog(props: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  formatoInicial: FormatoRelatorio;
  equipments: Equipment[];
  setores: Setor[];
  areas: Area[];
  nome: string;
}) {
  const [formato, setFormato] = useState<FormatoRelatorio>(props.formatoInicial);
  const [marcadas, setMarcadas] = useState<string[]>(lerColunasSalvas);
  const [gerando, setGerando] = useState(false);

  useEffect(() => {
    if (props.open) {
      setFormato(props.formatoInicial);
      setMarcadas(lerColunasSalvas());
    }
  }, [props.open, props.formatoInicial]);

  const alternar = (key: string) =>
    setMarcadas((atual) => (atual.includes(key) ? atual.filter((k) => k !== key) : [...atual, key]));

  const exportar = async () => {
    const colunas = colunasEscolhidas(marcadas);
    try {
      localStorage.setItem(CHAVE_COLUNAS, JSON.stringify(colunas.map((c) => c.key)));
    } catch {
      /* sem armazenamento: exporta do mesmo jeito */
    }
    setGerando(true);
    try {
      if (formato === "pdf") await exportPdf(props.equipments, props.setores, props.areas, colunas, props.nome);
      else if (formato === "excel") exportExcel(props.equipments, props.setores, props.areas, colunas, props.nome);
      else await exportDocx(props.equipments, props.setores, props.areas, colunas, props.nome);
      props.onOpenChange(false);
    } catch (e) {
      console.error(e);
      toast.error("Não foi possível gerar o relatório.");
    } finally {
      setGerando(false);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={(v) => !gerando && props.onOpenChange(v)}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-xl">
        <div className="shrink-0 border-b px-4 py-4 pr-10 sm:px-6 sm:pr-12">
          <DialogTitle className="text-base font-semibold sm:text-lg">Exportar relatório</DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            Inventário agrupado por área e setor. Escolha o formato e as colunas — a escolha fica salva para a
            próxima vez.
          </DialogDescription>
        </div>
        <DialogCorpo className="space-y-5 py-5">
          <SegmentedTabs value={formato} onValueChange={(v) => setFormato(v as FormatoRelatorio)} options={FORMATOS} />

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                Colunas <span className="font-normal text-muted-foreground">· {contar(marcadas.length, "marcada", "marcadas")}</span>
              </p>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setMarcadas(COLUNAS_INVENTARIO.map((c) => c.key))}>
                  Todas
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setMarcadas([...COLUNAS_INVENTARIO_PADRAO])}>
                  Padrão
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
              {COLUNAS_INVENTARIO.map((c) => (
                <label
                  key={c.key}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60"
                >
                  <Checkbox checked={marcadas.includes(c.key)} onCheckedChange={() => alternar(c.key)} />
                  <span className="truncate">{c.rotulo}</span>
                </label>
              ))}
            </div>
            {formato === "pdf" && (
              <p className="text-xs text-muted-foreground">
                No PDF cada equipamento ocupa uma linha: quanto mais colunas, menor a letra.
              </p>
            )}
          </div>
        </DialogCorpo>
        <DialogRodape className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => props.onOpenChange(false)} disabled={gerando}>
            Cancelar
          </Button>
          <Button onClick={exportar} disabled={gerando || marcadas.length === 0}>
            {gerando && <Loader2 size={15} className="mr-1.5 animate-spin" />}
            Exportar
          </Button>
        </DialogRodape>
      </DialogContent>
    </Dialog>
  );
}
