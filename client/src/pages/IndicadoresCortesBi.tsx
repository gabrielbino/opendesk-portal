import { BarChart3 } from "lucide-react";
import PowerBiEmbed from "@/components/PowerBiEmbed";

/** URL de incorporação do relatório (Power BI → Publicar na web / Incorporar). Vazia na demo. */
const POWERBI_EMBED_URL: string = import.meta.env.VITE_POWERBI_CORTES_URL ?? "";

export default function IndicadoresCortesBi() {
  return (
    <PowerBiEmbed
      title="Cortes"
      subtitle="Análise detalhada de pedidos cortados"
      embedUrl={POWERBI_EMBED_URL}
      icon={<BarChart3 />}
      iconGradient="from-slate-700 to-slate-800"
    />
  );
}
