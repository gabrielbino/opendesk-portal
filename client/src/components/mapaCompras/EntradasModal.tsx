import { PackageOpen } from "lucide-react";
import { Dialog, DialogContent, DialogCorpo, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import SegmentedTabs from "@/components/SegmentedTabs";
import { trpc } from "@/lib/trpc";
import { contar } from "@/lib/plural";
import { formatarDataBr } from "@shared/datas";
import { REGIOES_MAPA, type PorRegiao, type ProdutoMapa, type RegiaoMapa } from "@shared/mapaCompras";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const pc = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const data = (d: string | null) => (d ? formatarDataBr(d) : "—");

/**
 * Últimas entradas (notas de compra) de um produto — consulta 1042, ao vivo, só quando abre.
 *
 * Na visão Unificada recebe o produto **de cada estado** (`porEstado`) e alterna entre eles sem
 * fechar: as entradas, a última compra e o lote são do estabelecimento, não do produto.
 */
export default function EntradasModal({
  regiao,
  produto,
  onOpenChange,
  porEstado,
  onTrocarEstado,
}: {
  regiao: RegiaoMapa;
  produto: ProdutoMapa | null;
  onOpenChange: (open: boolean) => void;
  porEstado?: Partial<PorRegiao<ProdutoMapa>>;
  onTrocarEstado?: (regiao: RegiaoMapa) => void;
}) {
  const estados = porEstado ? REGIOES_MAPA.filter((r) => porEstado[r]) : [];
  const consulta = trpc.mapaCompras.entradas.useQuery(
    { regiao, codigo: produto?.codigo ?? 0 },
    { enabled: produto != null, staleTime: 5 * 60_000 },
  );
  const entradas = consulta.data ?? [];

  return (
    <Dialog open={produto != null} onOpenChange={onOpenChange}>
      <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden sm:max-w-3xl">
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-10 text-left sm:px-6 sm:pr-12">
          <DialogTitle className="text-base leading-snug">{produto?.descricao}</DialogTitle>
          <DialogDescription className="text-xs">
            Entradas dos últimos 12 meses · código {produto?.codigo}
            {produto?.ean ? ` · EAN ${produto.ean}` : ""}
            {produto?.dataUltEntrada ? ` · última entrada em ${formatarDataBr(produto.dataUltEntrada)}` : ""}
          </DialogDescription>
          {estados.length > 1 && onTrocarEstado && (
            <SegmentedTabs
              value={regiao}
              onValueChange={(v) => onTrocarEstado(v as RegiaoMapa)}
              options={estados.map((r) => ({ value: r, label: r }))}
              className="mt-2"
            />
          )}
        </DialogHeader>
        <DialogCorpo>
          {consulta.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : consulta.error ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{consulta.error.message}</p>
          ) : entradas.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
              <PackageOpen className="h-8 w-8" />
              <p className="text-sm">Nenhuma entrada nos últimos 12 meses.</p>
            </div>
          ) : (
            <>
              <p className="mb-3 text-xs text-muted-foreground">{contar(entradas.length, "lançamento", "lançamentos")}</p>
              {/* Celular: um cartão por lançamento. */}
              <ul className="space-y-2 sm:hidden">
                {entradas.map((e, i) => (
                  <li key={i} className="rounded-lg border p-3 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{data(e.dataEntrada)}</span>
                      <span className="tabular-nums font-semibold">{int.format(e.quantidade)} un</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                      <span>NF {e.nota}</span>
                      {e.lote && <span>Lote {e.lote}</span>}
                      <span className="tabular-nums">{brl.format(e.precoUnitario)}</span>
                      {e.descontoPerc > 0 && <span className="tabular-nums">desc. {pc.format(e.descontoPerc)}%</span>}
                    </div>
                  </li>
                ))}
              </ul>
              {/* A partir do sm: tabela. */}
              <div className="hidden overflow-x-auto rounded-lg border sm:block">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 text-left text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Entrada</th>
                      <th className="px-3 py-2 font-medium">Emissão</th>
                      <th className="px-3 py-2 font-medium">NF</th>
                      <th className="px-3 py-2 font-medium">Lote</th>
                      <th className="px-3 py-2 text-right font-medium">Qtd</th>
                      <th className="px-3 py-2 text-right font-medium">Preço unit.</th>
                      <th className="px-3 py-2 text-right font-medium">Desc. %</th>
                      <th className="px-3 py-2 text-right font-medium">Preço fábrica</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entradas.map((e, i) => (
                      <tr key={i} className="border-t">
                        <td className="px-3 py-1.5 font-medium">{data(e.dataEntrada)}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{data(e.dataEmissao)}</td>
                        <td className="px-3 py-1.5 tabular-nums">{e.nota}</td>
                        <td className="px-3 py-1.5">{e.lote || "—"}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{int.format(e.quantidade)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{brl.format(e.precoUnitario)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{e.descontoPerc ? pc.format(e.descontoPerc) : "—"}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{brl.format(e.precoFabrica)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </DialogCorpo>
      </DialogContent>
    </Dialog>
  );
}
