/**
 * Texto de um PDF, LOCAL — `pdfjs-dist` (a biblioteca de PDF da Mozilla) rodando no próprio
 * servidor, sem serviço externo. Devolve as LINHAS na ordem de leitura, reconstruídas pela posição
 * de cada trecho na página (o PDF guarda pedaços soltos, não linhas).
 *
 * Existe para a leitura do contrato de repasse (`shared/repassesExtracao.ts`) — ver
 * docs/repasses-handoff.md. Reutilizável por qualquer módulo que precise do texto de um PDF.
 *
 * Segurança: versão ≥ 4.2.67 (a CVE-2024-4367, execução de código via fonte embutida, usava o
 * caminho de `eval` que a v6 nem tem mais) e sem carregar fonte nenhuma — só o texto interessa,
 * nada é renderizado.
 */
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Teto de páginas lidas: contrato tem 3–6; um PDF de 500 páginas não pode prender o servidor. */
const MAX_PAGINAS = 30;

/** Dois trechos cuja linha de base difere até isto (em pontos) estão na mesma linha. */
const TOLERANCIA_LINHA = 2;

export async function linhasDoPdf(conteudo: Buffer): Promise<string[]> {
  const tarefa = getDocument({
    data: new Uint8Array(conteudo),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0, // só erros: o aviso de "standardFontDataUrl" é sobre renderizar, que não fazemos
  });
  const doc = await tarefa.promise;
  try {
    const saida: string[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGINAS); p++) {
      const pagina = await doc.getPage(p);
      const { items } = await pagina.getTextContent();
      const porLinha: { y: number; trechos: { x: number; texto: string }[] }[] = [];
      for (const item of items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [, , , , x, y] = item.transform as number[];
        let linha = porLinha.find((l) => Math.abs(l.y - y) <= TOLERANCIA_LINHA);
        if (!linha) porLinha.push((linha = { y, trechos: [] }));
        linha.trechos.push({ x, texto: item.str });
      }
      /* Coordenada do PDF cresce para CIMA: ordem de leitura é y decrescente, x crescente. */
      for (const linha of porLinha.sort((a, b) => b.y - a.y)) {
        const texto = linha.trechos
          .sort((a, b) => a.x - b.x)
          .map((t) => t.texto)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        if (texto) saida.push(texto);
      }
      pagina.cleanup();
    }
    return saida;
  } finally {
    await tarefa.destroy();
  }
}
