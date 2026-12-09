/**
 * Redimensiona imagem escolhida pelo usuário, no NAVEGADOR, devolvendo um data URI.
 *
 * Por que no cliente: as imagens que o portal guarda em banco (foto de perfil, marca do e-mail)
 * moram em colunas `TEXT`, que comportam 64 KB. Mandar o arquivo original para o servidor decidir
 * significaria trafegar (e recusar) megabytes que nunca caberiam.
 *
 * Dois ajustes, porque os dois consumidores querem coisas opostas:
 * - **cobrir**: preenche a caixa e recorta o excesso — foto de perfil, que é sempre quadrada;
 * - **conter**: cabe inteira na caixa, preservando a proporção — marca, que não pode ser cortada.
 */

export type AjusteImagem = "cobrir" | "conter";

export type OpcoesImagem = {
  /** Lado maior da caixa, em pixels. */
  largura: number;
  /** Altura da caixa. Ausente = derivada da proporção da imagem (só faz sentido com "conter"). */
  altura?: number;
  ajuste: AjusteImagem;
  /** `image/png` preserva transparência; `image/jpeg` é menor para foto. */
  formato: "image/png" | "image/jpeg";
  /** Só para JPEG. */
  qualidade?: number;
};

export async function arquivoParaDataUri(file: File, opcoes: OpcoesImagem): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = document.createElement("img");
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Imagem inválida"));
      img.src = url;
    });

    const proporcao = img.width / img.height || 1;
    /* Nunca AMPLIA: esticar um logo pequeno só produziria borrão e bytes. */
    const largura = Math.min(opcoes.largura, img.width);
    const altura = opcoes.altura ?? Math.round(largura / proporcao);

    const canvas = document.createElement("canvas");
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas indisponível");

    const escala =
      opcoes.ajuste === "cobrir"
        ? Math.max(largura / img.width, altura / img.height)
        : Math.min(largura / img.width, altura / img.height);
    const w = img.width * escala;
    const h = img.height * escala;
    ctx.drawImage(img, (largura - w) / 2, (altura - h) / 2, w, h);

    return canvas.toDataURL(opcoes.formato, opcoes.qualidade);
  } finally {
    URL.revokeObjectURL(url);
  }
}
