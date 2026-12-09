import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DIAS_SEMANA_LABEL, DIAS_SEMANA_NOME } from "@shared/agenda";

/**
 * Os 7 dias da semana como botões liga/desliga (0 = dom … 6 = sáb, a convenção de `shared/agenda`).
 * Extraído no 3º consumidor (nov/2026): a janela do Monitor (`AgendaConfig`), o resumo diário do
 * Monitor (`ResumoModal`) e o resumo do dia dos avisos de recebimento escreviam cada um os seus.
 * Mobile-first: os chips quebram linha (`flex-wrap`).
 */
export default function DiasSemanaChips({
  value,
  onChange,
  disabled = false,
  className,
}: {
  value: number[];
  onChange: (dias: number[]) => void;
  disabled?: boolean;
  className?: string;
}) {
  const alternar = (d: number) => {
    const set = new Set(value);
    if (set.has(d)) set.delete(d);
    else set.add(d);
    onChange(Array.from(set).sort((a, b) => a - b));
  };
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {DIAS_SEMANA_LABEL.map((label, d) => {
        const ativo = value.includes(d);
        return (
          <Button
            key={d}
            type="button"
            size="sm"
            variant={ativo ? "default" : "outline"}
            disabled={disabled}
            aria-pressed={ativo}
            title={DIAS_SEMANA_NOME[d]}
            onClick={() => alternar(d)}
            className={cn("h-9 w-11 px-0 tabular-nums", ativo && "shadow-sm")}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
}
