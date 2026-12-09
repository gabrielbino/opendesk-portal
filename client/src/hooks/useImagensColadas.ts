import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  MAX_IMAGENS_POR_COMENTARIO,
  ehImagem,
  motivoParaRecusar,
  nomeDaImagemColada,
} from "@shared/suporteAnexos";

/**
 * **Imagens coladas ou escolhidas** — o hook por trás de "Ctrl+V no comentário".
 *
 * Existe porque anexar um print é o gesto mais comum do suporte e o caminho até aqui era: salvar a
 * captura em arquivo, achar o arquivo, clicar em "Escolher arquivos", selecionar. Colar resolve em
 * um toque — e é o mesmo gesto que as pessoas já usam no WhatsApp e no Teams.
 *
 * ─── Dois caminhos, de propósito ───────────────────────────────────────────────────────────────
 * • **`aoColar`** (Ctrl+V sobre o campo) é o caminho confiável: o evento `paste` traz o arquivo
 *   junto e funciona em todo navegador, sem permissão nenhuma.
 * • **`adicionar`** cobre o seletor de arquivos e o arrastar-e-soltar.
 *
 * ⚠️ Houve um terceiro: um **botão de colar** sobre `navigator.clipboard.read()`. Saiu em set/2026,
 * a pedido — o próprio placeholder do campo já ensina o Ctrl+V, e um botão que repete uma instrução
 * escrita ao lado dele só ocupa espaço na barra. Se um dia voltar, lembre do motivo de ele ser
 * condicional: a API só existe em contexto seguro, então o botão tinha de sumir onde ela não
 * existe, em vez de falhar calado.
 *
 * O upload NÃO acontece aqui: o hook só junta e valida. Quem envia é `enviarImagensDoChamado`, na
 * hora de submeter — assim quem desiste do comentário não deixa arquivo no storage.
 */

export interface ImagemSelecionada {
  /** Chave de lista — o nome não serve, dois prints podem colidir. */
  id: string;
  arquivo: File;
  /** `objectURL` para a miniatura. Revogado ao remover e ao desmontar. */
  previewUrl: string;
}

export interface UseImagensColadas {
  itens: ImagemSelecionada[];
  /** Arquivos vindos do seletor, do arrastar-e-soltar ou de qualquer outra origem. */
  adicionar: (arquivos: readonly File[]) => void;
  remover: (id: string) => void;
  limpar: () => void;
  /** Ligar no `onPaste` do campo de texto. Texto puro segue o caminho normal. */
  aoColar: (evento: React.ClipboardEvent) => void;
  /** Quantas ainda cabem — alimenta o `disabled` do botão. */
  restantes: number;
}

export function useImagensColadas(max = MAX_IMAGENS_POR_COMENTARIO): UseImagensColadas {
  const [itens, setItens] = useState<ImagemSelecionada[]>([]);
  /* Os object URLs precisam ser revogados mesmo que o componente suma no meio — a ref sobrevive ao
     fechamento das closures e é o que a limpeza de desmontagem enxerga. */
  const urlsRef = useRef<Set<string>>(new Set());

  useEffect(
    () => () => {
      urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      urlsRef.current.clear();
    },
    [],
  );

  const adicionar = useCallback(
    (arquivos: readonly File[]) => {
      setItens((atuais) => {
        const proximos = [...atuais];
        for (const arquivo of arquivos) {
          const motivo = motivoParaRecusar(
            { mime: arquivo.type, tamanho: arquivo.size },
            proximos.length,
            max,
          );
          if (motivo) {
            toast.error(motivo);
            continue;
          }
          const previewUrl = URL.createObjectURL(arquivo);
          urlsRef.current.add(previewUrl);
          proximos.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            arquivo,
            previewUrl,
          });
        }
        return proximos.length === atuais.length ? atuais : proximos;
      });
    },
    [max],
  );

  const remover = useCallback((id: string) => {
    setItens((atuais) => {
      const alvo = atuais.find((i) => i.id === id);
      if (alvo) {
        URL.revokeObjectURL(alvo.previewUrl);
        urlsRef.current.delete(alvo.previewUrl);
      }
      return atuais.filter((i) => i.id !== id);
    });
  }, []);

  const limpar = useCallback(() => {
    setItens((atuais) => {
      atuais.forEach((i) => {
        URL.revokeObjectURL(i.previewUrl);
        urlsRef.current.delete(i.previewUrl);
      });
      return atuais.length === 0 ? atuais : [];
    });
  }, []);

  const aoColar = useCallback(
    (evento: React.ClipboardEvent) => {
      const encontradas = imagensDoEventoDeColagem(evento.clipboardData);
      if (encontradas.length === 0) return; // texto: deixa o campo colar normalmente
      /* Só agora: um `preventDefault` incondicional quebraria o Ctrl+V de texto. */
      evento.preventDefault();
      adicionar(encontradas);
    },
    [adicionar],
  );

  return {
    itens,
    adicionar,
    remover,
    limpar,
    aoColar,
    restantes: Math.max(0, max - itens.length),
  };
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
   As duas fontes de imagem, sem estado — usáveis fora do hook (ex.: um formulário que já mantém
   a própria lista de arquivos, como a abertura de chamado).
   ══════════════════════════════════════════════════════════════════════════════════════════════ */

/**
 * Imagens dentro de um evento de colagem. Lista vazia = não havia imagem (colagem de texto).
 *
 * ⚠️ Lê `files` E `items`: alguns navegadores entregam a captura de tela só em `items`. E renomeia
 * tudo, porque print colado chega SEMPRE como "image.png" — três colagens dariam três homônimos.
 */
export function imagensDoEventoDeColagem(dados: DataTransfer | null): File[] {
  if (!dados) return [];

  const encontradas: File[] = [];
  for (const arquivo of Array.from(dados.files)) {
    if (ehImagem(arquivo.type)) encontradas.push(arquivo);
  }
  if (encontradas.length === 0) {
    for (const item of Array.from(dados.items)) {
      if (item.kind !== "file" || !ehImagem(item.type)) continue;
      const arquivo = item.getAsFile();
      if (arquivo) encontradas.push(arquivo);
    }
  }

  return encontradas.map(
    (a) => new File([a], nomeDaImagemColada(new Date(), a.type), { type: a.type }),
  );
}

/**
 * Metadados de uma imagem já no storage — o que o servidor precisa para gravar o anexo. Sem a URL:
 * quem registra (comentário, chat) manda a CHAVE, e o servidor confere a pasta e monta a URL.
 */
export interface ImagemEnviada {
  fileName: string;
  fileKey: string;
  mimeType: string;
  fileSize: number;
}

/**
 * Onde a imagem vai morar no storage. O servidor decide a pasta a partir de QUAL id veio — quem
 * chama não escolhe caminho.
 */
export type EscopoDeUpload = { ticketId: number } | { conversationId: number };

/**
 * Sobe as imagens para o storage e devolve os metadados.
 *
 * Fica fora do hook porque é o passo do ENVIO, não da seleção: roda uma vez, no submit, e quem
 * desiste no meio não deixa arquivo para trás.
 */
export async function enviarImagens(
  escopo: EscopoDeUpload,
  itens: ImagemSelecionada[],
): Promise<ImagemEnviada[]> {
  const enviadas: ImagemEnviada[] = [];

  for (const item of itens) {
    const base64 = await lerComoBase64(item.arquivo);
    const resposta = await fetch("/api/upload-attachment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: item.arquivo.name,
        fileData: base64,
        mimeType: item.arquivo.type,
        ...escopo,
      }),
    });
    if (!resposta.ok) {
      throw new Error(`Falha ao enviar ${item.arquivo.name}`);
    }
    const { fileKey } = await resposta.json();
    enviadas.push({
      fileName: item.arquivo.name,
      fileKey,
      mimeType: item.arquivo.type,
      fileSize: item.arquivo.size,
    });
  }

  return enviadas;
}

/** Arquivo → base64 puro (sem o prefixo `data:mime;base64,`, que o servidor não espera). */
function lerComoBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] ?? "");
    leitor.onerror = () => reject(leitor.error ?? new Error("Falha ao ler o arquivo"));
    leitor.readAsDataURL(arquivo);
  });
}
