import { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, X } from "lucide-react";
import * as XLSX from "xlsx";

import { contar, plural } from "@/lib/plural";
import { Button } from "@/components/ui/button";
import { COLUNAS_PLANILHA, type LinhaPlanilha } from "@shared/precificadorImportacao";

/**
 * O que a importação por planilha produziu — a **crítica** que aparece acima da tabela.
 *
 * Existe porque a importação é a única entrada de produtos em que o operador **não vê o que ficou de
 * fora**: escolhendo por fornecedor, a lista é o que ele marcou; vindo de um arquivo, um EAN que a
 * base não conhece simplesmente não vira linha, e sem este aviso ele fecharia o preço achando que
 * precificou a planilha inteira.
 *
 * A planilha de retorno traz **só os não encontrados** (decisão do negócio, set/2026) — é o arquivo
 * que serve para investigar cadastro, e misturar o que deu certo faria o operador filtrar na mão.
 * Ela sai com as **mesmas duas colunas da importação**: assim o arquivo volta pelo mesmo caminho
 * depois que o cadastro for corrigido, sem ninguém ter de montar uma planilha nova.
 */
export interface ResumoImportacaoDados {
  /** Nome do arquivo que originou a lista. */
  arquivo: string;
  /** Produtos que entraram na tabela. */
  importados: number;
  /** Linhas cujo EAN a base não conhece. */
  naoEncontrados: LinhaPlanilha[];
  /** Linhas com EAN válido e preço inutilizável — o produto entrou com o preço sugerido. */
  semPreco: number;
  /** Produtos que a consulta de cálculo não devolveu (ficam sem custo, e a MC% indefinida). */
  semCusto: number;
}

export interface ResumoImportacaoProps {
  dados: ResumoImportacaoDados;
  onFechar: () => void;
}

export default function ResumoImportacao({ dados, onFechar }: ResumoImportacaoProps) {
  const [baixando, setBaixando] = useState(false);
  const { naoEncontrados, semPreco, semCusto, importados, arquivo } = dados;
  const temCritica = naoEncontrados.length > 0 || semPreco > 0 || semCusto > 0;

  /**
   * Gera a planilha **no navegador**: os dados já estão aqui (vieram na resposta da importação), e
   * uma ida ao servidor só para montar duas colunas seria round-trip à toa. O EAN sai como TEXTO —
   * como número, o Excel reescreve "07891..." sem o zero e o arquivo deixa de servir para conferir.
   *
   * 📌 Sai no **mesmo formato da importação**, então é um arquivo de ida e volta: corrigido o
   * cadastro, o operador sobe este mesmo arquivo em vez de garimpar as linhas na planilha original.
   */
  function baixarNaoEncontrados() {
    setBaixando(true);
    try {
      /* Só as DUAS colunas do formato de importação (set/2026): havia uma 3ª, "Linha da planilha",
         que tornava este arquivo irreimportável desde que a leitura passou a recusar coluna a mais.
         O número da linha era conveniência para achar o item no Excel original — e o EAN já faz
         isso. Sem ele, o operador corrige o cadastro e **sobe este mesmo arquivo de volta**. */
      const aoa: (string | number)[][] = [[COLUNAS_PLANILHA.ean, COLUNAS_PLANILHA.preco]];
      for (const l of naoEncontrados) aoa.push([l.eanOriginal, l.precoOriginal]);
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = [{ wch: 18 }, { wch: 20 }];
      ws["!autofilter"] = {
        ref: XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: 1, r: aoa.length - 1 } }),
      };
      for (let r = 1; r < aoa.length; r++) {
        const ref = XLSX.utils.encode_cell({ c: 0, r });
        if (ws[ref]) {
          ws[ref]!.t = "s";
          ws[ref]!.z = "@";
        }
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Não encontrados");
      XLSX.writeFile(wb, `nao-encontrados-${arquivo.replace(/\.[^.]+$/, "")}.xlsx`);
    } finally {
      setBaixando(false);
    }
  }

  return (
    <div
      className={
        temCritica
          ? "rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-950/40 sm:p-4"
          : "rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/40 sm:p-4"
      }
    >
      <div className="flex items-start gap-2">
        {temCritica ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        ) : (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}

        <div className="min-w-0 flex-1 space-y-2">
          <p className="flex flex-wrap items-center gap-x-1.5 text-sm">
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <strong className="min-w-0 break-all">{arquivo}</strong>
            <span className="text-muted-foreground">
              · {contar(importados, "produto importado", "produtos importados")}
            </span>
          </p>

          {temCritica && (
            <ul className="space-y-1 text-sm">
              {naoEncontrados.length > 0 && (
                <li>
                  <strong>{contar(naoEncontrados.length, "EAN", "EANs")}</strong>{" "}
                  {plural(naoEncontrados.length, "não foi encontrado", "não foram encontrados")} na
                  base — {plural(naoEncontrados.length, "ficou", "ficaram")} de fora da tabela.
                </li>
              )}
              {semPreco > 0 && (
                <li>
                  <strong>{contar(semPreco, "linha", "linhas")}</strong> sem preço utilizável —{" "}
                  {plural(semPreco, "entrou", "entraram")} com o preço sugerido pela consulta.
                </li>
              )}
              {semCusto > 0 && (
                <li>
                  <strong>{contar(semCusto, "produto", "produtos")}</strong> sem custo na consulta —
                  a MC% {plural(semCusto, "dele", "deles")} fica indefinida.
                </li>
              )}
            </ul>
          )}

          {naoEncontrados.length > 0 && (
            <Button variant="outline" size="sm" onClick={baixarNaoEncontrados} disabled={baixando}>
              <Download className="mr-1.5 h-4 w-4" />
              Baixar os não encontrados
            </Button>
          )}
        </div>

        <button
          type="button"
          onClick={onFechar}
          aria-label="Fechar resumo da importação"
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
