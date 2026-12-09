import type { ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * **Modal de "Regras" padrão dos painéis** — casca única (antes duplicada byte a byte em
 * Superestocados, Rupturas, Pescador e Validades Curtas).
 *
 * Estrutura: cabeçalho sticky com título + botão fechar, descrição acessível (sr-only) e corpo
 * rolável. Cada painel só escreve o CONTEÚDO — em `RulesSection`, com `RuleItem` para os pares
 * rótulo/valor e `Separator` entre seções.
 *
 * ```tsx
 * <RulesModal open={open} onOpenChange={setOpen} title="Regras do Painel X" description="…">
 *   <RulesSection title="O que o painel mostra">…</RulesSection>
 *   <Separator />
 *   <RulesSection title="Como os números são calculados">
 *     <RuleItem label="Cobertura" value="estoque ÷ venda média" description="…" />
 *   </RulesSection>
 * </RulesModal>
 * ```
 *
 * Abre pelo botão "Regras" do `PanelHeaderActions` — não crie botão avulso no header.
 */
export interface RulesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Descrição acessível (lida por leitor de tela; não aparece na tela). */
  description: string;
  children: ReactNode;
}

export default function RulesModal({
  open,
  onOpenChange,
  title,
  description,
  children,
}: RulesModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        padded={false}
        className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col gap-0 overflow-hidden"
      >
        {/* Cabeçalho fixo. O X vem do próprio `DialogContent` (padrão do projeto, com foco visível
            e rótulo de leitor de tela) — antes havia um segundo botão aqui, e a modal aparecia com
            DOIS X. O `pr-10` reserva o espaço dele para o título não passar por baixo. */}
        <div className="shrink-0 border-b bg-card px-4 py-4 pr-10 sm:px-6 sm:pr-12">
          <DialogTitle className="text-base font-semibold leading-tight sm:text-lg">
            {title}
          </DialogTitle>
        </div>

        <DialogHeader className="sr-only">
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {/* Conteúdo rolável */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div className="space-y-5 text-sm">{children}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Seção do corpo da modal (título + conteúdo). */
export function RulesSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** Par rótulo/valor com explicação — o cartão padrão dentro das modais de regras. */
export function RuleItem({
  label,
  value,
  description,
}: {
  label: string;
  value: string;
  description: string;
}) {
  return (
    <div className="rounded-md border border-border bg-muted/30 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground sm:text-sm">{label}</span>
        <span className="shrink-0 rounded bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary sm:text-xs">
          {value}
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground sm:text-xs">
        {description}
      </p>
    </div>
  );
}
