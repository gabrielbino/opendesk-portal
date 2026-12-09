import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { paraNumeroBr, paraTextoBr, sanitizarNumeroBr } from "@/lib/numeroBr";

/**
 * **Campo numérico decimal pt-BR** — digite `0,2`, `2,50`, `12,5` normalmente.
 *
 * ─── O problema que isto resolve ───────────────────────────────────────────────────────────────
 * Campo controlado pelo NÚMERO reconstrói o texto a cada tecla:
 *
 * ```tsx
 * value={valor == null ? "" : String(valor).replace(".", ",")}   // ❌
 * ```
 *
 * Aí `0,` vira `0` (a vírgula some antes de você digitar a casa decimal) e `2,50` colapsa para
 * `2,5` (o zero à direita não "existe" no número). Na prática, é impossível digitar decimal.
 *
 * A correção é o **texto ser estado próprio**: o componente guarda o que foi digitado e só emite o
 * número quando ele é válido. O texto só é reescrito de fora quando o valor muda de verdade
 * (ex.: aplicação em massa), nunca durante a digitação.
 *
 * ─── Convenção de unidade ──────────────────────────────────────────────────────────────────────
 * O componente é agnóstico: ele devolve o número que foi digitado. Quem define o significado é a
 * tela. No Precificador, **percentual é em pontos percentuais** (`4` = 4%, `12,5` = 12,5%) e valor
 * é em reais (`0,20` = 20 centavos). Conversão para fração (÷100) — quando alguma API exigir —
 * acontece na borda da integração, **nunca** aqui.
 */

export interface NumericInputProps {
  value: number | null;
  onChange: (valor: number | null) => void;
  /** Casas decimais aceitas (padrão 2). */
  decimais?: number;
  /**
   * Limites — teclas que estourariam o limite são ignoradas. Ausentes = sem limite; e **sem `min`
   * (ou com `min` negativo) o campo aceita o sinal de menos** (ex.: MC% de produto vendido abaixo
   * do custo). Passe `min={0}` em campos onde negativo não faz sentido (preço, verba).
   */
  min?: number;
  max?: number;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  className?: string;
  /** Sufixo visual dentro do campo (ex.: "%"). */
  sufixo?: ReactNode;
}

export default function NumericInput({
  value,
  onChange,
  decimais = 2,
  min,
  max,
  placeholder = "0,00",
  disabled,
  id,
  className,
  sufixo,
  ...rest
}: NumericInputProps) {
  const [texto, setTexto] = useState(() => paraTextoBr(value));
  /** Último número que ESTE campo emitiu — evita que o eco do pai apague a digitação. */
  const emitido = useRef<number | null>(value);

  // Só reescreve o texto quando o valor vem de fora (ex.: aplicação em massa, reset do form).
  useEffect(() => {
    if (value !== emitido.current) {
      emitido.current = value;
      /* Também com as casas completas: um valor vindo do recálculo ou do "restaurar" deve aparecer
         como 6,68 — e não 6,7 — para não parecer que o número mudou. */
      setTexto(paraTextoBr(value, decimais));
    }
  }, [value]);

  function digitar(bruto: string) {
    const limpo = sanitizarNumeroBr(bruto, decimais, min == null || min < 0);
    const n = paraNumeroBr(limpo);

    // Fora dos limites: ignora a tecla (mantém o texto anterior).
    if (typeof n === "number") {
      if (min != null && n < min) return;
      if (max != null && n > max) return;
    }

    setTexto(limpo);
    if (n === undefined) return; // incompleto ("0,") — só emite quando virar número
    emitido.current = n;
    onChange(n);
  }

  /**
   * Ao sair do campo, normaliza: sobras de digitação ("2," → "2") e **casas decimais completas**
   * ("12" → "12,00"). O operador não precisa digitar os zeros — o campo assume, e o que ele vê
   * passa a ser exatamente o que vai para o banco (colunas de 2 casas).
   */
  function aoSair() {
    const n = paraNumeroBr(texto);
    const valorFinal = n === undefined ? emitido.current : (n ?? null);
    setTexto(paraTextoBr(valorFinal, decimais));
  }

  return (
    <div className={cn("relative", sufixo && "w-full")}>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={texto}
        onChange={(e) => digitar(e.target.value)}
        onBlur={aoSair}
        className={cn("text-right tabular-nums", sufixo && "pr-8", className)}
        aria-label={rest["aria-label"]}
      />
      {sufixo && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {sufixo}
        </span>
      )}
    </div>
  );
}
