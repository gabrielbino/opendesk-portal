import { useCallback, useState, type ReactNode } from "react";

import ConfirmDialog from "@/components/ConfirmDialog";

/**
 * **Confirmação de ação** com a ergonomia do `window.confirm` e a modal do projeto.
 *
 * Existe por um motivo concreto: o `ConfirmDialog` já era o padrão, mas usá-lo custava uma peça de
 * estado (`{id, nome} | null`), um `onOpenChange` e doze linhas de JSX **em cada tela** — enquanto
 * o `window.confirm` custava um `if`. Foi por isso que o atalho errado sobreviveu em 8 telas mesmo
 * proibido no CLAUDE.md. Com o gancho, o caminho certo passa a ser o mais curto:
 *
 *     const confirmacao = useConfirmacao();
 *     …
 *     onClick={() => confirmacao.confirmar({
 *       title: `Excluir o produto "${nome}"?`,
 *       description: "Não dá para desfazer.",
 *       confirmLabel: "Excluir",
 *       destructive: true,
 *       onConfirm: () => excluir.mutateAsync({ id }),
 *     })}
 *     …
 *     {confirmacao.dialogo}   ← uma vez, em qualquer lugar do JSX
 *
 * ⚠️ Passe `onConfirm` que **devolve promessa** (`mutateAsync`, não `mutate`): é o que faz o botão
 * mostrar carregando e a modal fechar só no sucesso. Se a promessa rejeitar, a modal fica aberta e
 * quem mostra o erro é o `onError` da mutation.
 */
export interface PedidoConfirmacao {
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Vermelho de ação perigosa — para exclusões. */
  destructive?: boolean;
  /**
   * O que fazer ao confirmar. O retorno é ignorado — é `unknown` e não `Promise<void>` justamente
   * para `onConfirm: () => excluir.mutateAsync({ id })` compilar: `mutateAsync` devolve o resultado
   * da mutation, e exigir `void` obrigaria a embrulhar tudo em `async () => { await … }`.
   */
  onConfirm: () => unknown;
}

export interface UseConfirmacao {
  /** Abre a confirmação. Só age se o usuário confirmar. */
  confirmar: (pedido: PedidoConfirmacao) => void;
  /** Renderize UMA vez no JSX da tela (fica invisível enquanto não há o que confirmar). */
  dialogo: ReactNode;
}

export function useConfirmacao(): UseConfirmacao {
  /*
    Duas peças de estado, e não uma: o `aberto` fecha a modal, mas o `pedido` fica.
    Limpar o pedido no fechamento apagaria o título e a descrição DURANTE a animação de saída — a
    modal sumiria em branco, que parece falha.
  */
  const [pedido, setPedido] = useState<PedidoConfirmacao | null>(null);
  const [aberto, setAberto] = useState(false);

  const confirmar = useCallback((proximo: PedidoConfirmacao) => {
    setPedido(proximo);
    setAberto(true);
  }, []);

  const dialogo = (
    <ConfirmDialog
      open={aberto}
      onOpenChange={setAberto}
      title={pedido?.title ?? ""}
      description={pedido?.description}
      confirmLabel={pedido?.confirmLabel}
      cancelLabel={pedido?.cancelLabel}
      destructive={pedido?.destructive}
      onConfirm={async () => {
        await pedido?.onConfirm();
      }}
    />
  );

  return { confirmar, dialogo };
}
