import { TrendingUp } from "lucide-react";
import PowerBiEmbed from "@/components/PowerBiEmbed";

/** URL de incorporação do relatório (Power BI → Publicar na web / Incorporar). Vazia na demo. */
const POWERBI_EMBED_URL: string = import.meta.env.VITE_POWERBI_VENDAS_URL ?? "";

export default function IndicadoresVendasBi() {
  return (
    <PowerBiEmbed
      title="Áreas de Atuação"
      subtitle="Análise por áreas de atuação"
      embedUrl={POWERBI_EMBED_URL}
      icon={<TrendingUp />}
      iconGradient="from-emerald-500 to-emerald-600"
    />
  );
}
