import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import type { FiltrosPedidos } from "@shared/pescadorPedidos";
import { FAIXA } from "../ListaDetalhe";
import { filtrosParaApi, type LinhaPedidos } from "./tipos";

type Grupo = { tipo: "item"; cod: string; status: string; motivo: string } | { tipo: "pedido"; pedidoId: number };

/**
 * As linhas de um grupo aberto (por item ou por pedido), no MESMO recorte da lista. Montado só
 * quando o grupo abre (`GrupoExpansivel` não renderiza o conteúdo fechado), então a página da
 * lista não carrega o detalhe de grupo que ninguém abriu.
 */
export default function LinhasDoGrupo({
  filtros,
  grupo,
  children,
}: {
  filtros: FiltrosPedidos;
  grupo: Grupo;
  children: (linhas: LinhaPedidos[]) => ReactNode;
}) {
  const q = trpc.pescador.getPedidosLinhas.useQuery(
    { filtros: filtrosParaApi(filtros), grupo },
    { refetchOnWindowFocus: false, staleTime: 5 * 60 * 1000 },
  );
  if (q.isLoading) {
    return (
      <div className={cn("space-y-1.5 py-3", FAIXA)}>
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-6 w-full" />
        ))}
      </div>
    );
  }
  if (q.error) return <p className={cn("py-3 text-xs text-rose-600", FAIXA)}>{q.error.message}</p>;
  const { linhas, truncado } = q.data!;
  return (
    <>
      {children(linhas)}
      {truncado && (
        <p className={cn("pb-2 text-[11px] text-amber-700", FAIXA)}>
          Mostrando {linhas.length.toLocaleString("pt-BR")} linhas deste grupo — refine o filtro para ver o resto.
        </p>
      )}
    </>
  );
}
