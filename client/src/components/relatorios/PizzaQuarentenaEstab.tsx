import Donut from "@/components/Donut";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { VazioRelatorio } from "./TopBarras";
import type { Estabelecimento, FatiaQuarentena } from "@shared/relatoriosEstoque";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brlCurto = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});
const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const pc = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * A família de cor dos Top 10 da quarentena ao lado (os três gráficos falam da mesma coisa), mas com
 * os estados separados pela CLARIDADE — âmbar escuro × âmbar claro. Âmbar × laranja, a 1ª versão,
 * eram dois tons do mesmo meio e não se distinguiam lado a lado.
 */
const COR: Record<Estabelecimento, string> = { SC: "#b45309", RS: "#fbbf24" };

/**
 * Pizza (donut do projeto) da quarentena dividida entre SC e RS, pelo **custo** em quarentena — o
 * mesmo critério dos Top 10. O destaque é do GRÁFICO: legenda só com estado e percentual, o total
 * no centro, e custo/venda/unidades de cada estado no tooltip da legenda (passe o mouse).
 * Só faz sentido no Unificado — numa aba de um estado só a pizza seria um círculo inteiro de 100%.
 */
export default function PizzaQuarentenaEstab({
  fatias,
  carregando,
}: {
  fatias: FatiaQuarentena[];
  carregando: boolean;
}) {
  const total = fatias.reduce((s, f) => s + f.custo, 0);
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Quarentena por estabelecimento</CardTitle>
        <CardDescription className="text-xs">Participação de SC e RS no custo em quarentena</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col items-center justify-center gap-4">
        {fatias.length === 0 ? (
          <div className="w-full">
            <VazioRelatorio mensagem={carregando ? "Carregando…" : "Nenhum produto em quarentena no recorte."} />
          </div>
        ) : (
          <>
            <Donut
              size={230}
              thickness={48}
              glossy
              segments={fatias.map((f) => ({ value: f.custo, color: COR[f.estabelecimento] }))}
              centerLabel={<span className="text-xl font-bold tabular-nums">{brlCurto.format(total)}</span>}
              centerSub="em quarentena"
              className="shrink-0"
            />
            <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1">
              {fatias.map((f) => (
                <li
                  key={f.estabelecimento}
                  className="flex items-center gap-2 text-sm"
                  title={`${f.estabelecimento}: ${brl.format(f.custo)} a custo · ${brl.format(f.venda)} a preço de venda · ${int.format(f.qtd)} un.`}
                >
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: COR[f.estabelecimento] }} />
                  <span className="font-medium text-muted-foreground">{f.estabelecimento}</span>
                  <span className="text-base font-bold tabular-nums">{pc.format(f.percentual)}%</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
