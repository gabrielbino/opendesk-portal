import { Activity } from "lucide-react";
import PowerBiEmbed from "@/components/PowerBiEmbed";

/** URL de incorporação do relatório (Power BI → Publicar na web / Incorporar). Vazia na demo. */
const POWERBI_EMBED_URL: string = import.meta.env.VITE_POWERBI_IQVIA_URL ?? "";

export default function IndicadoresIqviaBi() {
  return (
    <PowerBiEmbed
      title="IQVIA"
      subtitle="Dados do mercado farmacêutico"
      embedUrl={POWERBI_EMBED_URL}
      icon={<Activity />}
      iconGradient="from-violet-500 to-violet-600"
    />
  );
}
