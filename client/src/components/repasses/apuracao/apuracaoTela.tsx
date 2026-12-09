import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CLASSES_PRODUTO, type ClasseProduto } from "@shared/repassesRegras";

export type StatusApuracao = "devido" | "zero" | "suspenso";

const SELO: Record<StatusApuracao | "a_apurar", { rotulo: string; classe: string }> = {
  devido: { rotulo: "Devido", classe: "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300" },
  zero: { rotulo: "Sem repasse", classe: "bg-slate-200 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300" },
  suspenso: { rotulo: "Suspenso", classe: "bg-amber-100 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-200" },
  a_apurar: { rotulo: "A apurar", classe: "border border-dashed border-slate-300 bg-transparent text-slate-500 hover:bg-transparent dark:border-slate-600" },
};

/** Situação da apuração: Devido · Sem repasse (objetivo não atingido) · Suspenso · A apurar. */
export function SeloApuracao({ status, className }: { status: StatusApuracao | null; className?: string }) {
  const s = SELO[status ?? "a_apurar"];
  return <Badge className={cn("whitespace-nowrap font-medium", s.classe, className)}>{s.rotulo}</Badge>;
}

export const rotuloClasse = (c: ClasseProduto | null) =>
  c == null ? "Sem categoria" : (CLASSES_PRODUTO.find((x) => x.valor === c)?.rotulo ?? c);

/** CNPJ curto para a coluna de loja: "…/0001-70" basta para distinguir as lojas de um contrato. */
export const lojaCurta = (cnpj: string) => `…/${cnpj.slice(8, 12)}-${cnpj.slice(12, 14)}`;
