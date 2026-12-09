/**
 * Regras puras das **imagens do chamado** — o que entra, quanto pode pesar e como se chama.
 *
 * Ficam aqui, fora do React e fora do servidor, porque as duas pontas precisam da MESMA resposta:
 * o navegador valida antes de subir (para o operador saber na hora, não depois do upload) e o
 * servidor valida de novo antes de gravar (o cliente é só conveniência, nunca a guarda). Uma lista
 * de tipos em cada lado divergiria no primeiro formato novo.
 *
 * Testadas em `server/suporteAnexos.test.ts`.
 */

/**
 * Formatos aceitos. É uma **lista fechada**, não `image/*`.
 *
 * ⚠️ `image/svg+xml` fica de fora de propósito e não é implicância de formato: SVG é XML com
 * `<script>` dentro, e o anexo é servido pelo próprio domínio do portal (`/local-storage/…`) — um
 * SVG "de tela de erro" colado num chamado rodaria script na sessão de quem abrisse o anexo. Os
 * quatro formatos abaixo são dados, não documento executável.
 */
export const TIPOS_IMAGEM = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export type TipoImagem = (typeof TIPOS_IMAGEM)[number];

/** Teto por imagem. Print de tela cheia em PNG passa longe disso; vídeo e PDF não são imagem. */
export const LIMITE_IMAGEM_MB = 10;

/**
 * Quantas imagens por comentário.
 *
 * Não é limite de banco: é de leitura. Comentário com 20 prints vira rolagem, e quem precisa de 20
 * está descrevendo outro problema — que merece outro chamado ou os anexos do chamado, à direita.
 */
export const MAX_IMAGENS_POR_COMENTARIO = 5;

const EXTENSAO_POR_TIPO: Record<TipoImagem, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/** O tipo declarado é uma imagem que aceitamos? */
export function ehImagem(mime: string | null | undefined): mime is TipoImagem {
  return TIPOS_IMAGEM.includes((mime ?? "").toLowerCase().trim() as TipoImagem);
}

/** Extensão do arquivo a partir do tipo. Cai em "png" para tipo desconhecido (nunca sem extensão). */
export function extensaoDoMime(mime: string | null | undefined): string {
  const t = (mime ?? "").toLowerCase().trim();
  return ehImagem(t) ? EXTENSAO_POR_TIPO[t] : "png";
}

/**
 * Nome de uma imagem vinda da **área de transferência**.
 *
 * ⚠️ Print colado chega SEMPRE como "image.png" — o navegador não conhece outro nome. Colar três
 * numa conversa deixaria três "image.png" indistinguíveis na lista de anexos e na pasta do storage.
 * O carimbo de data/hora dá identidade sem depender do usuário digitar nada.
 */
export function nomeDaImagemColada(quando: Date, mime: string | null | undefined): string {
  const d = (n: number, casas = 2) => String(n).padStart(casas, "0");
  /* O carimbo só diferencia prints no nome do arquivo; a hora de quem colou basta. */
  const carimbo =
    `${quando.getFullYear()}-${d(quando.getMonth() + 1)}-${d(quando.getDate())}` + // fuso-ok: nome de arquivo
    `-${d(quando.getHours())}${d(quando.getMinutes())}${d(quando.getSeconds())}` + // fuso-ok: nome de arquivo
    `-${d(quando.getMilliseconds(), 3)}`;
  return `colado-${carimbo}.${extensaoDoMime(mime)}`;
}

export interface ImagemCandidata {
  mime: string | null | undefined;
  /** Bytes. */
  tamanho: number;
}

/**
 * Por que esta imagem NÃO pode entrar — ou `null` quando pode.
 *
 * Devolve a frase pronta, em pt-BR, porque a mensagem é parte da regra: "tipo não suportado" sem
 * dizer quais são aceitos obriga o operador a adivinhar tentando.
 */
export function motivoParaRecusar(
  imagem: ImagemCandidata,
  jaAnexadas = 0,
  max = MAX_IMAGENS_POR_COMENTARIO,
): string | null {
  if (jaAnexadas >= max) {
    return `Máximo de ${max} imagens por comentário.`;
  }
  if (!ehImagem(imagem.mime)) {
    return "Formato não suportado. Use PNG, JPEG, GIF ou WebP.";
  }
  if (imagem.tamanho > LIMITE_IMAGEM_MB * 1024 * 1024) {
    return `Imagem acima de ${LIMITE_IMAGEM_MB} MB.`;
  }
  return null;
}
