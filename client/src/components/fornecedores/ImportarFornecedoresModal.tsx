import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, Download, FileSpreadsheet, Loader2, TriangleAlert, Upload } from "lucide-react";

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
import { baixarBase64 } from "@/lib/baixarArquivo";
import { contar } from "@/lib/plural";
import { trpc } from "@/lib/trpc";
import {
  compararImportacao,
  lerPlanilhaFornecedores,
  type CategoriaFornecedor,
  type LeituraPlanilha,
} from "@shared/fornecedoresClassificacao";
import { CategoriaTag, type FornecedorLinha } from "./pecas";

/** Quantas linhas cada lista da prévia mostra antes do "e mais N". */
const MOSTRAR = 12;

/**
 * **Importar a planilha** de categorias por fornecedor. A leitura acontece no navegador (regras de
 * `shared/fornecedoresClassificacao.ts`) e mostra a PRÉVIA — o que muda, de quê para quê, o que foi
 * recusado e por quê — antes de gravar. O servidor refaz a comparação ao gravar.
 */
export default function ImportarFornecedoresModal({
  open,
  onOpenChange,
  fornecedores,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  fornecedores: readonly FornecedorLinha[];
}) {
  const utils = trpc.useUtils();
  const [lido, setLido] = useState<{ nome: string; leitura: LeituraPlanilha } | null>(null);
  const importar = trpc.fornecedoresClassificacao.importar.useMutation();
  const modelo = trpc.fornecedoresClassificacao.modeloXlsx.useMutation();

  const porCodigo = useMemo(() => new Map(fornecedores.map((f) => [f.codFabricante, f])), [fornecedores]);
  const comparacao = useMemo(() => {
    if (!lido) return null;
    const atuais = new Map<number, CategoriaFornecedor>();
    for (const f of fornecedores) if (f.categoria) atuais.set(f.codFabricante, f.categoria);
    return compararImportacao(lido.leitura.linhas, atuais, new Set(porCodigo.keys()));
  }, [lido, fornecedores, porCodigo]);

  function fechar(v: boolean) {
    if (!v) setLido(null);
    onOpenChange(v);
  }

  async function lerArquivo(file: File | undefined | null) {
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      /* O modelo tem a aba "Fornecedores" e a de ajuda; planilha feita à mão costuma ter uma só. */
      const nomeAba = wb.SheetNames.find((n) => n.trim().toLowerCase() === "fornecedores") ?? wb.SheetNames[0]!;
      const matriz = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nomeAba]!, { header: 1, blankrows: false, raw: true });
      const leitura = lerPlanilhaFornecedores(matriz);
      if (leitura.erro) return toast.error(leitura.erro);
      setLido({ nome: file.name, leitura });
    } catch {
      toast.error("Não consegui ler a planilha. Use .xlsx ou .csv.");
    }
  }

  async function baixarModelo() {
    try {
      const r = await modelo.mutateAsync();
      baixarBase64(r.base64, r.filename);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao gerar o modelo.");
    }
  }

  async function gravar() {
    if (!lido || !comparacao) return;
    const itens = comparacao.alterar.map((a) => ({ codFabricante: a.codFabricante, categoria: a.para }));
    try {
      const r = await importar.mutateAsync({ arquivo: lido.nome, itens });
      toast.success(`${contar(r.alterados, "fornecedor atualizado", "fornecedores atualizados")}.`);
      await utils.fornecedoresClassificacao.painel.invalidate();
      utils.fornecedoresClassificacao.historico.invalidate();
      fechar(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao importar.");
    }
  }

  const l = lido?.leitura;
  const c = comparacao;
  const nome = (cod: number) => porCodigo.get(cod)?.fabricante ?? `Código ${cod}`;

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-xl">
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="text-base">Importar planilha de fornecedores</DialogTitle>
          <DialogDescription className="text-xs">
            Categoria por código de fabricante. Você confere o que muda antes de gravar.
          </DialogDescription>
        </DialogHeader>

        <DialogCorpo className="space-y-4">
          <div className="space-y-2 text-xs text-muted-foreground sm:text-sm">
            <p>
              O portal lê as colunas <strong className="text-foreground">Código</strong> e{" "}
              <strong className="text-foreground">Categoria</strong>; Fabricante e Fornecedor estão no modelo só para você
              se achar. Categoria em branco <strong className="text-foreground">não apaga</strong> a atual.
            </p>
            <p>O modelo vem preenchido com o cadastro de hoje e traz uma aba com as categorias aceitas.</p>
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
                  e.target.value = "";
                }}
              />
            </label>
            <Button type="button" variant="ghost" size="sm" onClick={baixarModelo} className="text-muted-foreground" disabled={modelo.isPending}>
              {modelo.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Download className="mr-1 h-4 w-4" />}
              Baixar modelo
            </Button>
          </div>

          {lido && l && c && (
            <div className="space-y-3 border-t pt-4">
              <p className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{lido.nome}</span>
                <span className="shrink-0">
                  · {contar(l.linhas.length, "linha com categoria", "linhas com categoria")}
                  {c.iguais > 0 && ` · ${contar(c.iguais, "já igual", "já iguais")}`}
                  {l.emBranco > 0 && ` · ${contar(l.emBranco, "em branco", "em branco")}`}
                </span>
              </p>

              <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {c.alterar.length > 0
                  ? `${contar(c.alterar.length, "fornecedor muda", "fornecedores mudam")} de categoria`
                  : "Nada muda: a planilha bate com o cadastro"}
              </p>
              {c.alterar.length > 0 && (
                <ul className="space-y-1">
                  {c.alterar.slice(0, MOSTRAR).map((a) => (
                    <li key={a.codFabricante} className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                      <span className="min-w-0 truncate font-medium">{nome(a.codFabricante)}</span>
                      <CategoriaTag categoria={a.de} />
                      <ArrowRight className="h-3 w-3 text-muted-foreground" />
                      <CategoriaTag categoria={a.para} />
                    </li>
                  ))}
                  {c.alterar.length > MOSTRAR && (
                    <li className="text-[11px] text-muted-foreground">e mais {c.alterar.length - MOSTRAR}</li>
                  )}
                </ul>
              )}

              {c.desconhecidos.length > 0 && (
                <Problemas
                  titulo={`${contar(c.desconhecidos.length, "código não é", "códigos não são")} de fabricante com produto ativo — ignorados`}
                  itens={c.desconhecidos.map((cod) => `Código ${cod}`)}
                />
              )}
              {l.rejeitadas.length > 0 && (
                <Problemas
                  titulo={`${contar(l.rejeitadas.length, "linha recusada", "linhas recusadas")}`}
                  itens={l.rejeitadas.map((r) => `Linha ${r.linha}: ${r.texto} — ${r.motivo}`)}
                />
              )}
            </div>
          )}
        </DialogCorpo>

        <DialogRodape className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => fechar(false)}>
            Cancelar
          </Button>
          <Button type="button" disabled={!c || c.alterar.length === 0 || importar.isPending} onClick={gravar}>
            {importar.isPending
              ? "Gravando…"
              : c && c.alterar.length > 0
                ? `Gravar ${contar(c.alterar.length, "alteração", "alterações")}`
                : "Gravar"}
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
        {itens.length > MOSTRAR && <li>e mais {itens.length - MOSTRAR}</li>}
      </ul>
    </div>
  );
}
