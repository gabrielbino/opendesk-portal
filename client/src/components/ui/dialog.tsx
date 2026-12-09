import { cn } from "@/lib/utils";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";

// Context to track composition state across dialog children
const DialogCompositionContext = React.createContext<{
  isComposing: () => boolean;
  setComposing: (composing: boolean) => void;
  justEndedComposing: () => boolean;
  markCompositionEnd: () => void;
}>({
  isComposing: () => false,
  setComposing: () => {},
  justEndedComposing: () => false,
  markCompositionEnd: () => {},
});

export const useDialogComposition = () =>
  React.useContext(DialogCompositionContext);

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const composingRef = React.useRef(false);
  const justEndedRef = React.useRef(false);
  const endTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const contextValue = React.useMemo(
    () => ({
      isComposing: () => composingRef.current,
      setComposing: (composing: boolean) => {
        composingRef.current = composing;
      },
      justEndedComposing: () => justEndedRef.current,
      markCompositionEnd: () => {
        justEndedRef.current = true;
        if (endTimerRef.current) {
          clearTimeout(endTimerRef.current);
        }
        endTimerRef.current = setTimeout(() => {
          justEndedRef.current = false;
        }, 150);
      },
    }),
    []
  );

  return (
    <DialogCompositionContext.Provider value={contextValue}>
      <DialogPrimitive.Root data-slot="dialog" {...props} />
    </DialogCompositionContext.Provider>
  );
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  );
}

DialogOverlay.displayName = "DialogOverlay";

function DialogContent({
  className,
  children,
  showCloseButton = true,
  padded = true,
  onEscapeKeyDown,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  /**
   * Padding interno padrão (`p-4 sm:p-6`). Passe `false` quando a modal desenha as próprias faixas
   * — cabeçalho fixo, corpo rolável, seções de ponta a ponta.
   *
   * ⚠️ Existe como PROP, e não "passe `p-0` no className", por causa de uma pegadinha do `twMerge`:
   * `p-0` sobrescreve `p-4`, mas **não** `sm:p-6` — variante com prefixo é outro grupo. O padding
   * voltava no desktop e a modal ficava com uma moldura vazia em volta do conteúdo.
   */
  padded?: boolean;
}) {
  const { isComposing } = useDialogComposition();

  const handleEscapeKeyDown = React.useCallback(
    (e: KeyboardEvent) => {
      // Check both the native isComposing property and our context state
      // This handles Safari's timing issues with composition events
      const isCurrentlyComposing = (e as any).isComposing || isComposing();

      // If IME is composing, prevent dialog from closing
      if (isCurrentlyComposing) {
        e.preventDefault();
        return;
      }

      // Call user's onEscapeKeyDown if provided
      onEscapeKeyDown?.(e);
    },
    [isComposing, onEscapeKeyDown]
  );

  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          /* Base de TODA modal do projeto.
             ─── Mobile-first ─────────────────────────────────────────────────────────────────
             • `max-w-[calc(100%-2rem)]` → 1rem de folga em cada lado, uma margem só até a borda
               da tela (sem card dentro de card);
             • `max-h-[calc(100dvh-2rem)]` + rolagem → conteúdo alto NUNCA sai da tela. É `dvh`,
               não `vh`: no celular a barra do navegador entra e sai, e `vh` mediria a tela toda,
               deixando o rodapé da modal embaixo da barra;
             • `overscroll-contain` → rolar dentro da modal não arrasta a página atrás;
             • padding menor no celular (`p-4`), o do desktop a partir do `sm:`.
             Modal que gerencia a própria rolagem (cabeçalho fixo + corpo rolável) sobrescreve com
             `flex flex-col p-0 overflow-hidden` — o `twMerge` do `cn` resolve o conflito. */
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto overscroll-contain rounded-lg border shadow-lg duration-200 sm:max-w-lg",
          padded && "p-4 sm:p-6",
          className
        )}
        onEscapeKeyDown={handleEscapeKeyDown}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  );
}

/* ─── Modal com CABEÇALHO fixo + CORPO rolável + RODAPÉ fixo ───────────────────────────────────
 *
 * Estrutura (DialogContent com `padded={false}` e `flex flex-col gap-0 overflow-hidden`):
 *
 *   <DialogContent padded={false} className="flex flex-col gap-0 overflow-hidden …">
 *     <div className="shrink-0 border-b …">cabeçalho</div>
 *     <DialogComRodape>
 *       <DialogCorpo>…conteúdo, inclusive formulários…</DialogCorpo>
 *       <DialogRodapeAlvo />
 *     </DialogComRodape>
 *   </DialogContent>
 *
 * Um formulário DENTRO do corpo entrega os botões com <NoRodapeDaModal>…</NoRodapeDaModal>: eles
 * aparecem na faixa fixa (portal do React — eventos e contexto seguem os do formulário). Fora de
 * uma modal assim, o mesmo formulário mostra os botões no próprio lugar.
 *
 * ⚠️ Por que o rodapé é uma FAIXA PRÓPRIA, fora da rolagem, e não `sticky bottom-0` dentro dela
 * (out/2026, Monitor de Integrações): o sticky dentro do corpo dependia de anular o padding do
 * contêiner com margem negativa — cada modal tem o seu, e quando a conta não fechava o conteúdo
 * aparecia POR BAIXO do rodapé. Faixa irmã do corpo não depende de nada disso. Há trava em
 * `server/uiConvencoes.test.ts` contra `sticky bottom-0` voltar.
 */

const RodapeDaModalContext = React.createContext<{
  alvo: HTMLDivElement | null;
  setAlvo: (el: HTMLDivElement | null) => void;
} | null>(null);

/** Liga o corpo ao rodapé fixo da modal (não desenha nada). */
function DialogComRodape({ children }: { children: React.ReactNode }) {
  const [alvo, setAlvo] = React.useState<HTMLDivElement | null>(null);
  const valor = React.useMemo(() => ({ alvo, setAlvo }), [alvo]);
  return <RodapeDaModalContext.Provider value={valor}>{children}</RodapeDaModalContext.Provider>;
}

/** A área que ROLA. `min-h-0` é o que deixa o item flex encolher e rolar em vez de estourar. */
function DialogCorpo({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-corpo"
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6", className)}
      {...props}
    />
  );
}

/** Faixa FIXA na base da modal. Pode receber filhos diretos ou os de um `NoRodapeDaModal`. */
function DialogRodape({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-rodape"
      className={cn("shrink-0 border-t bg-background px-4 py-3 sm:px-6", className)}
      {...props}
    />
  );
}

/**
 * O lugar do rodapé fixo para quem entrega os botões por `NoRodapeDaModal`. Vazio, some
 * (`empty:hidden`) — na visualização, sem botões, a modal não ganha uma faixa em branco.
 */
function DialogRodapeAlvo({ className }: { className?: string }) {
  const ctx = React.useContext(RodapeDaModalContext);
  return <DialogRodape ref={ctx?.setAlvo} className={cn("empty:hidden", className)} />;
}

/**
 * Entrega os filhos ao rodapé fixo da modal em volta. Sem modal com rodapé (`DialogComRodape`),
 * renderiza no próprio lugar — o mesmo formulário serve dentro e fora de modal.
 */
function NoRodapeDaModal({ children }: { children: React.ReactNode }) {
  const ctx = React.useContext(RodapeDaModalContext);
  if (!ctx) return <div className="pt-2">{children}</div>;
  /* Primeiro render: o alvo ainda não montou — um quadro sem os botões, nunca no lugar errado. */
  if (!ctx.alvo) return null;
  return createPortal(children, ctx.alvo);
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogComRodape,
  DialogContent,
  DialogCorpo,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogRodape,
  DialogRodapeAlvo,
  DialogTitle,
  DialogTrigger,
  NoRodapeDaModal
};

