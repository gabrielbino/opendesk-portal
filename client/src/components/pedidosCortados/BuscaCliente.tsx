import { useId, useState } from "react";
import { History, Loader2, Search, X } from "lucide-react";
import IntervaloDataFilter from "@/components/IntervaloDataFilter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { cnpjValido, formatarCnpj, soDigitos } from "@shared/cnpj";
import { diaSP, hojeSP, inicioDoDia, type DiaIso } from "@shared/datas";
import type { IntervaloData } from "@shared/suporteFiltros";
import { DIAS_PARA_TRAS, PRESETS_PERIODO_PEDIDOS, primeiroDiaPermitido, problemaNoPeriodo } from "@shared/pedidosCortados";

export interface Busca {
  cnpj: string;
  de: DiaIso;
  ate: DiaIso;
}

export interface Recente {
  cnpj: string;
  razaoSocial: string;
}

/** Máscara progressiva: o operador vê o formato se formando enquanto digita ou cola. */
function mascarar(digitos: string): string {
  const d = digitos.slice(0, 14);
  const partes = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8, 12), d.slice(12, 14)];
  let s = partes[0];
  if (partes[1]) s += `.${partes[1]}`;
  if (partes[2]) s += `.${partes[2]}`;
  if (partes[3]) s += `/${partes[3]}`;
  if (partes[4]) s += `-${partes[4]}`;
  return s;
}

/**
 * Bloco de busca: CNPJ + período + Buscar. O CNPJ é conferido pelo dígito verificador ANTES de ir
 * à API — um dígito trocado viraria "nenhum pedido", que parece resposta e não é. Os últimos
 * clientes buscados ficam como atalho (`localStorage`, por pessoa e por navegador).
 */
export default function BuscaCliente({
  inicial,
  carregando,
  recentes,
  onBuscar,
  onLimparRecentes,
}: {
  inicial: { cnpj: string; intervalo: IntervaloData };
  carregando: boolean;
  recentes: Recente[];
  onBuscar: (busca: Busca) => void;
  onLimparRecentes: () => void;
}) {
  const id = useId();
  const [cnpj, setCnpj] = useState(inicial.cnpj);
  const [intervalo, setIntervalo] = useState<IntervaloData>(inicial.intervalo);

  const digitos = soDigitos(cnpj);
  const completo = digitos.length === 14;
  const cnpjOk = completo && cnpjValido(digitos);
  const de = intervalo.de != null ? diaSP(intervalo.de) : null;
  const ate = intervalo.ate != null ? diaSP(intervalo.ate) : null;
  const problemaPeriodo = de && ate ? problemaNoPeriodo(de, ate, hojeSP()) : "Escolha o período.";
  const pode = cnpjOk && !problemaPeriodo && !carregando;

  const buscar = (c = digitos) => {
    if (!de || !ate || problemaPeriodo || !cnpjValido(c)) return;
    onBuscar({ cnpj: c, de, ate });
  };

  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4 shadow-sm sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (pode) buscar();
      }}
    >
      {/* Os dois campos com rótulo EM CIMA (block) e mesma altura (h-10): alinham pelo topo e pela base,
          e o Buscar fecha a linha na base. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_16rem_auto] md:items-end">
        <div className="min-w-0 space-y-1.5">
          <label htmlFor={id} className="block text-sm font-medium">CNPJ do cliente</label>
          <div className="relative">
            <Input
              id={id}
              inputMode="numeric"
              autoComplete="off"
              placeholder="00.000.000/0000-00"
              value={mascarar(digitos)}
              onChange={(e) => setCnpj(soDigitos(e.target.value))}
              aria-invalid={completo && !cnpjOk}
              className={cn("h-10 pr-9 font-mono text-base tabular-nums", completo && !cnpjOk && "border-rose-400 focus-visible:ring-rose-400")}
            />
            {cnpj && (
              <button type="button" onClick={() => setCnpj("")} aria-label="Limpar CNPJ" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <div className="min-w-0 space-y-1.5">
          <span className="block text-sm font-medium">Período</span>
          <IntervaloDataFilter
            valor={intervalo}
            onChange={setIntervalo}
            label="Escolha o período"
            presets={PRESETS_PERIODO_PEDIDOS}
            minDate={new Date(inicioDoDia(primeiroDiaPermitido(hojeSP())))}
            maxDate={new Date()}
            triggerClassName="h-10 w-full px-3 text-sm"
          />
        </div>
        <Button type="submit" disabled={!pode} className="h-10 gap-1.5 px-5">
          {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Buscar
        </Button>
      </div>

      {/* Uma linha de ajuda só, a que importa agora. */}
      <p className={cn("text-xs", completo && !cnpjOk ? "text-rose-600" : problemaPeriodo && de ? "text-amber-600" : "text-muted-foreground")}>
        {completo && !cnpjOk
          ? "Esse CNPJ não fecha o dígito verificador — confira os números."
          : de && problemaPeriodo
            ? problemaPeriodo
            : `Mostra só os pedidos com corte (parcial ou total), de hoje e até ${DIAS_PARA_TRAS} dias para trás.`}
      </p>

      {recentes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <History className="h-3.5 w-3.5" /> Recentes:
          </span>
          {recentes.map((r) => (
            <button
              key={r.cnpj}
              type="button"
              onClick={() => {
                setCnpj(r.cnpj);
                buscar(r.cnpj);
              }}
              title={formatarCnpj(r.cnpj)}
              className="max-w-[16rem] truncate rounded-full border bg-background px-2.5 py-1 text-[11px] hover:bg-accent/50"
            >
              {r.razaoSocial || formatarCnpj(r.cnpj)}
            </button>
          ))}
          <button type="button" onClick={onLimparRecentes} className="text-[11px] text-muted-foreground underline-offset-2 hover:underline">
            limpar
          </button>
        </div>
      )}
    </form>
  );
}
