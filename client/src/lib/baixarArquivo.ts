/**
 * **Download de arquivo gerado no servidor** — o par cliente do padrão de export do projeto.
 *
 * Os endpoints `*.exportXlsx` (Superestocados, Rupturas, Validades Curtas, Formação de Preço)
 * devolvem `{ base64, filename }`; converter isso em download exige base64 → bytes → Blob → link
 * temporário, sempre igual. Estava copiado em cada painel (~15 linhas), então virou função única:
 * export novo chama uma linha.
 */

/** MIME do .xlsx — o padrão, já que todo export do projeto é planilha. */
export const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Baixa um arquivo que veio em base64.
 *
 * O `URL.revokeObjectURL` no fim não é detalhe: sem ele o Blob fica retido na memória da aba até o
 * reload — e um painel de estoque exporta muitas vezes numa sessão.
 */
export function baixarBase64(base64: string, filename: string, mime: string = MIME_XLSX): void {
  const bytes = atob(base64);
  const buffer = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
  baixarBlob(new Blob([buffer], { type: mime }), filename);
}

/** Baixa um arquivo de TEXTO que veio pronto (ex.: o XML de uma nota fiscal). */
export function baixarTexto(conteudo: string, filename: string, mime: string): void {
  baixarBlob(new Blob([conteudo], { type: mime }), filename);
}

function baixarBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
