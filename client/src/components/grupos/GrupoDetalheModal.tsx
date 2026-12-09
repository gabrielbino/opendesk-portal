import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { Check, Search, Shield, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { contar } from "@/lib/plural";
import { casaBusca } from "@/lib/texto";
import { PERMISSION_TREE, parsePermissions, type PermissionNode } from "@shared/permissions";
import { resumirGrupo, siglasDeAcoes, temAlgumaAcao } from "@shared/gruposPermissao";

/**
 * O que um grupo concede, por inteiro.
 *
 * Existe porque o cartão do grupo parou de desenhar a árvore toda: o cartão responde "o que este
 * grupo abre" em duas linhas, e quem precisa do detalhe módulo a módulo clica e vê aqui. A lista
 * abre em TODOS os módulos (com o concedido em destaque), porque a pergunta que traz alguém a esta
 * modal costuma ser "o que falta neste grupo" — e um recorte só do concedido não responde isso.
 */

interface GrupoDetalheModalProps {
  aberto: boolean;
  aoFechar: () => void;
  grupo: { id: number; name: string; description?: string | null; permissions: unknown; isDefault?: boolean | null } | null;
  aoEditar: () => void;
  aoTornarPadrao: () => void;
}

export default function GrupoDetalheModal({
  aberto,
  aoFechar,
  grupo,
  aoEditar,
  aoTornarPadrao,
}: GrupoDetalheModalProps) {
  const [soConcedidos, setSoConcedidos] = useState(false);
  const [busca, setBusca] = useState("");

  const permissoes = useMemo(() => parsePermissions(grupo?.permissions), [grupo?.permissions]);
  const resumo = useMemo(() => resumirGrupo(grupo?.permissions), [grupo?.permissions]);

  if (!grupo) return null;

  /**
   * Desenha a árvore inteira, recursiva.
   *
   * Devolve `null` quando nada dentro do nó sobreviveu aos filtros — é o que faz um hub inteiro
   * sumir em vez de virar um título solitário sobre o vazio.
   */
  const renderNo = (no: PermissionNode, nivel: number): React.ReactNode => {
    if (no.module) {
      const p = permissoes[no.module];
      const concedido = temAlgumaAcao(p);
      if (soConcedidos && !concedido) return null;
      if (!casaBusca(no.label, busca)) return null;

      return (
        <div
          key={no.module}
          className="flex items-center gap-2 py-1.5"
          style={{ paddingLeft: `${nivel * 14}px` }}
        >
          <span
            className={cn(
              "flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
              concedido ? "bg-emerald-500/15 text-emerald-600" : "bg-muted",
            )}
          >
            {concedido && <Check size={11} strokeWidth={3} />}
          </span>
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-sm",
              concedido ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {no.label}
          </span>
          {concedido && (
            <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-emerald-700 dark:text-emerald-400">
              {siglasDeAcoes(p)}
            </span>
          )}
        </div>
      );
    }

    const filhos = (no.children ?? [])
      .map((f) => renderNo(f, nivel + 1))
      .filter(Boolean) as React.ReactNode[];
    if (filhos.length === 0) return null;

    return (
      <div key={`hub-${no.label}`} className="pt-2 first:pt-0">
        <p
          className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          style={{ paddingLeft: `${nivel * 14}px` }}
        >
          {no.label}
        </p>
        {filhos}
      </div>
    );
  };

  const linhas = PERMISSION_TREE.map((n) => renderNo(n, 0)).filter(Boolean);

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && aoFechar()}>
      <DialogContent
        padded={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden sm:max-w-lg"
      >
        <div className="px-4 pb-4 pr-10 pt-5 sm:px-6 sm:pr-12">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <Shield size={18} className="shrink-0 text-indigo-500" />
              <span className="min-w-0 truncate">{grupo.name}</span>
              {grupo.isDefault && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-400">
                  <Star size={10} className="fill-current" />
                  Padrão
                </span>
              )}
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs sm:text-sm">
              {grupo.description || "Sem descrição."}
              <span className="mt-1 block text-muted-foreground">
                {contar(resumo.modulos, "módulo", "módulos")} ·{" "}
                {contar(resumo.acoes, "ação", "ações")}
              </span>
            </DialogDescription>
          </DialogHeader>
        </div>

        <Separator />

        <div className="flex shrink-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-6">
          <div className="relative flex-1">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar módulo…"
              className="h-9 pl-8 text-sm"
            />
          </div>
          <Button
            type="button"
            variant={soConcedidos ? "default" : "outline"}
            size="sm"
            className="h-9 shrink-0"
            onClick={() => setSoConcedidos((v) => !v)}
          >
            Só concedidos
          </Button>
        </div>

        {/* Legenda das siglas, ao lado de onde elas aparecem — antes ela morava no topo do painel,
            longe das siglas que explicava. */}
        <p className="shrink-0 px-4 pb-2 text-[11px] text-muted-foreground sm:px-6">
          <span className="font-mono font-semibold">L</span> ler ·{" "}
          <span className="font-mono font-semibold">C</span> criar ·{" "}
          <span className="font-mono font-semibold">E</span> editar ·{" "}
          <span className="font-mono font-semibold">X</span> excluir
        </p>

        <Separator />

        {/* Rolagem nativa: o painel tem altura AUTOMÁTICA (só `max-h`), e o Viewport do Radix é
            `height: 100%` — 100% de altura automática não constrange nada e nunca transborda. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6">
          {linhas.length > 0 ? (
            linhas
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {busca.trim()
                ? "Nenhum módulo com esse nome."
                : "Este grupo não concede nenhum módulo."}
            </p>
          )}
        </div>

        <Separator />

        <div className="flex shrink-0 flex-col-reverse gap-2 px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
          {!grupo.isDefault && (
            <Button type="button" variant="outline" className="sm:mr-auto" onClick={aoTornarPadrao}>
              <Star size={14} className="mr-1.5" />
              Tornar padrão
            </Button>
          )}
          <Button type="button" variant="outline" onClick={aoFechar}>
            Fechar
          </Button>
          <Button type="button" onClick={aoEditar}>
            Editar acessos
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
