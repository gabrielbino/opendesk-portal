import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";

/**
 * Peças de layout de FORMULÁRIO longo (modal de cadastro/edição) — o padrão "um quadro só":
 *
 *   <FormSecoes>
 *     <FormSecao titulo="Geral" descricao="…">
 *       <FormCampo label="Nome" htmlFor="nome"><Input id="nome" … /></FormCampo>
 *     </FormSecao>
 *     <FormSecao titulo="Listas" acoes={<Button …>Adicionar</Button>}>…</FormSecao>
 *   </FormSecoes>
 *
 * Seções separadas por LINHA (`divide-y`) e título, nunca por card com borda: card dentro de
 * modal vira caixa dentro de caixa, e cada nível come 24px de largura justamente no celular.
 * Borda fica reservada ao que é ITEM repetível (ex.: cada lista de uma integração).
 */

/** Contêiner das seções: a linha entre elas sai daqui, não de cada seção. */
export function FormSecoes({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("divide-y", className)}>{children}</div>;
}

export function FormSecao({
  titulo,
  descricao,
  acoes,
  className,
  children,
}: {
  titulo: ReactNode;
  descricao?: ReactNode;
  /** Botão no canto do título (ex.: "Adicionar lista"). Quebra para baixo em tela estreita. */
  acoes?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("space-y-4 py-5 first:pt-0 last:pb-0", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
          {descricao && <p className="mt-0.5 text-xs text-muted-foreground">{descricao}</p>}
        </div>
        {acoes && <div className="shrink-0">{acoes}</div>}
      </div>
      {children}
    </section>
  );
}

/** Rótulo em cima, controle, dica embaixo. `htmlFor` liga o clique do rótulo ao campo. */
export function FormCampo({
  label,
  htmlFor,
  dica,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  dica?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </Label>
      {children}
      {dica && <p className="text-xs text-muted-foreground">{dica}</p>}
    </div>
  );
}

/**
 * Liga/desliga em linha: título + explicação à esquerda, switch à direita. A linha inteira é o
 * alvo de toque (é um `<label>`), então o switch pode ficar no tamanho dele.
 */
export function FormInterruptor({
  titulo,
  descricao,
  controle,
}: {
  titulo: ReactNode;
  descricao?: ReactNode;
  /** O `<Switch>`. Não precisa de `id`: o próprio componente é o `<label>` dele. */
  controle: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{titulo}</span>
        {descricao && <span className="mt-0.5 block text-xs text-muted-foreground">{descricao}</span>}
      </span>
      <span className="shrink-0">{controle}</span>
    </label>
  );
}
