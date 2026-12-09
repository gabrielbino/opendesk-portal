import { useState } from "react";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { parseNumeroBr } from "@shared/numeroBr";
import { formatarDataBr, hojeSP } from "@shared/datas";
import { caixaEfetiva, diasAteVencer, type Curva, type LinhaMapa } from "@shared/mapaCompras";

/**
 * Peças das grades do Mapa de Compras — usadas pela grade de cada estado (`TabelaMapa`) e pela
 * visão unificada (`TabelaMapaUnificado`), para os campos e os selos serem os mesmos nas duas.
 */

export const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
export const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** Custo como se digita: vírgula decimal, até 4 casas (o ERP manda 12,4231), sem "R$". */
const custoTexto = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const dias = (n: number | null) => (n == null ? "—" : int.format(Math.round(n)));

export const COR_CURVA: Record<Curva, string> = {
  A: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  B: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
  C: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  D: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

export function SeloCurva({ curva }: { curva: Curva | null }) {
  return curva ? <span className={cn("inline-block rounded px-1.5 py-0.5 text-[10px] font-bold", COR_CURVA[curva])}>{curva}</span> : <>—</>;
}

/**
 * Fundo das linhas. A linha ALTERADA (quantidade ou custo digitado) precisa saltar aos olhos —
 * fundo teal + **filete** na célula fixa da esquerda, que continua visível com a grade rolada para
 * o lado (o mesmo recurso da linha marcada no Superestocados). Linha que só tem a sugestão no
 * pedido fica com um verde discreto.
 */
export const FUNDO_ALTERADA = "#ccfbf1";
export const FILETE_ALTERADA = "inset 4px 0 0 0 #0d9488";
export const FUNDO_NO_PEDIDO = "#f0fdf4";

/** Campo de quantidade: vazio mostra a sugestão (placeholder) e vale ela; digitar sobrescreve. */
export function CampoUnidades({ linha, digitada, onDigitar }: { linha: LinhaMapa; digitada: number | undefined; onDigitar: (v: number | null) => void }) {
  const cx = caixaEfetiva(linha.produto.qtdCaixa);
  const foraDaCaixa = linha.editada && linha.unidades % cx !== 0;
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      value={digitada ?? ""}
      placeholder={String(linha.sugestao)}
      onChange={(e) => {
        const t = e.target.value;
        onDigitar(t === "" ? null : Math.max(0, Math.floor(Number(t)) || 0));
      }}
      aria-label={`Quantidade de ${linha.produto.descricao}`}
      title={foraDaCaixa ? `Fora do múltiplo da caixa (${cx})` : "Vazio = sugestão"}
      className={cn(
        "h-7 w-full rounded border bg-white px-1.5 text-right text-xs tabular-nums outline-none focus:ring-2 focus:ring-teal-500 dark:bg-slate-950",
        linha.editada
          ? "border-2 border-teal-600 font-bold text-teal-900 dark:text-teal-200"
          : "border-slate-300 placeholder:text-slate-400",
        foraDaCaixa && "border-amber-500 bg-amber-50 dark:bg-amber-950/30",
      )}
    />
  );
}

/**
 * Campo de custo: vazio mostra (e usa) o último preço de entrada; digitar sobrescreve.
 *
 * Diferente da quantidade, o valor só é aplicado ao SAIR do campo (ou no Enter): "12," ou "1.2"
 * no meio da digitação não são números ainda, e aplicar a cada tecla recalcularia o pedido com um
 * custo pela metade. Esc desiste. Texto que não é um custo válido volta ao que estava.
 */
export function CampoCusto({ linha, digitado, onCusto }: { linha: LinhaMapa; digitado: number | undefined; onCusto: (v: number | null) => void }) {
  const [editando, setEditando] = useState<string | null>(null);
  const exibido = editando ?? (digitado != null ? custoTexto.format(digitado) : "");

  const confirmar = () => {
    if (editando == null) return;
    const t = editando.trim();
    if (t === "") onCusto(null);
    else {
      const n = parseNumeroBr(t.replace(/^R\$\s*/i, ""));
      if (n != null && Number.isFinite(n) && n > 0) onCusto(n);
    }
    setEditando(null);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={exibido}
      placeholder={custoTexto.format(linha.produto.precoUltEntrada)}
      onFocus={() => setEditando(exibido)}
      onChange={(e) => setEditando(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setEditando(null);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
      aria-label={`Custo de ${linha.produto.descricao}`}
      title={
        linha.custoEditado
          ? `Custo alterado · último preço de entrada: ${brl.format(linha.produto.precoUltEntrada)}. Apague para voltar a ele.`
          : "Vazio = último preço de entrada"
      }
      className={cn(
        "h-7 w-full rounded border bg-white px-1.5 text-right text-xs tabular-nums outline-none focus:ring-2 focus:ring-teal-500 dark:bg-slate-950",
        linha.custoEditado
          ? "border-2 border-teal-600 font-bold text-teal-900 dark:text-teal-200"
          : "border-slate-300 placeholder:text-slate-500",
      )}
    />
  );
}

/**
 * Validade do lote mais curto, com lote e quantidade no hover. Só o **vencido** ganha cor
 * (vermelho, texto e não fundo, para não disputar com o semáforo): um prazo de "vence em breve"
 * não foi definido pelo negócio, e inventá-lo pintaria de alerta produtos que ninguém considera em
 * risco.
 */
export function CelulaValidade({ linha }: { linha: LinhaMapa }) {
  const p = linha.produto;
  if (!p.validadeLote) return <span className="text-slate-400">—</span>;
  const faltam = diasAteVencer(p.validadeLote, hojeSP());
  const vencido = faltam != null && faltam < 0;
  const dica = [
    p.lote ? `Lote ${p.lote}` : null,
    p.estoqueLote != null ? `${int.format(p.estoqueLote)} un com esta validade` : null,
    faltam == null ? null : vencido ? `venceu há ${contar(-faltam, "dia", "dias")}` : faltam === 0 ? "vence hoje" : `vence em ${contar(faltam, "dia", "dias")}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span title={dica} className={cn(vencido && "font-semibold text-rose-700 dark:text-rose-400")}>
      {formatarDataBr(p.validadeLote)}
    </span>
  );
}
