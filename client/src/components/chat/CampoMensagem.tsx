import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/**
 * **Campo de mensagem do chat** — cresce com o texto e só então rola, como no WhatsApp.
 *
 * Era um `<Input>` de uma linha: um texto longo rolava na horizontal e a pessoa **não enxergava o
 * que tinha escrito** — relia empurrando o cursor para os lados. Aqui a caixa sobe linha a linha
 * até um teto e, passando dele, ganha rolagem vertical: o campo nunca engole a conversa.
 *
 * ⚠️ **Enter envia, Shift+Enter quebra linha** — a convenção de chat. Sem isso, um `<textarea>`
 * quebraria linha no Enter e a mensagem nunca sairia pelo teclado.
 */

/** Altura de uma linha (px) — casa com `text-sm` + o padding vertical do campo. */
const ALTURA_LINHA = 20;

/**
 * Teto em linhas. Seis é onde a caixa ainda deixa a conversa visível num painel de ~600px; acima
 * disso o campo passaria a competir com o que se está lendo, que é o oposto do que ele serve.
 */
const MAX_LINHAS = 6;

export interface CampoMensagemProps {
  value: string;
  onChange: (valor: string) => void;
  /** Enter sem Shift. */
  onEnviar: () => void;
  onPaste?: React.ClipboardEventHandler<HTMLTextAreaElement>;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export interface CampoMensagemHandle {
  focus: () => void;
}

const CampoMensagem = forwardRef<CampoMensagemHandle, CampoMensagemProps>(function CampoMensagem(
  { value, onChange, onEnviar, onPaste, placeholder, disabled, className },
  ref,
) {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => areaRef.current?.focus() }), []);

  /**
   * Mede e ajusta a altura a cada mudança do texto.
   *
   * ⚠️ Zerar a altura antes de ler o `scrollHeight` é obrigatório: sem isso a caixa só **cresce** —
   * `scrollHeight` nunca diminui enquanto o elemento estiver alto o bastante para caber o conteúdo,
   * então apagar o texto deixaria o campo esticado.
   *
   * `useLayoutEffect` (e não `useEffect`) porque a medição acontece ANTES da pintura: com o efeito
   * comum, cada tecla pisca a caixa no tamanho antigo.
   */
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const teto = ALTURA_LINHA * MAX_LINHAS;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, teto)}px`;
    /* A rolagem só aparece ao bater no teto — antes disso uma barra cinza no campo de uma linha
       seria ruído permanente. */
    el.style.overflowY = el.scrollHeight > teto ? "auto" : "hidden";
  }, [value]);

  return (
    <textarea
      ref={areaRef}
      rows={1}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onPaste={onPaste}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          onEnviar();
        }
      }}
      className={cn(
        /* Mesma moldura do `ui/input` do projeto, para o campo não destoar do resto do portal. */
        "flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm",
        "placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        /* `resize-none`: quem decide a altura é o conteúdo, não o puxador do navegador — que, num
           painel flutuante, deixaria o campo maior que a janela. */
        "resize-none leading-5 overscroll-contain",
        className,
      )}
    />
  );
});

export default CampoMensagem;
