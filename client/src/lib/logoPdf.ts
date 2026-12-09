/**
 * Logo colorido da OpenDesk para PDF gerado NO NAVEGADOR (padrão de `shared/pdfRelatorio.ts`).
 *
 * O SVG público é só um invólucro em volta de um PNG embutido (a mesma imagem que o servidor guarda em
 * `server/assets/logosEmail.ts`), então basta extrair o base64 — sem duplicar 92 KB no bundle. Carrega
 * uma vez por sessão; se falhar, o relatório sai sem o logo em vez de não sair.
 */

import type { LogoPdf } from "@shared/pdfRelatorio";

const ARQUIVO = "/logo-opendesk-dashboard.svg";
let pendente: Promise<LogoPdf | null> | null = null;

export async function carregarLogoPdf(): Promise<LogoPdf | null> {
  pendente ??= (async () => {
    try {
      const svg = await (await fetch(ARQUIVO)).text();
      const png = /base64,([A-Za-z0-9+/=]+)/.exec(svg)?.[1];
      const largura = Number(/<image[^>]*\swidth="([\d.]+)"/.exec(svg)?.[1]);
      const altura = Number(/<image[^>]*\sheight="([\d.]+)"/.exec(svg)?.[1]);
      if (!png || !largura || !altura) return null;
      return { png, proporcao: largura / altura };
    } catch {
      return null;
    }
  })();
  const logo = await pendente;
  if (!logo) pendente = null; // tenta de novo na próxima exportação
  return logo;
}
