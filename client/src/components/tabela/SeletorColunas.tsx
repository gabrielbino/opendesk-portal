import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Columns3, Lock, RotateCcw, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { GradeColunas } from "@/hooks/useLarguraColunas";
import { cn } from "@/lib/utils";
import { CORES_DESTAQUE } from "@shared/tabelaColunas";

const COR = Object.fromEntries(CORES_DESTAQUE.map((c) => [c.id, c.amostra]));

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Botão **Colunas** da barra da grade: a lista inteira (ocultas incluídas) para mostrar/ocultar,
 * mudar a ordem (↑↓) e ver o que está destacado — e o "Restaurar padrão" que desfaz tudo.
 *
 * É o caminho acessível de tudo que a alça do cabeçalho faz com o mouse: funciona no teclado e no
 * celular, onde arrastar o cabeçalho disputaria com a rolagem lateral. E é o único lugar onde uma
 * coluna OCULTA aparece — sem ele, esconder seria uma porta sem volta visível.
 */
export default function SeletorColunas({ grade }: { grade: GradeColunas }) {
  const [busca, setBusca] = useState("");
  const todas = grade.ordemCompleta;
  const ocultas = new Set(grade.layout.ocultas);
  const moveis = todas.filter((k) => !grade.fixas.has(k));
  const visiveis = todas.length - todas.filter((k) => ocultas.has(k)).length;
  const alterado = grade.layout.ordem.length > 0 || ocultas.size > 0 || Object.keys(grade.layout.destaques).length > 0;

  const lista = useMemo(() => {
    const q = sem(busca.trim());
    return q ? todas.filter((k) => sem(grade.rotuloDe(k)).includes(q)) : todas;
  }, [todas, busca, grade]);

  /* ↑↓ andam na ordem COMPLETA, ocultas incluídas: é a lista que a pessoa está vendo aqui. */
  function passo(coluna: string, d: -1 | 1) {
    const i = moveis.indexOf(coluna);
    const alvo = moveis[i + d];
    if (alvo) grade.mover(coluna, alvo, d < 0 ? "antes" : "depois");
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
          <Columns3 className="h-3.5 w-3.5" />
          Colunas
          {ocultas.size > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold tabular-nums text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              {visiveis}/{todas.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-3 py-2">
          <p className="text-sm font-semibold">Colunas</p>
          <p className="text-xs text-muted-foreground">
            {visiveis} de {todas.length} visíveis · marque para mostrar, ↑↓ para mudar a ordem
          </p>
        </div>
        {todas.length > 10 && (
          <div className="relative border-b px-3 py-2">
            <Search className="absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar coluna…" className="h-8 pl-7 text-xs" />
          </div>
        )}
        <ul className="max-h-[min(60vh,360px)] overflow-y-auto overscroll-contain py-1">
          {lista.map((k) => {
            const fixa = grade.fixas.has(k);
            const oculta = ocultas.has(k);
            const cor = grade.layout.destaques[k];
            const i = moveis.indexOf(k);
            return (
              <li key={k} className={cn("group flex items-center gap-2 px-3 py-1 hover:bg-muted/60", oculta && "text-muted-foreground")}>
                {fixa ? (
                  <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Coluna fixa" />
                ) : (
                  <Checkbox
                    checked={!oculta}
                    onCheckedChange={(v) => (v ? grade.mostrar(k) : grade.ocultar(k))}
                    aria-label={oculta ? `Mostrar ${grade.rotuloDe(k)}` : `Ocultar ${grade.rotuloDe(k)}`}
                  />
                )}
                <span className={cn("min-w-0 flex-1 truncate text-xs", oculta && "line-through decoration-muted-foreground/50")}>
                  {grade.rotuloDe(k)}
                </span>
                {cor && (
                  <button
                    type="button"
                    onClick={() => grade.destacar(k, null)}
                    className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: COR[cor] }}
                    title="Destacada — clique para tirar o destaque"
                    aria-label={`Tirar destaque de ${grade.rotuloDe(k)}`}
                  />
                )}
                {!fixa && !busca && (
                  <span className="flex shrink-0 opacity-60 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => passo(k, -1)}
                      disabled={i <= 0}
                      className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                      aria-label={`Subir ${grade.rotuloDe(k)}`}
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => passo(k, 1)}
                      disabled={i < 0 || i >= moveis.length - 1}
                      className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                      aria-label={`Descer ${grade.rotuloDe(k)}`}
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
          {lista.length === 0 && <li className="px-3 py-4 text-center text-xs text-muted-foreground">Nenhuma coluna.</li>}
        </ul>
        <div className="space-y-2 border-t px-3 py-2">
          <p className="hidden text-[11px] leading-snug text-muted-foreground sm:block">
            Também no cabeçalho: arraste pela alça <span className="font-mono">⋮⋮</span> para mover, e clique nela ou use
            o botão direito para destacar e ocultar.
          </p>
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" disabled={ocultas.size === 0} onClick={grade.mostrarTodas}>
              Mostrar todas
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 text-xs"
              disabled={!alterado}
              onClick={() => {
                grade.restaurarOrdem();
                grade.mostrarTodas();
                grade.limparDestaques();
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Restaurar padrão
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
