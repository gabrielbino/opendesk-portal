import { Cross } from "lucide-react";

import { ehMedicamento } from "@shared/precificador";
import { cn } from "@/lib/utils";

/**
 * Símbolo de **medicamento** ao lado do nome do produto: a **cruz verde de farmácia**.
 *
 * ⚠️ **Não troque por `Pill`** — foi a primeira tentativa (set/2026) e o operador leu como ícone de
 * link: a cápsula do lucide é um retângulo arredondado a 45° com um traço no meio, ou seja, a mesma
 * silhueta do `Link` da própria biblioteca a 14px. A cruz não tem esse problema (braços grossos,
 * nenhum detalhe fino) e carrega a convenção brasileira da fachada da farmácia. Verde pela mesma
 * razão: é a cor da convenção, não enfeite.
 *
 * Assimétrico de propósito: produto que **não** é medicamento não ganha marca nenhuma (o componente
 * devolve `null`). Numa tabela de centenas de linhas, marcar os dois casos dobraria o ruído e faria
 * o olho ter de ler o ícone para saber o que ele diz — com um símbolo só, a presença já é a
 * informação. Mesma escolha do selo "Zerado" no Rupturas.
 *
 * Quem decide é a regra `ehMedicamento` (shared, testada), não uma comparação de string aqui: a
 * consulta devolve "MEDICAMENTOS" e "NÃO MEDICAMENTO", e o segundo contém o primeiro.
 *
 * `shrink-0` porque ele vive numa linha `flex` com o nome em `truncate` — sem isso o ícone seria o
 * primeiro a ser espremido quando o nome é longo.
 */
export default function MedicamentoTag({
  tipo,
  className,
}: {
  tipo: string | null | undefined;
  className?: string;
}) {
  if (!ehMedicamento(tipo)) return null;
  return (
    /* `title` num <span>: o ícone do lucide é um SVG e não recebe a prop — mesmo padrão já usado
       no aviso de parâmetro próprio da tabela de itens. */
    <span
      title={tipo?.trim() || "Medicamento"}
      aria-label="Medicamento"
      className={cn("shrink-0 text-emerald-600 dark:text-emerald-400", className)}
    >
      <Cross className="h-3.5 w-3.5" aria-hidden />
    </span>
  );
}
