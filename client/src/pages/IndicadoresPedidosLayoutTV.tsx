import { useMemo } from "react";
import { useSearch } from "wouter";

import { parseRankingParams } from "@/components/RankingTV";
import { PedidosLayoutTVView } from "./tv/panels";

/**
 * Modo TV de Indicadores → Pedidos por Layout (standalone, `/indicadores/pedidos-layout/painel`).
 * `?regiao=SC|RS|UNIFICADO` · `?top=10|20` · `?rotacao=<seg>` — o mesmo casco (RankingTV) de
 * Superestocados e Rupturas. A mesma view entra no player do Monitor TV (`pedidos_layout`).
 */
export default function IndicadoresPedidosLayoutTV() {
  const search = useSearch();
  const { regiao, top, rotacao } = useMemo(() => parseRankingParams(search), [search]);
  return <PedidosLayoutTVView regiao={regiao} top={top} rotacao={rotacao} />;
}
