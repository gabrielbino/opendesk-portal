import { Factory } from "lucide-react";
import PowerBiEmbed from "@/components/PowerBiEmbed";

/** URL de incorporação do relatório (Power BI → Publicar na web / Incorporar). Vazia na demo. */
const POWERBI_EMBED_URL: string = import.meta.env.VITE_POWERBI_FABRICANTES_URL ?? "";

export default function IndicadoresFabricantesBi() {
  return (
    <PowerBiEmbed
      title="Vendas por Fabricante"
      subtitle="Desempenho de vendas por fabricante"
      embedUrl={POWERBI_EMBED_URL}
      icon={<Factory />}
      iconGradient="from-sky-500 to-sky-600"
    />
  );
}
