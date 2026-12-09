import { useState } from "react";
import { ImageOff } from "lucide-react";

import { AttachmentPreview } from "@/components/AttachmentPreview";

/**
 * Imagem dentro de uma mensagem do chat: miniatura que abre em tela cheia.
 *
 * Usa a MESMA visualização dos anexos do chamado (`AttachmentPreview`, com zoom e baixar) em vez de
 * abrir uma aba nova — a pessoa fecha com Esc e volta para a conversa no ponto em que estava.
 *
 * Existe como componente próprio porque as duas pontas do chat (quem pede e quem atende) renderizam
 * a mesma mensagem, e duplicar a miniatura garantiria que uma delas ficasse para trás.
 */
export default function MensagemImagem({
  url,
  nome,
}: {
  url: string;
  nome?: string | null;
}) {
  const [aberta, setAberta] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const rotulo = nome || "Imagem";

  /*
    Imagem que não carrega (anexo expirado, storage fora do ar) vira um AVISO pequeno, e não o
    ícone de imagem quebrada do navegador — ele vinha do tamanho do `max-h-48`, um retângulo cinza
    de 190px no meio da conversa, e não dizia o que tinha acontecido. Clicar também não ajuda: a
    visualização em tela cheia abriria a mesma URL, então aqui não há botão.
  */
  if (falhou) {
    return (
      <span className="flex items-center gap-1.5 py-0.5 text-xs italic opacity-70">
        <ImageOff className="h-3.5 w-3.5 shrink-0" />
        Imagem indisponível
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        title={`Abrir ${rotulo}`}
        className="block min-w-0 overflow-hidden rounded-md transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {/* Teto de altura para um print de tela inteira não empurrar a conversa para longe. */}
        <img
          src={url}
          alt={rotulo}
          loading="lazy"
          onError={() => setFalhou(true)}
          className="max-h-48 w-auto max-w-full object-contain"
        />
      </button>

      {aberta && (
        <AttachmentPreview
          fileUrl={url}
          fileName={rotulo}
          mimeType="image/*"
          onClose={() => setAberta(false)}
        />
      )}
    </>
  );
}
