import type { ReactNode } from "react";
import { Factory, Truck } from "lucide-react";
import MultiSelectFilter from "@/components/MultiSelectFilter";
import { Card, CardContent } from "@/components/ui/card";
import ParametrosPedido from "./ParametrosPedido";
import { contar } from "@/lib/plural";
import type { FornecedorMapa, ParametrosPedido as Parametros } from "@shared/mapaCompras";
import { int } from "./CelulasMapa";

/**
 * O cartão do pedido — fornecedores, fabricantes e parâmetros — acima dos KPIs, como os filtros dos
 * outros painéis. O mesmo nas abas de cada estado e na visão unificada.
 */
export default function CartaoPedido({
  fornecedores,
  carregando,
  erro,
  escolhidos,
  fabricantesDisponiveis,
  fabricantesMarcados,
  onFornecedor,
  onLimparFornecedores,
  onFabricante,
  onLimparFabricantes,
  parametros,
  onParametros,
  rodape,
}: {
  fornecedores: FornecedorMapa[];
  carregando: boolean;
  erro?: string;
  escolhidos: FornecedorMapa[];
  fabricantesDisponiveis: string[];
  fabricantesMarcados: string[];
  onFornecedor: (chave: string) => void;
  onLimparFornecedores: () => void;
  onFabricante: (nome: string) => void;
  onLimparFabricantes: () => void;
  parametros: Parametros;
  onParametros: (p: Parametros) => void;
  /** Nota abaixo dos parâmetros (o Unificado explica que eles valem para os dois estados). */
  rodape?: ReactNode;
}) {
  return (
    <Card className="shadow-sm">
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
          <div className="min-w-0 space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Fornecedores</span>
            <MultiSelectFilter
              icon={<Truck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
              label={carregando ? "Carregando fornecedores…" : "Escolha um ou mais fornecedores"}
              /* Um só: o nome, que é o que importa ler; vários: a contagem. */
              pluralize={(n) => (n === 1 && escolhidos[0] ? escolhidos[0].rotulo : contar(n, "fornecedor", "fornecedores"))}
              options={fornecedores.map((f) => ({ value: f.chave, label: f.rotulo, hint: int.format(f.produtos) }))}
              selected={new Set(escolhidos.map((f) => f.chave))}
              onToggle={onFornecedor}
              onClear={onLimparFornecedores}
              searchPlaceholder="Buscar por nome ou código…"
              emptyLabel="Nenhum fornecedor."
              align="start"
              triggerClassName="h-9 w-full text-sm"
              contentClassName="w-[min(26rem,calc(100vw-2rem))]"
            />
          </div>
          {fabricantesDisponiveis.length > 1 && (
            <div className="min-w-0 space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Fabricantes</span>
              <MultiSelectFilter
                icon={<Factory className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                label="Todos os fabricantes"
                pluralize={(n) => contar(n, "fabricante", "fabricantes")}
                options={fabricantesDisponiveis}
                selected={new Set(fabricantesMarcados)}
                onToggle={onFabricante}
                onClear={onLimparFabricantes}
                searchPlaceholder="Buscar fabricante…"
                triggerClassName="h-9 w-full text-sm"
              />
            </div>
          )}
        </div>
        {erro && <p className="text-xs text-rose-600">{erro}</p>}
        {escolhidos.length > 0 && <ParametrosPedido valor={parametros} onChange={onParametros} />}
        {escolhidos.length > 0 && rodape}
      </CardContent>
    </Card>
  );
}

/** Estado vazio: nenhum fornecedor escolhido. */
export function SemFornecedor({ descricao }: { descricao: string }) {
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-white p-6 text-center dark:bg-card">
      <Truck className="h-8 w-8 text-slate-400" />
      <p className="text-sm font-medium">Escolha um ou mais fornecedores para montar o pedido</p>
      <p className="max-w-md text-xs text-muted-foreground">{descricao}</p>
    </div>
  );
}
