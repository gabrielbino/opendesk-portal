import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { brl, intFmt } from "./formatos";

/* ─── Comparativo 7×7 (abaixo dos KPIs, reflete o conjunto filtrado) ───────── */

export type ComparativoData = {
  base: number;
  janela: { recente: [number, number]; anterior: [number, number] };
  totais: {
    recente: { itens: number; unidades: number; valor: number; mcGerada: number };
    anterior: { itens: number; unidades: number; valor: number; mcGerada: number };
  };
  categorias: Record<string, { count: number; codInternos: string[] }>;
};

/** Categorias de movimento no drill-down (ordem: maior ação/perda primeiro). */
const COMPARATIVO_CATS: Array<{ key: string; label: string; classe: string; classeAtiva: string }> = [
  { key: "deixou", label: "Deixou de vender", classe: "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100", classeAtiva: "ring-2 ring-rose-400 bg-rose-100" },
  { key: "desaceleraram", label: "Desaceleraram", classe: "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100", classeAtiva: "ring-2 ring-amber-400 bg-amber-100" },
  { key: "aceleraram", label: "Aceleraram", classe: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100", classeAtiva: "ring-2 ring-emerald-400 bg-emerald-100" },
  { key: "entraram", label: "Entraram", classe: "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100", classeAtiva: "ring-2 ring-sky-400 bg-sky-100" },
  { key: "mantidos", label: "Mantidos", classe: "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100", classeAtiva: "ring-2 ring-slate-400 bg-slate-100" },
];

function DeltaBadge({ recente, anterior }: { recente: number; anterior: number }) {
  if (anterior === 0 && recente === 0) return <span className="text-[11px] text-slate-400">—</span>;
  if (anterior === 0) return <span className="text-[11px] font-semibold text-emerald-600">novo</span>;
  const delta = ((recente - anterior) / anterior) * 100;
  const up = delta >= 0;
  return (
    <span className={cn("text-[11px] font-semibold", up ? "text-emerald-600" : "text-rose-600")}>
      {up ? "▲" : "▼"} {Math.abs(delta).toFixed(0)}%
    </span>
  );
}

function ComparativoTile({
  label, recente, anterior, fmt, nota,
}: { label: string; recente: number; anterior: number; fmt: (n: number) => string; nota?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        {nota && <span className="shrink-0 text-[9px] uppercase text-slate-400">{nota}</span>}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-lg font-bold tabular-nums text-slate-800">{fmt(recente)}</span>
        <DeltaBadge recente={recente} anterior={anterior} />
      </div>
      <div className="text-[11px] tabular-nums text-slate-400">7 dias anteriores: {fmt(anterior)}</div>
    </div>
  );
}

export default function ComparativoPanel({
  data, loading, drillCategoria, onDrill,
}: {
  data: ComparativoData | undefined;
  loading: boolean;
  drillCategoria: string | null;
  onDrill: (categoria: string, label: string, codInternos: string[]) => void;
}) {
  return (
    <Card className="border border-slate-200">
      <CardHeader className="flex flex-col gap-1 border-b border-slate-100 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-sm font-semibold">
          Comparativo 7×7{" "}
          <span className="font-normal text-muted-foreground">· 7 dias úteis mais recentes × 7 anteriores</span>
        </CardTitle>
        <CardDescription className="text-[11px]">dia corrente não entra</CardDescription>
      </CardHeader>
      <CardContent className="p-3">
        {loading ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : !data || (data.totais.recente.unidades === 0 && data.totais.anterior.unidades === 0) ? (
          <p className="py-4 text-center text-xs text-muted-foreground">Sem venda nos últimos 14 dias úteis para o filtro atual.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <ComparativoTile label="Itens (SKUs)" recente={data.totais.recente.itens} anterior={data.totais.anterior.itens} fmt={(n) => intFmt(n)} />
              <ComparativoTile label="Unidades" recente={data.totais.recente.unidades} anterior={data.totais.anterior.unidades} fmt={(n) => intFmt(n)} />
              <ComparativoTile label="Valor" recente={data.totais.recente.valor} anterior={data.totais.anterior.valor} fmt={(n) => brl(n)} nota="aprox." />
              <ComparativoTile label="MC gerada" recente={data.totais.recente.mcGerada} anterior={data.totais.anterior.mcGerada} fmt={(n) => brl(n)} nota="estimada" />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <span className="text-[11px] font-medium text-slate-500">Ver itens:</span>
              {COMPARATIVO_CATS.map((c) => {
                const cat = data.categorias[c.key];
                const count = cat?.count ?? 0;
                const ativo = drillCategoria === c.key;
                return (
                  <button
                    key={c.key} type="button"
                    disabled={count === 0}
                    onClick={() => onDrill(c.key, c.label, cat?.codInternos ?? [])}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-40",
                      c.classe, ativo && c.classeAtiva,
                    )}
                  >
                    {c.label}
                    <span className="rounded-full bg-white/70 px-1.5 text-[10px] font-bold tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] leading-tight text-slate-400">
              Valor = unidades × preço atual (aproximado até a API de pedidos trazer o valor real). MC gerada = unidades × MC por unidade (estimada). Clique numa categoria para ver os itens na tabela; o filtro do comparativo é removível sem perder os demais.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
