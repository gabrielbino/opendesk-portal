import { useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { CheckCircle2, Download, FileSpreadsheet, TriangleAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogCorpo,
  DialogDescription,
  DialogHeader,
  DialogRodape,
  DialogTitle,
} from "@/components/ui/dialog";
import { contar } from "@/lib/plural";
import { hojeSP } from "@shared/datas";
import {
  COLUNAS_CUSTO,
  MAX_LINHAS_CUSTO,
  casarCustos,
  lerPlanilhaCustos,
  type CustosPorCodigo,
  type ProdutoComChave,
  type ResultadoCustos,
} from "@shared/importacaoCustos";

const int = new Intl.NumberFormat("pt-BR");
/** Quantas linhas problemáticas a modal lista antes de resumir em "e mais N". */
const MOSTRAR = 8;

/** Um produto da tela, com o que o modelo para download precisa. */
export interface ProdutoParaCusto extends ProdutoComChave {
  descricao: string;
  /** Custo em vigor — vai preenchido no modelo, para o operador só trocar os valores. */
  custo: number | null;
}

interface Lido {
  nome: string;
  linhas: number;
  resultado: ResultadoCustos;
}

/**
 * **Importar custos em lote** — modal compartilhada (Mapa de Compras e Formação de Preço).
 *
 * A planilha traz **Código do produto ou EAN** e **Custo**; o que casa com os produtos da tela vira
 * custo informado, o mesmo de editar à mão. **Nada é aplicado antes do operador conferir** o que
 * casou, o que não casou e por quê. A leitura acontece no navegador, com as regras de
 * `shared/importacaoCustos.ts`.
 *
 * O painel diz só o que é dele: quais produtos estão na tela (`produtos`), o que a importação
 * altera (`descricao`) e, se houver, quais produtos não aceitam custo (`aceita` + `motivoRecusa`).
 */
export default function ImportarCustosModal({
  open,
  onOpenChange,
  produtos,
  descricao,
  aceita,
  motivoRecusa,
  onAplicar,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Os produtos da tela (o recorte inteiro, não só as linhas visíveis pela busca ou página). */
  produtos: readonly ProdutoParaCusto[];
  /** Subtítulo: o que a importação muda neste painel. */
  descricao: string;
  /** Regra do painel para "este produto pode receber custo?" — ausente, todos podem. */
  aceita?: (codigo: number) => boolean;
  /** Por que um produto foi recusado — aparece no resumo das linhas recusadas. */
  motivoRecusa?: string;
  onAplicar: (custos: CustosPorCodigo) => void;
}) {
  const [lido, setLido] = useState<Lido | null>(null);

  function fechar(v: boolean) {
    if (!v) setLido(null);
    onOpenChange(v);
  }

  async function lerArquivo(file: File | undefined | null) {
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]!];
      /* `raw: true`: com o valor formatado, um EAN numérico chegaria como "7,89123E+12". */
      const matriz = XLSX.utils.sheet_to_json<unknown[]>(ws!, {
        header: 1,
        blankrows: false,
        raw: true,
      });
      const { linhas: lidas, erro } = lerPlanilhaCustos(matriz);
      if (erro) return toast.error(erro);
      if (lidas.length === 0) return toast.error("A planilha não tem nenhuma linha preenchida.");
      if (lidas.length > MAX_LINHAS_CUSTO) {
        return toast.error(
          `A planilha tem ${int.format(lidas.length)} linhas — o limite é ${int.format(MAX_LINHAS_CUSTO)}.`,
        );
      }
      setLido({
        nome: file.name,
        linhas: lidas.length,
        resultado: casarCustos(lidas, produtos, aceita),
      });
    } catch {
      toast.error("Não consegui ler a planilha. Use .xlsx ou .csv.");
    }
  }

  /**
   * Modelo já preenchido com os produtos da tela e o custo em vigor: o operador só troca a coluna
   * Custo. O código vai na 1ª coluna (sem o problema do zero à esquerda do EAN); a descrição é só
   * para ele se achar — colunas além das duas são ignoradas na leitura.
   */
  function baixarModelo() {
    const cab = [COLUNAS_CUSTO.chave, COLUNAS_CUSTO.custo, "Produto"];
    const dados = produtos.map((p) => [
      p.codigo,
      p.custo == null ? "" : Math.round(p.custo * 10_000) / 10_000,
      p.descricao,
    ]);
    const ws = XLSX.utils.aoa_to_sheet([cab, ...dados]);
    ws["!cols"] = [{ wch: 26 }, { wch: 12 }, { wch: 50 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Custos");
    XLSX.writeFile(wb, `modelo_custos_${hojeSP()}.xlsx`);
  }

  const r = lido?.resultado;

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-xl">
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="text-base">Importar custos</DialogTitle>
          <DialogDescription className="text-xs">{descricao}</DialogDescription>
        </DialogHeader>

        <DialogCorpo className="space-y-4">
          <div className="space-y-2 text-xs text-muted-foreground sm:text-sm">
            <p>
              A planilha precisa das colunas{" "}
              <strong className="text-foreground">{COLUNAS_CUSTO.chave}</strong> e{" "}
              <strong className="text-foreground">{COLUNAS_CUSTO.custo}</strong> (outras colunas são
              ignoradas). .xlsx ou .csv.
            </p>
            <p>O modelo já vem com os produtos da tela e o custo atual — é só trocar os valores.</p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border bg-background px-3 py-2 text-sm hover:bg-accent/40">
              <Upload className="h-4 w-4 text-muted-foreground" />
              {lido ? "Trocar planilha" : "Escolher planilha"}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  void lerArquivo(e.target.files?.[0]);
                  /* Sem zerar, escolher o MESMO arquivo de novo (depois de corrigi-lo) não dispara nada. */
                  e.target.value = "";
                }}
              />
            </label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={baixarModelo}
              className="text-muted-foreground"
              disabled={produtos.length === 0}
            >
              <Download className="mr-1 h-4 w-4" /> Baixar modelo
            </Button>
          </div>

          {lido && r && (
            <div className="space-y-3 border-t pt-4">
              <p className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{lido.nome}</span>
                <span className="shrink-0">· {contar(lido.linhas, "linha", "linhas")}</span>
              </p>
              <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {r.aplicados > 0
                  ? `${contar(r.aplicados, "produto recebe", "produtos recebem")} o custo da planilha`
                  : "Nenhum produto da tela casou com a planilha"}
              </p>
              {r.naoEncontradas.length > 0 && (
                <Problemas
                  titulo={`${contar(r.naoEncontradas.length, "linha não encontrada", "linhas não encontradas")} entre os produtos da tela (fora da seleção ou código errado)`}
                  itens={r.naoEncontradas.map(
                    (l) => `Linha ${l.linha}: ${l.chaveOriginal || "(vazio)"}`,
                  )}
                />
              )}
              {r.recusadas.length > 0 && (
                <Problemas
                  titulo={`${contar(r.recusadas.length, "linha recusada", "linhas recusadas")}${motivoRecusa ? ` — ${motivoRecusa}` : ""}`}
                  itens={r.recusadas.map((l) => `Linha ${l.linha}: ${l.chaveOriginal}`)}
                />
              )}
              {r.semCusto.length > 0 && (
                <Problemas
                  titulo={`${contar(r.semCusto.length, "linha sem custo válido", "linhas sem custo válido")} (vazio, texto ou zero) — o produto fica como está`}
                  itens={r.semCusto.map(
                    (l) => `Linha ${l.linha}: ${l.chaveOriginal} → "${l.custoOriginal || "vazio"}"`,
                  )}
                />
              )}
            </div>
          )}
        </DialogCorpo>

        <DialogRodape className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => fechar(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!r || r.aplicados === 0}
            onClick={() => {
              if (!r) return;
              onAplicar(r.custos);
              toast.success(`Custo atualizado em ${contar(r.aplicados, "produto", "produtos")}.`);
              fechar(false);
            }}
          >
            {r && r.aplicados > 0
              ? `Aplicar ${contar(r.aplicados, "custo", "custos")}`
              : "Aplicar"}
          </Button>
        </DialogRodape>
      </DialogContent>
    </Dialog>
  );
}

function Problemas({ titulo, itens }: { titulo: string; itens: string[] }) {
  return (
    <div className="space-y-1">
      <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {titulo}
      </p>
      <ul className="space-y-0.5 pl-5 text-[11px] text-muted-foreground">
        {itens.slice(0, MOSTRAR).map((t) => (
          <li key={t} className="truncate">
            {t}
          </li>
        ))}
        {itens.length > MOSTRAR && <li>e mais {int.format(itens.length - MOSTRAR)}</li>}
      </ul>
    </div>
  );
}
