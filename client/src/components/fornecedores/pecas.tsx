import type { inferRouterOutputs } from "@trpc/server";

import { cn } from "@/lib/utils";
import type { AppRouter } from "../../../../server/routers";
import {
  MOTIVOS_PENDENCIA,
  ROTULO_ORIGEM,
  rotuloCurto,
  rotuloTipo,
  type CategoriaFornecedor,
  type CategoriaProduto,
  type ResumoFornecedor,
} from "@shared/fornecedoresClassificacao";

/** Linhas do painel como o servidor as entrega (tipos inferidos do router, sem cópia). */
export type Painel = inferRouterOutputs<AppRouter>["fornecedoresClassificacao"]["painel"];
export type ProdutoLinha = Painel["produtos"][number];
export type FornecedorLinha = ResumoFornecedor;

export const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const inteiro = new Intl.NumberFormat("pt-BR");

/** Cor por categoria — uma só para tela, chip e modal. */
const COR: Record<CategoriaFornecedor, string> = {
  MEDICAMENTO: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
  ALIMENTO_SUPLEMENTO: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
  HIGIENE_BELEZA: "bg-pink-50 text-pink-700 ring-pink-200 dark:bg-pink-950/40 dark:text-pink-300 dark:ring-pink-900",
  CORRELATO: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900",
  NAO_MEDICAMENTO: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
};

export function CategoriaTag({
  categoria,
  vazio = "Sem categoria",
  className,
}: {
  categoria: CategoriaFornecedor | CategoriaProduto | null;
  vazio?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
        categoria ? COR[categoria] : "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900",
        className,
      )}
      title={categoria ? rotuloCurto(categoria) : vazio}
    >
      {categoria ? rotuloCurto(categoria) : vazio}
    </span>
  );
}

/* Textos exibidos por coluna — o funil filtra pelo que a pessoa vê, e a ordenação de texto também. */

export function textoProduto(p: ProdutoLinha, key: string): string {
  switch (key) {
    case "codigo":
      return String(p.codigo);
    case "descricao":
      return p.descricao;
    case "fabricante":
      return p.fabricante;
    case "categoria":
      return p.categoria ? rotuloCurto(p.categoria) : "Sem categoria";
    case "origem":
      return p.origem ? ROTULO_ORIGEM[p.origem] : "—";
    case "sugestao":
      return p.sugestao.categoria ? rotuloCurto(p.sugestao.categoria) : "Sem sugestão";
    case "tipo":
      return p.tipo ? rotuloTipo(p.tipo) : "—";
    case "genericoSimilar":
      return p.genericoSimilar == null ? "—" : p.genericoSimilar ? "Sim" : "Não";
    case "pendencias":
      return p.pendencias.length ? p.pendencias.map((m) => MOTIVOS_PENDENCIA[m]).join(" · ") : "Resolvido";
    default:
      return "";
  }
}

export function textoFornecedor(f: FornecedorLinha, key: string): string {
  switch (key) {
    case "codFabricante":
      return String(f.codFabricante);
    case "fabricante":
      return f.fabricante;
    case "fornecedor":
      return f.fornecedor;
    case "categoria":
      return f.categoria ? rotuloCurto(f.categoria) : "Sem categoria";
    default:
      return "";
  }
}

/** Busca livre: código, nome do produto, fabricante ou fornecedor (sem acento, sem caixa). */
export function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/**
 * Opções de um filtro com a contagem de cada valor nas linhas da FACETA (mais frequentes primeiro).
 * Valor marcado entra mesmo zerado por outro filtro — senão não haveria como desmarcá-lo.
 */
export function opcoesComContagem<T>(linhas: readonly T[], valorDe: (l: T) => string, marcados: readonly string[] = []) {
  const n = new Map<string, number>();
  for (const l of linhas) {
    const v = valorDe(l);
    n.set(v, (n.get(v) ?? 0) + 1);
  }
  for (const m of marcados) if (!n.has(m)) n.set(m, 0);
  return Array.from(n.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"))
    .map(([value, qtd]) => ({ value, label: value, hint: inteiro.format(qtd) }));
}
