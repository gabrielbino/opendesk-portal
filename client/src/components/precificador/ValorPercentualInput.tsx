import { cn } from "@/lib/utils";
import NumericInput from "@/components/NumericInput";
import { MODOS_ENTRADA, type ModoEntrada, type ValorOuPercentual } from "@shared/precificador";

/**
 * Campo "**valor R$ OU percentual %**" — nunca os dois.
 *
 * Usado na verba de cada conta corrente e no investimento dos parâmetros (e depois na verba dos
 * itens). O alternador R$/% fica embutido: escolher um modo zera a intenção do outro, então é
 * impossível o operador informar os dois — a regra vive em `shared/precificador.ts`
 * (`paraColunas`/`deColunas`), aqui é só a entrada.
 *
 * Mobile-first: alternador e campo empilham confortavelmente em telas estreitas.
 */

export interface ValorPercentualInputProps {
  value: ValorOuPercentual | null;
  onChange: (v: ValorOuPercentual | null) => void;
  /** Modo sugerido ao digitar sem ter escolhido nada ainda. */
  modoPadrao?: ModoEntrada;
  disabled?: boolean;
  className?: string;
  /** Rótulo acessível (o campo costuma vir sem <label> visível, dentro de listas). */
  ariaLabel?: string;
  placeholder?: string;
}

const ROTULO: Record<ModoEntrada, string> = { valor: "R$", percentual: "%" };

export default function ValorPercentualInput({
  value,
  onChange,
  modoPadrao = "valor",
  disabled = false,
  className,
  ariaLabel,
  placeholder = "0,00",
}: ValorPercentualInputProps) {
  const modo = value?.modo ?? modoPadrao;

  function trocarModo(novo: ModoEntrada) {
    // Trocar o modo mantém o número digitado, mas o significado passa a ser o do novo modo.
    onChange(value ? { modo: novo, valor: value.valor } : { modo: novo, valor: 0 });
  }

  function digitar(valor: number | null) {
    onChange(valor == null ? null : { modo, valor });
  }

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex shrink-0 rounded-md border border-border p-0.5" role="group" aria-label="Tipo de entrada">
        {MODOS_ENTRADA.map((m) => (
          <button
            key={m}
            type="button"
            disabled={disabled}
            aria-pressed={modo === m}
            onClick={() => trocarModo(m)}
            className={cn(
              "h-8 min-w-9 rounded px-2 text-xs font-semibold transition-colors",
              modo === m
                ? "bg-teal-600 text-white"
                : "text-muted-foreground hover:bg-muted disabled:opacity-50",
            )}
          >
            {ROTULO[m]}
          </button>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <NumericInput
          value={value?.valor ?? null}
          onChange={digitar}
          /* Percentual não passa de 100; valor em R$ não tem teto.
             Sem sufixo: o alternador R$/% à esquerda já diz a unidade. */
          min={0}
          max={modo === "percentual" ? 100 : undefined}
          aria-label={ariaLabel}
          disabled={disabled}
          placeholder={placeholder}
          className="h-10"
        />
      </div>
    </div>
  );
}
