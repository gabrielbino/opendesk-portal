import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Plus, Store } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { contar } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { formatarCnpj } from "@shared/cnpj";
import { nomeDaLoja } from "@shared/portalCliente";

export type LojaDaConta = {
  cnpj: string;
  codCliente: number | null;
  razaoSocial: string;
  fantasia: string;
  pagador: { cnpj: string; razaoSocial: string; fantasia: string };
};

/**
 * Seletor da LOJA EM FOCO, no topo do Portal do Cliente (nov/2026) — o padrão de "troca de conta" dos
 * sistemas com várias contas: a loja fica sempre à vista, em qualquer rolagem, e trocar é um clique.
 * Antes isso ocupava um quadro inteiro no alto da página; o espaço voltou para o banner.
 *
 * O gatilho mostra nome + CNPJ, porque lojas da mesma rede costumam ter o MESMO nome fantasia (as 34
 * da MAXIMED são "MAXIMED POPULAR"). Abrir mostra os dados da loja em foco, a busca (nome, CNPJ ou
 * código de cliente) e, com mais de um cliente pagador na conta, as lojas agrupadas por pagador.
 */
export default function SeletorDeLoja({
  lojas,
  atual,
  onEscolher,
  onAdicionarPagador,
  className,
}: {
  lojas: LojaDaConta[];
  atual: LojaDaConta;
  onEscolher: (cnpj: string) => void;
  onAdicionarPagador: () => void;
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const nome = nomeDaLoja(atual);

  /* Um grupo por pagador, na ordem em que chegaram; com um pagador só, o título do grupo é a contagem. */
  const grupos = useMemo(() => {
    const mapa = new Map<string, { titulo: string; lojas: LojaDaConta[] }>();
    for (const l of lojas) {
      const g = mapa.get(l.pagador.cnpj) ?? { titulo: `Pagas por ${nomeDaLoja(l.pagador)}`, lojas: [] };
      g.lojas.push(l);
      mapa.set(l.pagador.cnpj, g);
    }
    const lista = Array.from(mapa.values());
    if (lista.length === 1) lista[0].titulo = `${contar(lojas.length, "loja", "lojas")} na sua conta`;
    return lista;
  }, [lojas]);

  const escolher = (cnpj: string) => {
    setAberto(false);
    if (cnpj !== atual.cnpj) onEscolher(cnpj);
  };

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={`Loja em foco: ${nome}, CNPJ ${formatarCnpj(atual.cnpj)}. Trocar de loja`}
          className={cn("h-auto w-full min-w-0 justify-start gap-2.5 bg-background px-2.5 py-1.5 text-left", className)}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Store className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight text-brand">{nome}</span>
            <span className="block truncate text-[11px] font-normal leading-tight text-muted-foreground tabular-nums">
              CNPJ {formatarCnpj(atual.cnpj)}
              {atual.codCliente != null && ` · cód. ${atual.codCliente}`}
            </span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] p-0">
        {/* A loja em foco, com tudo que identifica o cadastro. */}
        <div className="border-b border-border bg-primary/[0.04] px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Loja em foco</p>
          <p className="mt-0.5 break-words font-semibold text-brand">{nome}</p>
          {atual.razaoSocial.trim() !== nome && <p className="break-words text-xs text-muted-foreground">{atual.razaoSocial}</p>}
          <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            <dt className="text-muted-foreground">CNPJ</dt>
            <dd className="tabular-nums">{formatarCnpj(atual.cnpj)}</dd>
            {atual.codCliente != null && (
              <>
                <dt className="text-muted-foreground">Código de cliente</dt>
                <dd className="tabular-nums">{atual.codCliente}</dd>
              </>
            )}
            {atual.pagador.cnpj !== atual.cnpj && (
              <>
                <dt className="text-muted-foreground">Cliente pagador</dt>
                <dd className="min-w-0 break-words">
                  {nomeDaLoja(atual.pagador)} <span className="tabular-nums text-muted-foreground">· {formatarCnpj(atual.pagador.cnpj)}</span>
                </dd>
              </>
            )}
          </dl>
        </div>

        {lojas.length > 1 && (
          <Command>
            <CommandInput placeholder="Buscar por nome, CNPJ ou código…" />
            <CommandList className="max-h-[min(18rem,50dvh)]">
              <CommandEmpty>Nenhuma loja encontrada.</CommandEmpty>
              {grupos.map((g) => (
                <CommandGroup key={g.titulo} heading={g.titulo}>
                  {g.lojas.map((l) => {
                    const ehAtual = l.cnpj === atual.cnpj;
                    return (
                      <CommandItem
                        key={l.cnpj}
                        /* O cmdk busca neste texto: nome, razão, CNPJ com e sem pontuação e o código. */
                        value={[nomeDaLoja(l), l.razaoSocial, l.cnpj, formatarCnpj(l.cnpj), l.codCliente ?? ""].join(" ")}
                        onSelect={() => escolher(l.cnpj)}
                        className="gap-2"
                      >
                        <Check className={cn("h-4 w-4 shrink-0", ehAtual ? "opacity-100" : "opacity-0")} />
                        <span className="min-w-0 flex-1">
                          <span className={cn("block truncate", ehAtual && "font-semibold")}>{nomeDaLoja(l)}</span>
                          <span className="block truncate text-xs text-muted-foreground tabular-nums">
                            {formatarCnpj(l.cnpj)}
                            {l.codCliente != null && ` · cód. ${l.codCliente}`}
                          </span>
                        </span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        )}

        <div className="border-t border-border p-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2"
            onClick={() => {
              setAberto(false);
              onAdicionarPagador();
            }}
          >
            <Plus className="h-4 w-4" />
            Adicionar cliente pagador
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
