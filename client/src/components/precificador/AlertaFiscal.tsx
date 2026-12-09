import { useState } from "react";
import { AlertTriangle, Download } from "lucide-react";
import * as XLSX from "xlsx";

import { contar, plural } from "@/lib/plural";
import { hojeSP } from "@shared/datas";
import { Button } from "@/components/ui/button";
import {
  COLUNAS_PLANILHA_FISCAL,
  linhaPlanilhaFiscal,
  pendenciasFiscais,
  resumoFiscal,
  type ItemFiscal,
} from "@shared/precificadorFiscal";

/**
 * **Pendências fiscais da seleção** — a faixa acima da tabela de itens.
 *
 * Existe pelo mesmo motivo do resumo da importação por planilha: sem ela, o produto que não pode ser
 * precificado entra na tabela com "—" em custo e MC%, e nada na tela diz por quê. O operador fecha o
 * preço achando que precificou a seleção inteira. Medido em set/2026: **208 produtos em SC (4,5%) e
 * 287 no RS (6,2%)** caem nesse caso.
 *
 * ⚠️ **Não é o mesmo componente do `ResumoImportacao`, de propósito.** Aquele é sobre o ARQUIVO (só
 * aparece na importação, e some quando o operador fecha); este é sobre os PRODUTOS, então vale nos
 * três caminhos de escolha — por fornecedor, por nome e por planilha. Juntá-los faria o alerta
 * desaparecer justamente na escolha por categoria, que é o caminho mais usado.
 *
 * A planilha que ele gera **não volta pelo mesmo caminho** (diferente da de "não encontrados"): é um
 * pedido a outro setor. Por isso carrega contexto — estado, pendência e ação necessária —, para
 * chegar ao fiscal já dizendo o que fazer.
 */

export interface AlertaFiscalProps {
  /** Itens da seleção, como estão na tela. */
  itens: readonly (ItemFiscal & { codigoBarra?: string | null; fornecedor?: string | null })[];
  /** Região do registro — a pendência é POR ESTADO, e é o que o fiscal precisa saber. */
  uf: string;
}

export default function AlertaFiscal({ itens, uf }: AlertaFiscalProps) {
  const [baixando, setBaixando] = useState(false);

  const pendentes = pendenciasFiscais(itens);
  if (pendentes.length === 0) return null;
  const resumo = resumoFiscal(pendentes);

  /**
   * Gera a planilha **no navegador**: os dados já estão na tela, e uma ida ao servidor só para
   * montar oito colunas seria round-trip à toa — a mesma escolha da planilha de não encontrados.
   *
   * O EAN sai como TEXTO: como número, o Excel reescreve "07891…" sem o zero e o arquivo deixa de
   * servir para o fiscal localizar o produto.
   */
  function baixar() {
    setBaixando(true);
    try {
      const aoa: (string | number)[][] = [
        [...COLUNAS_PLANILHA_FISCAL],
        ...pendentes.map((p) => linhaPlanilhaFiscal(p, uf)),
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = [
        { wch: 10 }, { wch: 44 }, { wch: 16 }, { wch: 26 },
        { wch: 12 }, { wch: 8 }, { wch: 32 }, { wch: 52 },
      ];
      ws["!autofilter"] = {
        ref: XLSX.utils.encode_range({
          s: { c: 0, r: 0 },
          e: { c: COLUNAS_PLANILHA_FISCAL.length - 1, r: aoa.length - 1 },
        }),
      };
      /* Coluna do EAN como texto (índice 2 em `COLUNAS_PLANILHA_FISCAL`). */
      for (let r = 1; r < aoa.length; r++) {
        const ref = XLSX.utils.encode_cell({ c: 2, r });
        if (ws[ref]) {
          ws[ref]!.t = "s";
          ws[ref]!.z = "@";
        }
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Pendências fiscais");
      XLSX.writeFile(
        wb,
        `pendencias-fiscais-${uf.toLowerCase()}-${hojeSP()}.xlsx`,
      );
    } finally {
      setBaixando(false);
    }
  }

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-950/40 sm:p-4">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm">
            <strong>
              {contar(resumo.total, "produto sem regra tributária", "produtos sem regra tributária")}
            </strong>{" "}
            em {uf} — {plural(resumo.total, "ele fica", "eles ficam")} sem custo e sem MC%, e{" "}
            {plural(resumo.total, "não pode", "não podem")} ser {plural(resumo.total, "precificado", "precificados")}.
          </p>

          <ul className="space-y-1 text-sm">
            {resumo.semClassificacao > 0 && (
              <li>
                <strong>{contar(resumo.semClassificacao, "produto", "produtos")}</strong> sem
                classificação tributária no cadastro.
              </li>
            )}
            {resumo.semRegra > 0 && (
              <li>
                <strong>{contar(resumo.semRegra, "produto", "produtos")}</strong> com classificação
                sem regra cadastrada para {uf} —{" "}
                {/* A contagem de CLASSES é o que dimensiona o pedido: "278 produtos" assusta,
                    "4 classificações" é o trabalho real. Medido: uma classe resolvida derruba
                    centenas de linhas de uma vez. */}
                {contar(resumo.classes.length, "classificação", "classificações")} ({resumo.classes.join(", ")}).
              </li>
            )}
          </ul>

          <p className="text-sm">
            Baixe a planilha e <strong>encaminhe ao setor fiscal</strong> para cadastrar o que falta.
            Depois da correção, use <strong>Atualizar</strong> no topo do painel para buscar os dados
            de novo.
          </p>

          <Button variant="outline" size="sm" onClick={baixar} disabled={baixando}>
            <Download className="mr-1.5 h-4 w-4" />
            Baixar planilha para o fiscal
          </Button>
        </div>
      </div>
    </div>
  );
}
