/**
 * Rotas de ARQUIVO dos contratos de repasse — upload e download do PDF, com sessão E permissão do
 * módulo nas duas pontas.
 *
 * Substituem o `/api/upload` (removido em set/2026), que era aberto: gravava no storage sem sessão,
 * usava a chave que o cliente mandasse no header `x-file-key` (`../` escapava da pasta) e devolvia
 * `error.message` na resposta. E o PDF nunca chegava a ser guardado de verdade: a tela enviava o
 * arquivo, recebia a URL e salvava o contrato só com o NOME — dos 21 contratos em dev, nenhum tinha
 * a chave do arquivo.
 *
 * Desenho:
 * - a CHAVE é montada aqui, sob `PASTA_PDF_REPASSES`, e só ela vai para o banco;
 * - o arquivo sai SÓ por `GET /api/repasses/:id/pdf`, que confere `REPASSES/Ler`. As rotas de
 *   storage genéricas (`/local-storage/*`) recusam esta pasta, porque elas só pedem sessão;
 * - o tipo é conferido pelo CONTEÚDO (`%PDF-`), não pela extensão nem pelo `Content-Type` que o
 *   navegador declara — os dois são escolha de quem envia.
 */
import type { Express, NextFunction, Request, Response } from "express";
import multer from "multer";

import { ACTIONS, MODULES } from "@shared/permissions";
import { extrairCamposDoContrato, type ExtracaoContrato } from "@shared/repassesExtracao";
import { linhasDoPdf } from "./repassesPdfTexto";
import { getPdfDoContrato, registrarUploadPendente } from "./db/repasses";
import { logError } from "./errorLogger";
import { chaveDeArquivo, ehChaveEmitida, temAlgumaPermissao, usuarioDaRequisicao } from "./rotaAutenticada";
import { storageLer, storagePut } from "./storage";

/** Pasta dos PDFs de contrato no storage. Só as rotas deste arquivo leem e escrevem nela. */
export const PASTA_PDF_REPASSES = "contratos-repasse";

export const TAMANHO_MAX_PDF = 10 * 1024 * 1024;

/**
 * A chave veio desta rota de upload? É o que o router confere antes de gravar `pdfFileKey`: sem
 * isso, o cliente poderia apontar o contrato para QUALQUER arquivo do storage (um anexo de chamado,
 * um backup) e baixá-lo pela rota do repasse, que só pede a permissão do repasse.
 */
export function ehChaveDePdfRepasse(chave: string): boolean {
  return ehChaveEmitida(chave, PASTA_PDF_REPASSES);
}

/** O conteúdo é um PDF? A especificação tolera lixo antes do cabeçalho, até 1 KB. */
export function pareceUmPdf(conteudo: Buffer): boolean {
  return conteudo.subarray(0, 1024).includes("%PDF-");
}

/**
 * Leitura LOCAL do PDF para pré-preencher o formulário. Nunca derruba o upload: o arquivo já está
 * guardado, e PDF ilegível (escaneado, corrompido, protegido) só quer dizer "preencha à mão".
 */
async function sugestaoDoPdf(conteudo: Buffer, nome: string): Promise<ExtracaoContrato> {
  try {
    return extrairCamposDoContrato(await linhasDoPdf(conteudo), nome);
  } catch (error) {
    await logError({ module: "repasses", operation: "lerPdf", error, severity: "warning", context: { nome } });
    return { temTexto: false, alertas: ["Não foi possível ler o texto deste PDF — preencha os campos à mão."] };
  }
}

/** Nome para EXIBIR (o original, só aparado) — a chave usa a versão sanitizada. */
function nomeParaExibir(nome: string): string {
  return nome.trim().slice(0, 255) || "contrato.pdf";
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: TAMANHO_MAX_PDF, files: 1 } });

export function registerRepassesArquivo(app: Express) {
  app.post(
    "/api/repasses/pdf",
    async (req: Request, res: Response, next: NextFunction) => {
      /* A guarda vem ANTES do multer: sem sessão, o corpo nem é lido para a memória. */
      const user = await usuarioDaRequisicao(req);
      if (!user) return res.status(401).json({ error: "Sessão inválida ou expirada." });
      if (!temAlgumaPermissao(user, MODULES.REPASSES, [ACTIONS.CREATE, ACTIONS.UPDATE])) {
        return res.status(403).json({ error: "Sem permissão para enviar contratos de repasse." });
      }
      res.locals.user = user;
      next();
    },
    (req: Request, res: Response, next: NextFunction) => {
      upload.single("file")(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({ error: "Arquivo muito grande. Máximo 10 MB." });
        }
        if (err) return res.status(400).json({ error: "Envio inválido." });
        next();
      });
    },
    async (req: Request, res: Response) => {
      const arquivo = req.file;
      if (!arquivo) return res.status(400).json({ error: "Nenhum arquivo enviado." });
      if (!pareceUmPdf(arquivo.buffer)) {
        return res.status(415).json({ error: "O arquivo não é um PDF." });
      }
      try {
        const pdfFileKey = chaveDeArquivo(PASTA_PDF_REPASSES, arquivo.originalname);
        await storagePut(pdfFileKey, arquivo.buffer, "application/pdf");
        /* Salvar o contrato consome este registro; o que sobrar é apagado pelo job de órfãos. */
        await registrarUploadPendente(pdfFileKey, res.locals.user?.id ?? null);
        const pdfFileName = nomeParaExibir(arquivo.originalname);
        return res.json({ pdfFileKey, pdfFileName, sugestao: await sugestaoDoPdf(arquivo.buffer, pdfFileName) });
      } catch (error) {
        await logError({
          module: "repasses",
          operation: "uploadPdf",
          error,
          context: { fileName: arquivo.originalname, size: arquivo.size },
          userId: res.locals.user?.id ?? null,
          userName: res.locals.user?.name ?? null,
        });
        /* Sem `error.message`: ele carrega caminho de disco e detalhe do driver. */
        return res.status(500).json({ error: "Falha ao guardar o arquivo. Tente novamente." });
      }
    },
  );

  app.get("/api/repasses/:id/pdf", async (req: Request, res: Response) => {
    const user = await usuarioDaRequisicao(req);
    if (!user) return res.status(401).send("Sessão inválida ou expirada.");
    if (!temAlgumaPermissao(user, MODULES.REPASSES, [ACTIONS.READ])) {
      return res.status(403).send("Sem permissão para ver contratos de repasse.");
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).send("Contrato inválido.");

    const pdf = await getPdfDoContrato(id);
    if (!pdf) return res.status(404).send("Este contrato não tem PDF guardado.");
    try {
      const conteudo = await storageLer(pdf.pdfFileKey);
      const nome = pdf.pdfFileName || "contrato.pdf";
      const disposicao = req.query.download === "1" ? "attachment" : "inline";
      /* `filename` ASCII para navegador antigo + `filename*` UTF-8 para o nome real com acento. */
      const ascii = nome.replace(/[^\x20-\x7E]+/g, "_").replace(/["\\]/g, "_");
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposicao}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        /* A aba PDF do detalhe mostra o arquivo num <iframe>; só o próprio portal pode embuti-lo. */
        "Content-Security-Policy": "frame-ancestors 'self'",
        "X-Frame-Options": "SAMEORIGIN",
      });
      return res.send(conteudo);
    } catch (error) {
      await logError({
        module: "repasses",
        operation: "downloadPdf",
        error,
        context: { contratoId: id },
        userId: user.id,
        userName: user.name ?? null,
      });
      return res.status(404).send("O arquivo deste contrato não foi encontrado no storage.");
    }
  });
}
