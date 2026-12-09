import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { intFmt } from "./formatos";

/** Padding horizontal das faixas da modal do produto — um valor só, para as linhas baterem. */
export const FAIXA = "px-4 sm:px-6";

/**
 * Lista das abas da modal do produto (pedidos, histórico, itens de um pedido): tabela simples, sem
 * moldura própria — a modal já é o quadro. Diz quando o servidor cortou a lista (antes o título
 * mostrava o total e a tabela, sem aviso, só os 15/30 primeiros).
 *
 * `onLinha` torna a linha um drill-down (clique, Enter ou Espaço); `destacar` marca uma linha — o
 * produto que abriu a modal, dentro de um pedido de vários itens.
 */
export default function ListaDetalhe({
  vazio,
  total,
  limite,
  singular,
  plural,
  cabecalho,
  linhas,
  onLinha,
  rotuloLinha,
  destacar,
}: {
  vazio: string;
  total: number;
  /** Teto do servidor; ausente = a lista nunca é cortada. */
  limite?: number;
  singular: string;
  plural: string;
  cabecalho: Array<[string, "left" | "right"]>;
  linhas: string[][];
  onLinha?: (indice: number) => void;
  /** Texto acessível da linha clicável (ex.: "Abrir o pedido 8638965"). */
  rotuloLinha?: (indice: number) => string;
  destacar?: (indice: number) => boolean;
}) {
  if (total === 0) {
    return <p className={cn("py-10 text-center text-sm text-muted-foreground", FAIXA)}>{vazio}</p>;
  }
  return (
    <div>
      <p className={cn("py-2 text-xs text-muted-foreground", FAIXA)}>
        {limite != null && total >= limite
          ? `Os ${intFmt(limite)} ${plural} mais recentes`
          : contar(total, singular, plural)}
        {onLinha ? " · clique numa linha para ver o pedido inteiro" : ""}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              {cabecalho.map(([rotulo, align]) => (
                <th
                  key={rotulo}
                  className={cn(
                    "px-2 py-1.5 font-medium first:pl-4 last:pr-4 sm:first:pl-6 sm:last:pr-6",
                    align === "right" ? "text-right" : "text-left",
                  )}
                >
                  {rotulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {linhas.map((l, i) => (
              <tr
                key={i}
                {...(onLinha
                  ? {
                      role: "button",
                      tabIndex: 0,
                      "aria-label": rotuloLinha?.(i),
                      onClick: () => onLinha(i),
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onLinha(i);
                        }
                      },
                    }
                  : {})}
                className={cn(
                  onLinha &&
                    "cursor-pointer transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none",
                  destacar?.(i) && "bg-blue-50 font-medium text-blue-900 dark:bg-blue-950/40 dark:text-blue-200",
                )}
              >
                {l.map((v, j) => (
                  <td
                    key={j}
                    className={cn(
                      "px-2 py-1.5 tabular-nums first:pl-4 last:pr-4 sm:first:pl-6 sm:last:pr-6",
                      cabecalho[j]?.[1] === "right" ? "text-right" : "text-left",
                    )}
                  >
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
