import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SegmentedTabs from "@/components/SegmentedTabs";
import {
  CURVAS,
  diasCurvaDoPrazo,
  diasLinearDoPrazo,
  type Curva,
  type ParametrosPedido as Parametros,
  type TipoPedido,
} from "@shared/mapaCompras";

/** Lê o campo: vazio = null (vale o calculado); número inteiro entre 0 e 999. */
function lerDias(texto: string): number | null {
  if (texto.trim() === "") return null;
  const n = Math.floor(Number(texto));
  return Number.isFinite(n) ? Math.min(999, Math.max(0, n)) : null;
}

function CampoDias({
  rotulo,
  valor,
  calculado,
  onChange,
  dica,
}: {
  rotulo: string;
  valor: number | null;
  calculado?: number;
  onChange: (v: number | null) => void;
  dica?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {rotulo}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={999}
        value={valor ?? ""}
        placeholder={calculado != null ? String(calculado) : undefined}
        onChange={(e) => onChange(lerDias(e.target.value))}
        className="h-9 tabular-nums"
      />
      {dica && <p className="text-[11px] text-muted-foreground">{dica}</p>}
    </div>
  );
}

/**
 * Os parâmetros do pedido — os "campos amarelos" da planilha: prazo obtido, tipo e os dias de
 * ressuprimento (vazios mostram o valor calculado pelo prazo; digitado vale no lugar).
 */
export default function ParametrosPedido({ valor, onChange }: { valor: Parametros; onChange: (v: Parametros) => void }) {
  const set = (parcial: Partial<Parametros>) => onChange({ ...valor, ...parcial });
  const setCurva = (c: Curva, dias: number | null) => set({ diasPorCurva: { ...valor.diasPorCurva, [c]: dias } });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:items-end">
        <CampoDias
          rotulo="Prazo obtido (dias)"
          valor={valor.prazo}
          onChange={(v) => set({ prazo: v ?? 0 })}
        />
        <div className="min-w-0 space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Tipo do pedido</span>
          <SegmentedTabs
            value={valor.tipo}
            onValueChange={(v) => set({ tipo: v as TipoPedido })}
            options={[
              { value: "linear", label: "Linear" },
              { value: "curva", label: "Por curva" },
            ]}
          />
        </div>
      </div>

      {valor.tipo === "linear" ? (
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,10rem)]">
          <CampoDias
            rotulo="Dias de ressuprimento"
            valor={valor.diasLinear}
            calculado={diasLinearDoPrazo(valor.prazo)}
            onChange={(v) => set({ diasLinear: v })}
            dica="Vazio = calculado pelo prazo."
          />
        </div>
      ) : (
        <div className="space-y-1">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CURVAS.map((c) => (
              <CampoDias
                key={c}
                rotulo={`Dias — curva ${c}`}
                valor={valor.diasPorCurva[c] ?? null}
                calculado={diasCurvaDoPrazo(valor.prazo, c)}
                onChange={(v) => setCurva(c, v)}
              />
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">Vazio = calculado pelo prazo e pela curva.</p>
        </div>
      )}
    </div>
  );
}
