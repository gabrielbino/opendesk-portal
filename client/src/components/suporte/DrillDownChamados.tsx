import { useEffect, useState } from "react";
import { ArrowUpRight, Inbox } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTablePagination } from "@/components/DataTablePagination";
import { trpc } from "@/lib/trpc";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { BASE_RECORTE_ROTULO, formatarDuracao, type Recorte } from "@shared/suporteIndicadores";
import { contarFiltrosAtivos, type IntervaloData } from "@shared/suporteFiltros";
import { DATA_TABLE_EL, DATA_TABLE_HEAD_ROW, DATA_TABLE_SHELL } from "@/components/dataTable";

const TAMANHO_PAGINA = 20;

const COR_PRIORIDADE: Record<string, string> = {
  Crítica: "text-red-600",
  Alta: "text-orange-600",
  Média: "text-amber-600",
  Baixa: "text-slate-500",
};

export interface DrillDownChamadosProps {
  /** `null` = fechado. */
  recorte: Recorte | null;
  /** A MESMA janela do painel — é o que faz a lista bater com o número clicado. */
  intervalo: IntervaloData;
  onClose: () => void;
}

/**
 * Drill-through: os chamados por trás de um número.
 *
 * O recorte carrega a **base** do KPI clicado (ver `BASES_RECORTE`) e os filtros
 * vigentes, então a lista sempre bate com o valor exibido — servidor e painel usam as mesmas
 * condições (ver `condicaoDaBase`/`condicoesFiltro`). O rodapé repete o recorte por escrito,
 * porque um número sem contexto é onde a confusão começa.
 *
 * Paginado no servidor: recorte largo em "todo o período" pode ter milhares de chamados.
 */
export default function DrillDownChamados({ recorte, intervalo, onClose }: DrillDownChamadosProps) {
  const [pagina, setPagina] = useState(1);

  /* Recorte novo volta para a 1ª página — senão abre na pág. 7 de uma lista que agora tem 2. */
  useEffect(() => {
    setPagina(1);
  }, [recorte?.base, recorte?.titulo, JSON.stringify(recorte?.filtros)]);

  const { data, isLoading } = trpc.suporteIndicadores.chamados.useQuery(
    {
      intervalo,
      filtros: recorte?.filtros ?? {},
      base: recorte?.base ?? "criados",
      pagina,
      tamanho: TAMANHO_PAGINA,
    },
    { enabled: recorte != null },
  );

  const qtdFiltros = contarFiltrosAtivos(recorte?.filtros ?? {});

  return (
    <Dialog open={recorte != null} onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent
        padded={false}
        className="flex max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
      >
        <DialogHeader className="shrink-0 border-b border-border px-4 py-3.5 pr-10 sm:px-5 sm:pr-12">
          <DialogTitle className="text-base">{recorte?.titulo ?? "Chamados"}</DialogTitle>
          <p className="text-xs text-muted-foreground">
            {recorte ? BASE_RECORTE_ROTULO[recorte.base] : ""}
            {qtdFiltros > 0 && ` · ${contar(qtdFiltros, "filtro aplicado", "filtros aplicados")}`}
            {data && ` · ${contar(data.total, "chamado", "chamados")}`}
          </p>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {isLoading ? (
            <div className="space-y-2">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="h-11 animate-pulse rounded-lg bg-muted/50" />
              ))}
            </div>
          ) : !data || data.itens.length === 0 ? (
            <div className="py-12 text-center">
              <Inbox size={30} className="mx-auto mb-3 text-muted-foreground/60" />
              <p className="text-sm text-muted-foreground">
                Nenhum chamado neste recorte.
              </p>
            </div>
          ) : (
            <>
              <div className={DATA_TABLE_SHELL}>
                <table className={DATA_TABLE_EL}>
                  <thead>
                    <tr className={DATA_TABLE_HEAD_ROW}>
                      <th className="px-3 py-2.5 text-left text-xs font-semibold">Chamado</th>
                      <th className="px-3 py-2.5 text-left text-xs font-semibold">Status</th>
                      <th className="px-3 py-2.5 text-left text-xs font-semibold">Atendente</th>
                      <th className="px-3 py-2.5 text-left text-xs font-semibold">Setor</th>
                      <th className="px-3 py-2.5 text-right text-xs font-semibold">
                        {recorte?.base === "resolvidos" ? "Resolução" : "Em aberto há"}
                      </th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.itens.map((c, i) => (
                      <tr
                        key={c.id}
                        className={cn("border-b border-border/60", i % 2 ? "bg-muted/20" : "bg-card")}
                      >
                        <td className="max-w-[22rem] px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                              {c.ticketId}
                            </span>
                            <span
                              className={cn(
                                "shrink-0 text-[11px] font-medium",
                                COR_PRIORIDADE[c.prioridade],
                              )}
                            >
                              {c.prioridade}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-sm text-foreground" title={c.titulo}>
                            {c.titulo}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">
                          {c.status}
                        </td>
                        <td className="max-w-[9rem] px-3 py-2.5">
                          <span
                            className="block truncate text-xs text-muted-foreground"
                            title={c.atendente ?? "Não atribuído"}
                          >
                            {c.atendente ?? <span className="italic">Não atribuído</span>}
                          </span>
                        </td>
                        <td className="max-w-[9rem] px-3 py-2.5">
                          <span
                            className="block truncate text-xs text-muted-foreground"
                            title={c.setor ?? "Sem setor"}
                          >
                            {c.setor ?? "—"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs tabular-nums text-muted-foreground">
                          {formatarDuracao(c.duracaoMs)}
                          <span className="ml-1.5 hidden text-muted-foreground/60 sm:inline">
                            {formatDistanceToNow(new Date(c.createdAt), {
                              addSuffix: true,
                              locale: ptBR,
                            })}
                          </span>
                        </td>
                        <td className="px-2 py-2.5">
                          {/* Link real (não onClick), para abrir em nova aba sem perder o painel. */}
                          <a
                            href={`/suporte/${c.id}`}
                            target="_blank"
                            rel="noreferrer"
                            title="Abrir o chamado em nova aba"
                            className="inline-flex text-muted-foreground transition-colors hover:text-primary"
                          >
                            <ArrowUpRight size={14} />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {data.total > TAMANHO_PAGINA && (
                <DataTablePagination
                  page={pagina}
                  pageSize={TAMANHO_PAGINA}
                  total={data.total}
                  onPageChange={setPagina}
                  itemLabel="chamados"
                  className="mt-3"
                />
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
