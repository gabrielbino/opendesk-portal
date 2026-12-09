import { cn, formatCurrency, formatNumber } from "@/lib/utils";
import type { BlocoMemoria, PassoCalculo } from "@shared/precificador";

/**
 * **Memória do cálculo** — a conta aberta, passo a passo, dentro de uma modal de detalhe.
 *
 * Nasceu na modal do item da Formação de Preço e subiu para cá quando o Pescador passou a abrir a
 * MC da mesma forma (set/2026): duas modais explicando a mesma espécie de conta com desenhos
 * diferentes fariam o operador reaprender a ler em cada painel. Quem monta os blocos é a regra
 * pura de cada módulo (`memoriaCalculo` no precificador, `memoriaMc` no Pescador); aqui é só
 * desenho.
 *
 * Cada bloco é uma faixa (`padding` vem do pai via `faixaClassName`, para as linhas separadoras
 * baterem com as do resto da modal); o passo `resultado` ganha destaque e o que `desconta` sai em
 * vermelho com sinal.
 */
export default function MemoriaCalculo({
  blocos,
  faixaClassName,
}: {
  blocos: BlocoMemoria[];
  /** Padding horizontal das faixas da modal que hospeda. */
  faixaClassName?: string;
}) {
  return (
    <>
      {blocos.map((b) => (
        <div key={b.titulo} className={cn("py-3", faixaClassName)}>
          <p className="text-sm font-medium text-foreground">{b.titulo}</p>
          <p className="text-xs text-muted-foreground">{b.formula}</p>
          <dl className="mt-2">
            {b.passos.map((p) => (
              <div
                key={p.rotulo}
                className={cn(
                  "flex items-baseline justify-between gap-3 py-0.5",
                  p.resultado && "mt-1 border-t border-border pt-1.5",
                )}
              >
                <dt className="min-w-0">
                  <span
                    className={cn(
                      "text-sm",
                      p.resultado ? "font-semibold text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {p.rotulo}
                  </span>
                  {p.detalhe && (
                    <span className="ml-1.5 text-xs text-muted-foreground">({p.detalhe})</span>
                  )}
                </dt>
                <dd
                  className={cn(
                    "shrink-0 text-sm tabular-nums",
                    p.resultado ? "font-semibold text-foreground" : "text-foreground/80",
                    p.desconta && "text-red-600 dark:text-red-400",
                  )}
                >
                  {valorDoPasso(p)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </>
  );
}

/** Exibição de um passo: moeda ou percentual, com o sinal quando o passo desconta. */
function valorDoPasso(p: PassoCalculo): string {
  if (p.valor == null) return "—";
  const texto = p.formato === "moeda" ? formatCurrency(p.valor) : `${formatNumber(p.valor)}%`;
  return p.desconta ? `− ${texto}` : texto;
}
