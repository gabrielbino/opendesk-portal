import { useState } from "react";
import { Download, FileSpreadsheet, PackageSearch, Search, Tag, Upload } from "lucide-react";
import { toast } from "sonner";
import * as XLSX from "xlsx";

import { contar, plural } from "@/lib/plural";
import { cn, formatNumber } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import SearchCombobox from "@/components/SearchCombobox";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL, LINHA_MARCADA_FILETE, LINHA_MARCADA_FUNDO } from "@/components/dataTable";
import { semSelecaoDeTexto, useRangeSelection } from "@/hooks/useRangeSelection";
import {
  categoriaProduto,
  type CategoriaProduto,
  type CategoriaProdutoId,
  type ValorCategoria,
} from "@shared/precificador";
import {
  COLUNAS_PLANILHA,
  MAX_LINHAS_PLANILHA,
  lerPlanilhaEans,
  type LinhaPlanilha,
} from "@shared/precificadorImportacao";

/**
 * Etapa 6, **sub-fluxo de escolha dos produtos** — duas perguntas antes da tabela:
 *
 *  1. **por onde escolher** (categoria: fornecedor, nome do produto, sub-linha);
 *  2. **quais valores** daquela categoria entram (checkbox, com Shift+clique e "todos").
 *
 * Confirmado, quem monta a tabela é a página: os itens ligados aos valores escolhidos vêm do
 * servidor (o filtro NÃO roda no navegador — o catálogo pode ter milhares de linhas).
 *
 * As categorias vêm de `CATEGORIAS_PRODUTO`/`CATEGORIAS_POR_TIPO` (shared): categoria nova é uma
 * linha lá, e esta tela acompanha sozinha — inclusive o rótulo da coluna e a pergunta.
 *
 * A lista de valores segue o padrão de tabela dos painéis de estoque (shell arredondado, cabeçalho
 * escuro sticky, zebra) e a seleção usa o `useRangeSelection` do projeto.
 */

export interface SelecaoProdutosProps {
  /** Categorias que a aplicação atual oferece (`categoriasDe(tipo)`). */
  categorias: CategoriaProduto[];
  categoria: CategoriaProdutoId | null;
  onCategoria: (id: CategoriaProdutoId | null) => void;
  /** Valores distintos da categoria, já filtrados e limitados pelo servidor. */
  valores: ValorCategoria[];
  /** Quantos existem no total do filtro (pode ser maior que `valores.length`). */
  total: number;
  loading?: boolean;
  /** Texto digitado na busca dos valores (controlado pela página, que consulta o servidor). */
  busca: string;
  onBusca: (termo: string) => void;
  onConfirmar: (valores: string[]) => void;
  confirmando?: boolean;
  /**
   * Caminho alternativo de entrada: a planilha decide quais produtos entram e por qual preço.
   * A leitura do arquivo acontece aqui; quem casa com o catálogo é o servidor.
   */
  onImportar: (linhas: LinhaPlanilha[], nomeArquivo: string) => void;
  importando?: boolean;
}

/** Arquivo lido e pronto para importar (o operador ainda confirma). */
interface ArquivoLido {
  nome: string;
  linhas: LinhaPlanilha[];
  semEan: number;
}

export default function SelecaoProdutos({
  categorias,
  categoria,
  onCategoria,
  valores,
  total,
  loading,
  busca,
  onBusca,
  onConfirmar,
  confirmando,
  onImportar,
  importando,
}: SelecaoProdutosProps) {
  /* Ids na ORDEM EXIBIDA — é o que o Shift+clique usa para montar o intervalo. */
  const sel = useRangeSelection(valores.map((v) => v.valor));
  const meta = categoria ? categoriaProduto(categoria) : null;
  const [arquivo, setArquivo] = useState<ArquivoLido | null>(null);

  /**
   * Lê o `.xlsx` **no navegador**: a regra de leitura é compartilhada (`lerPlanilhaEans`), então o
   * operador vê "N linhas lidas" — ou o erro de cabeçalho — na hora, sem esperar ida à rede, e o
   * que sobe depois é um payload tipado em vez da matriz crua do Excel.
   */
  async function lerArquivo(file: File | undefined | null) {
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]!];
      /* `raw: true` é obrigatório: com o valor já formatado pela célula, um EAN numérico chega como
         "7,89123E+12" e o código de barras morre antes de qualquer normalização. */
      const matriz = XLSX.utils.sheet_to_json<unknown[]>(ws!, {
        header: 1,
        blankrows: false,
        raw: true,
      });
      const { linhas, semEan, erro } = lerPlanilhaEans(matriz);
      if (erro) {
        setArquivo(null);
        return toast.error(erro);
      }
      if (linhas.length === 0) {
        setArquivo(null);
        return toast.error("A planilha não tem nenhuma linha com EAN.");
      }
      if (linhas.length > MAX_LINHAS_PLANILHA) {
        setArquivo(null);
        return toast.error(
          `A planilha tem ${formatNumber(linhas.length)} linhas — o limite é ${formatNumber(MAX_LINHAS_PLANILHA)}.`,
        );
      }
      setArquivo({ nome: file.name, linhas, semEan });
    } catch {
      toast.error("Não consegui ler a planilha. Use .xlsx ou .csv.");
    }
  }

  /**
   * Modelo com as duas colunas — o EAN vai como TEXTO, senão o Excel come o zero à esquerda.
   *
   * ⚠️ Os nomes saem de `COLUNAS_PLANILHA`, o mesmo registro que o leitor exige e que a tela
   * promete. Escritos à mão, as três pontas já tinham divergido — modelo com "Liquido", tela com
   * "Líquido" —, inofensivo só porque a comparação ignora acento.
   */
  function baixarModelo() {
    const ws = XLSX.utils.aoa_to_sheet([
      [COLUNAS_PLANILHA.ean, COLUNAS_PLANILHA.preco],
      ["7891234567895", 12.99],
    ]);
    ws["!cols"] = [{ wch: 18 }, { wch: 20 }];
    if (ws.A2) {
      ws.A2.t = "s";
      ws.A2.z = "@";
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Preços");
    XLSX.writeFile(wb, "modelo-precos.xlsx");
  }

  const itensSelecionados = valores
    .filter((v) => sel.isSelected(v.valor))
    .reduce((s, v) => s + v.qtdItens, 0);

  /* ─── Sub-etapa 1: por onde escolher ─────────────────────────────────────────────────────── */
  if (!meta) {
    return (
      <div className="mx-auto max-w-2xl space-y-3">
        <SearchCombobox<CategoriaProdutoId>
          options={categorias.map((c) => ({ value: c.id, label: c.rotulo, detalhe: c.ajuda }))}
          value={null}
          onChange={onCategoria}
          icon={<Tag className="h-4 w-4 shrink-0 text-muted-foreground" />}
          placeholder="Escolha por onde selecionar os produtos…"
          searchPlaceholder="Fornecedor, nome do produto, sub-linha…"
          emptyLabel="Nenhuma categoria disponível."
        />
        <p className="text-xs text-muted-foreground">
          Na próxima tela você marca quais entram — e a tabela recebe os produtos ligados a eles.
        </p>

        {/* ─── Caminho alternativo: a planilha decide os produtos E o preço ───────────────────
            Fica abaixo da escolha por categoria, separado, porque é a exceção: quem já tem a lista
            de preços fechada não passa por fornecedor/sub-linha. */}
        <div className="flex items-center gap-3 pt-1">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs uppercase tracking-wide text-muted-foreground">ou</span>
          <span className="h-px flex-1 bg-border" />
        </div>

        <div className="space-y-2 rounded-lg border border-dashed border-border p-3 sm:p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-sm hover:bg-accent/40">
              <Upload className="h-4 w-4 text-muted-foreground" />
              {arquivo ? "Trocar planilha" : "Importar planilha de preços"}
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  void lerArquivo(e.target.files?.[0]);
                  /* Zera o input: sem isto, escolher o MESMO arquivo de novo (depois de corrigi-lo)
                     não dispara `onChange` e a tela parece travada. */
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
            >
              <Download className="mr-1 h-4 w-4" /> Baixar modelo
            </Button>
          </div>

          {arquivo ? (
            <div className="space-y-2">
              <p className="inline-flex items-center gap-1.5 text-xs text-emerald-600">
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 truncate">{arquivo.nome}</span>
                <span className="shrink-0">· {contar(arquivo.linhas.length, "linha", "linhas")}</span>
              </p>
              {arquivo.semEan > 0 && (
                <p className="text-xs text-amber-600">
                  {contar(arquivo.semEan, "linha ignorada", "linhas ignoradas")} por não ter EAN.
                </p>
              )}
              <Button
                onClick={() => onImportar(arquivo.linhas, arquivo.nome)}
                disabled={importando}
                className="w-full sm:w-auto"
              >
                {importando
                  ? "Buscando produtos…"
                  : `Importar ${contar(arquivo.linhas.length, "produto", "produtos")}`}
              </Button>
              {/* A consulta de custo leva ~18s com quatro mil produtos (medido): sem esta linha, a
                  espera parece travamento e o operador clica de novo. */}
              {importando && (
                <p className="text-xs text-muted-foreground">
                  Buscando custo e impostos de cada produto — pode levar alguns segundos.
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {/* Nomes de `COLUNAS_PLANILHA`: a tela promete o mesmo cabeçalho que o leitor exige e
                  que o modelo entrega — três textos, um registro. */}
              Exatamente duas colunas:{" "}
              <strong className="text-foreground">{COLUNAS_PLANILHA.ean}</strong> e{" "}
              <strong className="text-foreground">{COLUNAS_PLANILHA.preco}</strong>. Os produtos
              entram com o preço da planilha. .xlsx ou .csv.
            </p>
          )}
        </div>
      </div>
    );
  }

  /* ─── Sub-etapa 2: quais valores daquela categoria ───────────────────────────────────────── */
  return (
    <div className="space-y-3">
      {/* Cabeçalho do sub-fluxo: o que está sendo escolhido + como trocar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 text-sm text-muted-foreground">
          Escolhendo por <strong className="text-foreground">{meta.rotulo}</strong>
        </p>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            sel.clear();
            onBusca("");
            onCategoria(null);
          }}
          className="w-full sm:w-auto"
        >
          Trocar categoria
        </Button>
      </div>

      {/* Busca no servidor: a categoria "Nome do produto" tem uma linha por SKU */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={busca}
          onChange={(e) => onBusca(e.target.value)}
          placeholder={
            meta.porProduto
              ? `Buscar ${meta.coluna.toLowerCase()} por nome ou código…`
              : `Buscar ${meta.coluna.toLowerCase()}…`
          }
          className="h-11 pl-9 sm:h-10"
          aria-label={`Buscar ${meta.coluna}`}
        />
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : valores.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
          <PackageSearch className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {busca ? "Nada encontrado para essa busca." : "O catálogo não trouxe valores."}
          </p>
        </div>
      ) : (
        <>
          <div className={cn(DATA_TABLE_SHELL, "max-h-[50vh]")}>
            <table className={DATA_TABLE_EL}>
              <thead>
                <tr className={DATA_TABLE_HEAD_ROW}>
                  <th className="sticky left-0 top-0 z-[60] w-10 bg-slate-900 px-3 py-2">
                    {/* Checkbox com pointer-events-none: o clique é do wrapper, que é quem
                        consegue ler o Shift (o onCheckedChange não expõe o evento). */}
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label="Selecionar todos"
                      onClick={sel.toggleAll}
                      onKeyDown={(e) => e.key === "Enter" && sel.toggleAll()}
                      className="flex cursor-pointer items-center"
                    >
                      <Checkbox
                        checked={sel.todasSelecionadas}
                        data-state={sel.algumaSelecionada ? "indeterminate" : undefined}
                        className="pointer-events-none border-slate-400 data-[state=checked]:border-teal-500 data-[state=checked]:bg-teal-500"
                      />
                    </span>
                  </th>
                  <th className="sticky top-0 z-30 bg-slate-900 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-white">
                    {meta.coluna}
                  </th>
                  {/* Numa categoria em que cada linha é um produto, "Itens" seria sempre 1 — ali
                      o que ajuda a decidir é o estoque. */}
                  <th className="sticky top-0 z-30 bg-slate-900 px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-white">
                    {meta.porProduto ? "Estoque" : "Itens"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {valores.map((v, idx) => {
                  const marcado = sel.isSelected(v.valor);
                  const fundo = idx % 2 ? "#f8fafc" : "#ffffff";
                  return (
                    <tr
                      key={v.valor}
                      onMouseDown={semSelecaoDeTexto}
                      onClick={(e) => sel.toggle(v.valor, e.shiftKey)}
                      className="cursor-pointer"
                      style={{ background: marcado ? LINHA_MARCADA_FUNDO : fundo }}
                    >
                      <td
                        className="sticky left-0 z-[25] px-3 py-2"
                        style={{ background: marcado ? LINHA_MARCADA_FUNDO : fundo, boxShadow: marcado ? LINHA_MARCADA_FILETE : undefined }}
                      >
                        <Checkbox checked={marcado} className="pointer-events-none" />
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className="block max-w-[520px] truncate text-sm text-slate-900"
                          title={v.valor}
                        >
                          {v.valor}
                        </span>
                        {/* Código só nas categorias que identificam um produto — é por ele que o
                            operador confere se pegou o item certo. */}
                        {v.codigos?.length === 1 && (
                          <span className="text-xs tabular-nums text-slate-500">{v.codigos[0]}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-sm tabular-nums text-slate-700">
                        {meta.porProduto
                          ? v.qtEstoque == null
                            ? "—"
                            : formatNumber(v.qtEstoque)
                          : v.qtdItens}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-muted-foreground">
            {total > valores.length
              ? `Mostrando ${valores.length} de ${total} — refine a busca para ver o resto.`
              : `${valores.length} ${plural(valores.length, meta.coluna, meta.colunaPlural).toLowerCase()}`}
            {" · "}Shift+clique seleciona um intervalo
          </p>
        </>
      )}

      {/* Ação: confirma e a tabela recebe os itens */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {sel.selectedCount === 0
            ? "Nenhum selecionado."
            : `${contar(sel.selectedCount, "selecionado", "selecionados")}` +
              ` · ${contar(itensSelecionados, "produto", "produtos")}`}
        </p>
        <Button
          disabled={sel.selectedCount === 0 || confirmando}
          onClick={() => onConfirmar(Array.from(sel.selecionados))}
          className="w-full sm:w-auto"
        >
          {confirmando ? "Carregando…" : "Confirmar seleção"}
        </Button>
      </div>
    </div>
  );
}
