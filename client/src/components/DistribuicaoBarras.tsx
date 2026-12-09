import { cn } from "@/lib/utils";
import { contar } from "@/lib/plural";

export interface FatiaDistribuicao {
  rotulo: string;
  qtd: number;
  /** Classe de cor da barra (ex.: "bg-emerald-500"). Default: teal do projeto. */
  cor?: string;
}

export interface DistribuicaoBarrasProps {
  titulo: string;
  fatias: FatiaDistribuicao[];
  /** Substantivo contado no rodapé de cada linha ("12 chamados"). */
  substantivo?: [singular: string, plural: string];
  /** Ordena por quantidade (desc). Desligue quando a ordem da lista já significar algo. */
  ordenar?: boolean;
  /** Mensagem quando não há dado no período. */
  vazio?: string;
  /**
   * Torna as barras clicáveis (**cross-filter**): clicar liga o recorte daquela fatia no painel
   * inteiro, clicar de novo desliga. Sem isto as barras seguem estáticas.
   */
  onSelecionar?: (rotulo: string) => void;
  /** Rótulos com o filtro ligado — ganham destaque; os demais esmaecem. */
  selecionados?: Set<string>;
  /** Dica no hover das barras clicáveis (ex.: "Filtrar por status"). */
  dicaSelecionar?: string;
  className?: string;
}

/**
 * Lista de barras horizontais rotuladas — a forma padrão do projeto para "distribuição por X"
 * (status, categoria, prioridade, setor, nota). Percentual sobre o TOTAL das fatias recebidas,
 * então a soma sempre fecha 100% e o leitor não precisa somar de cabeça.
 *
 * Mobile-first: rótulo com `truncate` + `title`, número em `tabular-nums`, nada de 3 colunas
 * largas competindo em 375px.
 */
export default function DistribuicaoBarras({
  titulo,
  fatias,
  substantivo = ["chamado", "chamados"],
  ordenar = true,
  vazio = "Sem dados no período.",
  onSelecionar,
  selecionados,
  dicaSelecionar,
  className,
}: DistribuicaoBarrasProps) {
  const total = fatias.reduce((a, f) => a + f.qtd, 0);
  const lista = ordenar ? [...fatias].sort((a, b) => b.qtd - a.qtd) : fatias;
  const temSelecao = (selecionados?.size ?? 0) > 0;

  return (
    <div className={cn("rounded-xl border border-border bg-card p-4 sm:p-5", className)}>
      <h3 className="mb-4 text-sm font-semibold text-muted-foreground">{titulo}</h3>

      {total === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{vazio}</p>
      ) : (
        <div className="space-y-1">
          {lista.map((f) => {
            const pct = (f.qtd / total) * 100;
            const ativo = selecionados?.has(f.rotulo) ?? false;
            /* Com algo selecionado, o não-selecionado esmaece — o olho vai direto no recorte. */
            const apagado = temSelecao && !ativo;

            const conteudo = (
              <>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span
                    className={cn(
                      "min-w-0 truncate text-xs",
                      ativo ? "font-semibold text-foreground" : "text-foreground",
                    )}
                    title={f.rotulo}
                  >
                    {f.rotulo}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {contar(f.qtd, substantivo[0], substantivo[1])}
                    <span className="ml-1 text-muted-foreground/70">({Math.round(pct)}%)</span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-300",
                      f.cor ?? "bg-teal-500",
                    )}
                    style={{ width: `${Math.max(pct, 1.5)}%` }}
                  />
                </div>
              </>
            );

            if (!onSelecionar) {
              return (
                <div key={f.rotulo} className="py-1.5">
                  {conteudo}
                </div>
              );
            }

            return (
              <button
                key={f.rotulo}
                type="button"
                onClick={() => onSelecionar(f.rotulo)}
                aria-pressed={ativo}
                title={
                  dicaSelecionar
                    ? `${dicaSelecionar}: ${f.rotulo}${ativo ? " (clique para remover)" : ""}`
                    : undefined
                }
                className={cn(
                  "-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left transition-all",
                  "hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400",
                  ativo && "bg-muted/70 ring-1 ring-inset ring-teal-300 dark:ring-teal-700",
                  apagado && "opacity-45 hover:opacity-100",
                )}
              >
                {conteudo}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
