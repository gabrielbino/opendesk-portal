/**
 * Travas das rotas de ARQUIVO (upload/download fora do tRPC).
 *
 * O modo de falhar aqui é silencioso: uma rota de upload que volta a aceitar a chave do cliente
 * continua funcionando para quem a usa direito — e passa a deixar qualquer um gravar por cima do
 * anexo alheio ou fora da pasta. Nenhum teste de "funcionou" pega isso.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { chaveDeArquivo, ehChaveEmitida, nomeSeguro } from "./rotaAutenticada";
import { PASTA_PDF_REPASSES, ehChaveDePdfRepasse, pareceUmPdf } from "./repassesArquivo";

function arquivos(raiz: string): string[] {
  const saida: string[] = [];
  const varrer = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      if (nome === "node_modules" || nome === "dist") continue;
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) varrer(caminho);
      else if (/\.(ts|tsx)$/.test(nome) && !/\.test\.ts$/.test(nome)) saida.push(caminho);
    }
  };
  varrer(raiz);
  return saida;
}

describe("trava: a chave do storage é do SERVIDOR", () => {
  it("nenhum código envia ou lê a chave de arquivo por header (`x-file-key`)", () => {
    const suspeitos: string[] = [];
    for (const caminho of [...arquivos("server"), ...arquivos(join("client", "src"))]) {
      readFileSync(caminho, "utf8")
        .split(/\r?\n/)
        .forEach((linha, i) => {
          /* Comentário que conta a história do buraco não é uso. */
          if (/^\s*(\*|\/\/|\/\*)/.test(linha)) return;
          if (/x-file-key/i.test(linha)) suspeitos.push(`${caminho}:${i + 1} — ${linha.trim()}`);
        });
    }
    expect(
      suspeitos,
      `O cliente não escolhe a chave do storage (sobrescreveria anexo alheio). Use o escopo ` +
        `(\`x-upload-escopo\`) ou uma rota própria:\n${suspeitos.join("\n")}`,
    ).toEqual([]);
  });

  it("as rotas genéricas de storage recusam a pasta dos contratos", () => {
    /* Só pedem sessão; o PDF do contrato exige a permissão do módulo e sai pela rota dele. */
    const proxy = readFileSync(join("server", "_core", "storageProxy.ts"), "utf8");
    expect(proxy).toContain("PASTA_PDF_REPASSES");
    expect(proxy.match(/temRotaPropria\(key\)/g)?.length).toBe(2); // /local-storage e /manus-storage
  });

  it("rota de arquivo confere permissão sobre a permissão EFETIVA, nunca a crua da sessão", () => {
    /* `sdk.authenticateRequest` devolve só o delta individual; quem tem acesso pelo GRUPO seria
       recusado. O caminho é `usuarioDaRequisicao`. */
    for (const arquivo of ["repassesArquivo.ts", "uploadRoute.ts"]) {
      const fonte = readFileSync(join("server", arquivo), "utf8");
      expect(fonte, arquivo).toContain("usuarioDaRequisicao");
      expect(fonte, arquivo).not.toContain("sdk.authenticateRequest");
    }
  });
});

describe("trava: quem REGISTRA um arquivo recebe a CHAVE, nunca a URL", () => {
  it("nenhum input tRPC aceita URL de arquivo vinda do cliente", () => {
    /* A URL era gravada como veio e exibida como anexo: link externo com cara de arquivo do portal.
       Hoje a URL sai da chave, no servidor (`arquivoDaPasta`). */
    const suspeitos: string[] = [];
    for (const caminho of [join("server", "routers.ts"), ...arquivos(join("server", "routers"))]) {
      readFileSync(caminho, "utf8")
        .split(/\r?\n/)
        .forEach((linha, i) => {
          if (/\b(fileUrl|attachmentUrl|pdfFileUrl)\s*:\s*z\./.test(linha)) {
            suspeitos.push(`${caminho}:${i + 1} — ${linha.trim()}`);
          }
        });
    }
    expect(suspeitos, `Receba a chave e use arquivoDaPasta():\n${suspeitos.join("\n")}`).toEqual([]);
  });

  it("todo `fileKey`/`attachmentKey` recebido passa por arquivoDaPasta na mesma rota", () => {
    const fonte = readFileSync(join("server", "routers.ts"), "utf8");
    const recebidas = (fonte.match(/\b(fileKey|attachmentKey)\s*:\s*z\./g) ?? []).length;
    const conferidas = (fonte.match(/arquivoDaPasta\(/g) ?? []).length;
    /* 4 entradas (comentário, anexo de chamado, anexo de projeto, chat) → 4 conferências. */
    expect(recebidas).toBe(4);
    expect(conferidas).toBeGreaterThanOrEqual(recebidas);
  });
});

describe("ehChaveEmitida", () => {
  it("aceita só a chave emitida para AQUELA pasta", () => {
    const chave = chaveDeArquivo("tickets/12", "print.png");
    expect(ehChaveEmitida(chave, "tickets/12")).toBe(true);
    /* O arquivo de outro chamado não vira anexo do seu: */
    expect(ehChaveEmitida(chave, "tickets/1")).toBe(false);
    expect(ehChaveEmitida(chave, "tickets/123")).toBe(false);
    expect(ehChaveEmitida(chaveDeArquivo("projects/12", "a.pdf"), "tickets/12")).toBe(false);
  });

  it("recusa URL, caminho com ../ e o formato antigo (Math.random)", () => {
    expect(ehChaveEmitida("https://evil.example/x.png", "tickets/12")).toBe(false);
    expect(ehChaveEmitida("tickets/12/../13/1758800000000-aaaaaaaaaaaaaaaa-x.png", "tickets/12")).toBe(false);
    expect(ehChaveEmitida("tickets/12/1758800000000-k3j9x-print.png", "tickets/12")).toBe(false);
    expect(ehChaveEmitida("", "tickets/12")).toBe(false);
  });

  it("o ponto da pasta é literal, não curinga", () => {
    expect(ehChaveEmitida(chaveDeArquivo("a.b", "x.png"), "a.b")).toBe(true);
    expect(ehChaveEmitida(chaveDeArquivo("aXb", "x.png"), "a.b")).toBe(false);
  });
});

describe("nomeSeguro / chaveDeArquivo", () => {
  it("o nome não escapa da pasta nem leva caractere estranho", () => {
    expect(nomeSeguro("../../etc/passwd")).toBe("passwd");
    expect(nomeSeguro("..\\..\\boot.ini")).toBe("boot.ini");
    expect(nomeSeguro("Contrato São João [assinado].pdf")).toBe("Contrato_S_o_Jo_o_assinado_.pdf");
    expect(nomeSeguro(".oculto")).toBe("oculto");
    expect(nomeSeguro("")).toBe("arquivo");
    expect(nomeSeguro(undefined)).toBe("arquivo");
  });

  it("a chave tem aleatório de crypto e fica dentro da pasta pedida", () => {
    const a = chaveDeArquivo("tickets/12", "../x.pdf");
    const b = chaveDeArquivo("tickets/12", "../x.pdf");
    expect(a).toMatch(/^tickets\/12\/\d{13}-[0-9a-f]{16}-x\.pdf$/);
    expect(a).not.toBe(b);
  });
});

describe("PDF de contrato de repasse", () => {
  it("só aceita chave emitida pelo upload do repasse", () => {
    expect(ehChaveDePdfRepasse(chaveDeArquivo(PASTA_PDF_REPASSES, "Contrato REDEFAR.pdf"))).toBe(true);

    /* Apontar o contrato para outro arquivo do storage e baixá-lo pela rota do repasse: */
    expect(ehChaveDePdfRepasse(chaveDeArquivo("tickets/1", "print.png"))).toBe(false);
    expect(ehChaveDePdfRepasse("contratos-repasse/../tickets/1/print.png")).toBe(false);
    expect(ehChaveDePdfRepasse("contratos-repasse/1758800000000-contrato.pdf")).toBe(false); // formato antigo
    expect(ehChaveDePdfRepasse("backups/2026-09-25.json")).toBe(false);
    expect(ehChaveDePdfRepasse("")).toBe(false);
  });

  it("o tipo é conferido pelo conteúdo, não pela extensão", () => {
    expect(pareceUmPdf(Buffer.from("%PDF-1.7\n..."))).toBe(true);
    expect(pareceUmPdf(Buffer.concat([Buffer.alloc(200, 0), Buffer.from("%PDF-1.4")]))).toBe(true);
    expect(pareceUmPdf(Buffer.from("<html><script>alert(1)</script>"))).toBe(false);
    expect(pareceUmPdf(Buffer.from("MZ\x90\x00"))).toBe(false); // executável renomeado para .pdf
    expect(pareceUmPdf(Buffer.alloc(0))).toBe(false);
  });
});
