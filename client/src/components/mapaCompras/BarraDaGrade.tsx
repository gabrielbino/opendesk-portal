import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

/** Busca da grade (produto, código ou EAN) — a mesma nas abas de cada estado e no Unificado. */
export function BuscaProduto({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  return (
    <div className="relative w-full sm:w-56">
      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input placeholder="Produto, código ou EAN…" value={valor} onChange={(e) => onChange(e.target.value)} className="h-8 pl-8 text-xs" />
      {valor && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Limpar busca"
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function SoItensDoPedido({ valor, onChange }: { valor: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <Switch checked={valor} onCheckedChange={onChange} />
      Só itens do pedido
    </label>
  );
}

/** O texto casa com o produto? (descrição, código ou EAN) */
export function casaBusca(termo: string, p: { descricao: string; codigo: number; ean: string }): boolean {
  const t = termo.trim().toLowerCase();
  return !t || p.descricao.toLowerCase().includes(t) || String(p.codigo).includes(t) || p.ean.includes(t);
}
