import { useState } from "react";

import { DataTablePagination } from "@/components/DataTablePagination";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import { ehCategoriaFornecedor, rotuloCurto } from "@shared/fornecedoresClassificacao";

const ORIGEM: Record<string, string> = { manual: "Tela", planilha: "Planilha", curadoria: "Curadoria" };

function valor(campo: string, v: string | null): string {
  if (v == null) return "—";
  if (campo === "genericoSimilar") return v === "SIM" ? "Sim" : "Não";
  return ehCategoriaFornecedor(v) ? rotuloCurto(v) : v;
}

function descreverCampo(campo: string): string {
  if (campo === "genericoSimilar") return "Genéricos e Similares";
  if (campo === "confirmacao") return "Confirmou";
  return "Categoria";
}

/**
 * Histórico de toda alteração de classificação, paginado no servidor. Com `alvo`+`chave` mostra só
 * um fornecedor (usado na modal); sem eles, tudo (aba Histórico).
 */
export default function HistoricoClassificacao({
  alvo,
  chave,
  compacto = false,
}: {
  alvo?: "fornecedor" | "produto";
  chave?: number;
  compacto?: boolean;
}) {
  const [page, setPage] = useState(1);
  const pageSize = compacto ? 10 : 50;
  const q = trpc.fornecedoresClassificacao.historico.useQuery({ alvo, chave, page, pageSize }, { placeholderData: (p) => p });

  if (q.isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: compacto ? 3 : 6 }, (_, i) => (
          <Skeleton key={i} className="h-7 w-full" />
        ))}
      </div>
    );
  }
  const linhas = q.data?.linhas ?? [];
  if (linhas.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma alteração registrada.</p>;

  return (
    <div className="space-y-2">
      <div className={cn(DATA_TABLE_SHELL, compacto ? "max-h-72" : "max-h-[65vh]")}>
        <table className={DATA_TABLE_EL}>
          <thead>
            <tr className={DATA_TABLE_HEAD_ROW}>
              {["Quando", "Quem", ...(compacto ? [] : ["O quê"]), "Campo", "De", "Para", "Origem"].map((t) => (
                <th key={t} className="sticky top-0 z-30 bg-slate-900 px-2 py-2 text-left text-xs font-medium text-white">
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={l.id} style={{ backgroundColor: i % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-xs tabular-nums">{formatarDataHoraBr(l.em)}</td>
                <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-xs">{l.usuario ?? "—"}</td>
                {!compacto && (
                  <td className="border-b border-slate-100 px-2 py-1.5 text-xs">
                    <p className="max-w-[320px] truncate" title={l.nome ?? ""}>
                      <span className="text-slate-500">{l.alvo === "fornecedor" ? "Fornecedor" : "Produto"} {l.chave} · </span>
                      {l.nome ?? ""}
                    </p>
                  </td>
                )}
                <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-xs">{descreverCampo(l.campo)}</td>
                <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-xs text-slate-500">{valor(l.campo, l.antes)}</td>
                <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-xs font-medium">{valor(l.campo, l.depois)}</td>
                <td className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-xs" title={l.arquivo ?? ""}>
                  {ORIGEM[l.origem] ?? l.origem}
                  {l.arquivo ? <span className="text-slate-400"> · {l.arquivo}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DataTablePagination page={page} pageSize={pageSize} total={q.data?.total ?? 0} onPageChange={setPage} itemLabel="alterações" />
    </div>
  );
}
