import { ChevronRight } from "lucide-react";

import { formatarPrecoRef, type ProdutoFiscal } from "@shared/cadastroFiscal";

/**
 * A lista em CARTÕES, para telas abaixo do `xl` — onde nem as colunas principais da grade cabem e
 * a tabela voltaria a precisar de barra de rolagem lateral (pedido do negócio: sem ela, out/2026).
 * Cada cartão abre a modal com todas as informações. Busca e filtros da barra continuam valendo; o
 * funil por coluna e a ordenação ficam com a grade do desktop.
 */
export default function ProdutosFiscaisCartoes({
  linhas,
  onAbrir,
}: {
  linhas: ProdutoFiscal[];
  onAbrir: (p: ProdutoFiscal) => void;
}) {
  return (
    <ul className="divide-y rounded-lg border">
      {linhas.map((p) => (
        <li key={p.codigo}>
          <button
            type="button"
            onClick={() => onAbrir(p)}
            className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{p.produto}</p>
              <p className="truncate text-xs text-muted-foreground">
                <span className="font-mono text-sky-700">{p.codigo}</span>
                {p.fabricante && <> · {p.fabricante}</>}
                {p.ct && <> · CT {p.ct}</>}
              </p>
            </div>
            <span className="shrink-0 text-xs font-medium tabular-nums text-red-600">{formatarPrecoRef(p.prcRefFcia)}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}
