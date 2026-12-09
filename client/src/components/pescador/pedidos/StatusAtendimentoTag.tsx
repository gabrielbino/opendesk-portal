import { cn } from "@/lib/utils";
import { ROTULO_STATUS, type StatusItem } from "@shared/pescadorPedidos";

const COR: Record<StatusItem, string> = {
  APROVADO: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  PARCIAL: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  "REJEITADO TOTAL": "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
};

/** Selo do status de atendimento (item ou pedido). Status desconhecido cai no neutro, sem inventar cor. */
export default function StatusAtendimentoTag({ status, sufixo }: { status: string | null; sufixo?: string }) {
  const conhecido = status != null && status in COR;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold",
        conhecido ? COR[status as StatusItem] : "bg-slate-100 text-slate-600",
      )}
    >
      {conhecido ? ROTULO_STATUS[status as StatusItem] : (status ?? "—")}
      {sufixo ? ` ${sufixo}` : ""}
    </span>
  );
}
