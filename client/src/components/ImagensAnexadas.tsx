import { useState } from "react";
import { ImagePlus, X } from "lucide-react";

import { AttachmentPreview } from "./AttachmentPreview";
import { cn } from "@/lib/utils";
import type { ImagemSelecionada } from "@/hooks/useImagensColadas";

/**
 * As três peças visuais das **imagens do chamado**, para não haver duas tiras de miniatura
 * diferentes no portal:
 *
 * • `ImagensSelecionadas` — o que está para ser enviado (miniatura + remover);
 * • `BotaoEscolherImagem` — a entrada por arquivo (o outro caminho é o Ctrl+V no próprio campo);
 * • `GaleriaDeImagens` — o que já foi enviado (miniatura que abre em tela cheia).
 *
 * Tudo em miniatura quadrada de 64px (80 no `sm`): grande o bastante para reconhecer o print,
 * pequena o bastante para cinco delas não empurrarem o campo de texto para fora da tela do celular.
 */

const MINIATURA = "h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-lg border border-border object-cover";

export function ImagensSelecionadas({
  itens,
  onRemover,
  desabilitado,
}: {
  itens: ImagemSelecionada[];
  onRemover: (id: string) => void;
  desabilitado?: boolean;
}) {
  if (itens.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 pb-2">
      {itens.map((item) => (
        <div key={item.id} className="group relative">
          <img src={item.previewUrl} alt={item.arquivo.name} className={MINIATURA} />
          <button
            type="button"
            onClick={() => onRemover(item.id)}
            disabled={desabilitado}
            aria-label={`Remover ${item.arquivo.name}`}
            title="Remover"
            /* Alvo de 24px, sempre visível: no toque não existe hover, e um botão que só aparece
               ao passar o mouse seria invisível no celular. */
            className="absolute -right-1.5 -top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50"
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Botão que abre o seletor de arquivos — o caminho de sempre, para quem já tem o print salvo. */
export function BotaoEscolherImagem({
  onEscolher,
  desabilitado,
}: {
  onEscolher: (arquivos: FileList | null) => void;
  desabilitado?: boolean;
}) {
  return (
    <label
      title="Anexar imagem"
      aria-label="Anexar imagem"
      className={cn(
        "inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        desabilitado && "pointer-events-none opacity-50",
      )}
    >
      <ImagePlus size={16} />
      <input
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        className="hidden"
        disabled={desabilitado}
        onChange={(e) => {
          onEscolher(e.target.files);
          /* Zera para o mesmo arquivo poder ser escolhido de novo depois de removido. */
          e.target.value = "";
        }}
      />
    </label>
  );
}

export interface ImagemPublicada {
  id: number;
  fileName: string;
  fileUrl: string;
  mimeType?: string | null;
}

/**
 * Imagens já enviadas. A miniatura abre a visualização em tela cheia (`AttachmentPreview`, a mesma
 * dos anexos do chamado) em vez de abrir uma aba nova — o operador volta para o chamado com Esc,
 * sem perder o lugar na conversa.
 */
export function GaleriaDeImagens({
  imagens,
  className,
}: {
  imagens: ImagemPublicada[];
  className?: string;
}) {
  const [aberta, setAberta] = useState<ImagemPublicada | null>(null);

  if (imagens.length === 0) return null;

  return (
    <>
      <div className={cn("flex flex-wrap gap-2", className)}>
        {imagens.map((img) => (
          <button
            key={img.id}
            type="button"
            onClick={() => setAberta(img)}
            title={`Abrir ${img.fileName}`}
            className="rounded-lg transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <img src={img.fileUrl} alt={img.fileName} className={MINIATURA} loading="lazy" />
          </button>
        ))}
      </div>

      {aberta && (
        <AttachmentPreview
          fileUrl={aberta.fileUrl}
          fileName={aberta.fileName}
          mimeType={aberta.mimeType}
          onClose={() => setAberta(null)}
        />
      )}
    </>
  );
}
