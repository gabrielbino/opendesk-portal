import { useState } from "react";
import { toast } from "sonner";
import { SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { trpc } from "@/lib/trpc";
import { TOLERANCIA_PADRAO, problemaNaTolerancia } from "@shared/pescadorHistorico";
import { brl } from "../formatos";

/**
 * A régua da divergência: "fora da política" = diferença ACIMA de R$ X por unidade. Quem edita o
 * Pescador ajusta aqui; o valor é do servidor (`sys_parametros`), então KPIs, filtro e planilha
 * passam a contar pela régua nova para todo mundo — não é preferência de quem está olhando.
 */
export default function ToleranciaControle({ tolerancia, podeEditar }: { tolerancia: number; podeEditar: boolean }) {
  const utils = trpc.useUtils();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const salvar = trpc.pescador.setToleranciaHistorico.useMutation({
    onSuccess: async (r) => {
      await Promise.all([utils.pescador.getHistorico.invalidate(), utils.pescador.getProdutoDetalhe.invalidate()]);
      toast.success(`Divergência passa a contar acima de ${brl(r.tolerancia)} por unidade.`);
      setAberto(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const valor = Number(texto.trim().replace(",", "."));
  const problema = texto.trim() === "" ? "Informe um valor em reais." : problemaNaTolerancia(valor);
  const rotulo = (
    <>
      Divergência: acima de <strong className="tabular-nums">{brl(tolerancia)}</strong>/un.
    </>
  );

  if (!podeEditar) {
    return <span className="text-xs text-muted-foreground">{rotulo}</span>;
  }

  return (
    <Popover
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) setTexto(tolerancia.toFixed(2).replace(".", ","));
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs font-normal">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {rotulo}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-medium">Tolerância da divergência</p>
          <p className="text-xs text-muted-foreground">
            A venda conta como fora da política quando o preço praticado difere da política do dia da venda em
            <strong> mais</strong> que este valor, por unidade. Vale para todos que usam o painel.
          </p>
        </div>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!problema) salvar.mutate({ valor });
          }}
        >
          <div className="relative">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">R$</span>
            <Input
              autoFocus
              inputMode="decimal"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              className="h-9 pl-8 text-sm tabular-nums"
              aria-invalid={!!problema}
            />
          </div>
          {problema && texto.trim() !== "" && <p className="text-xs text-amber-700">{problema}</p>}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="text-xs text-muted-foreground underline-offset-2 hover:underline"
              onClick={() => setTexto(TOLERANCIA_PADRAO.toFixed(2).replace(".", ","))}
            >
              voltar ao padrão ({brl(TOLERANCIA_PADRAO)})
            </button>
            <Button type="submit" size="sm" disabled={!!problema || salvar.isPending}>
              {salvar.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
