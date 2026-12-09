/**
 * `POST /api/upload` — anexo de CHAMADO (`FileUpload`) e de PROJETO (`ProjectAttachments`).
 *
 * ⚠️ Esta rota era ABERTA e aceitava a CHAVE escolhida pelo cliente (header `x-file-key`). Isso
 * dava três buracos de uma vez: qualquer um sem sessão gravava no storage; `../` no nome escapava
 * da pasta (no driver local, o disco da VM); e quem conhecesse a chave de um anexo alheio podia
 * SOBRESCREVÊ-LO — a mesma chave, outro conteúdo, e o chamado dos outros passava a exibir o
 * arquivo trocado.
 *
 * Agora (set/2026) o cliente diz só o ESCOPO (`x-upload-escopo: tickets:<id>` ou `projects:<id>`),
 * e o servidor confere o acesso àquele chamado/projeto e monta a chave. O PDF dos contratos de
 * repasse, que também passava por aqui, ganhou rota própria (`server/repassesArquivo.ts`).
 */
import type { Express, NextFunction, Request, Response } from "express";
import multer from "multer";

import type { User } from "../drizzle/schema";
import { ACTIONS, MODULES, hasPermission } from "@shared/permissions";
import { exigirAcessoAoChamado } from "./db/suporteVisibilidade";
import { chaveDeArquivo, usuarioDaRequisicao } from "./rotaAutenticada";
import { storagePut } from "./storage";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

type Escopo = { pasta: "tickets" | "projects"; id: number };

/** `"tickets:12"` → `{pasta, id}`. Qualquer outra forma é recusada — a pasta nunca é texto livre. */
function lerEscopo(bruto: unknown): Escopo | null {
  const m = typeof bruto === "string" ? /^(tickets|projects):(\d{1,10})$/.exec(bruto) : null;
  if (!m) return null;
  const id = Number(m[2]);
  return id > 0 ? { pasta: m[1] as Escopo["pasta"], id } : null;
}

/** Pode anexar neste escopo? Mesma régua do endpoint que registra o anexo depois do upload. */
async function podeAnexar(user: User, escopo: Escopo): Promise<boolean> {
  if (escopo.pasta === "projects") {
    return hasPermission(user, MODULES.DESENVOLVIMENTO, ACTIONS.CREATE);
  }
  try {
    await exigirAcessoAoChamado(user, escopo.id);
    return true;
  } catch {
    return false;
  }
}

export function registerUploadRoute(app: Express) {
  app.post(
    "/api/upload",
    async (req: Request, res: Response, next: NextFunction) => {
      /* A guarda vem ANTES do multer: sem sessão e sem acesso, o corpo nem é lido para a memória. */
      const user = await usuarioDaRequisicao(req);
      if (!user) return res.status(401).json({ error: "Sessão inválida ou expirada." });
      const escopo = lerEscopo(req.headers["x-upload-escopo"]);
      if (!escopo) return res.status(400).json({ error: "Escopo do anexo inválido." });
      if (!(await podeAnexar(user, escopo))) {
        return res.status(403).json({ error: "Sem acesso para anexar aqui." });
      }
      res.locals.escopo = escopo;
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
      if (!req.file) return res.status(400).json({ error: "Nenhum arquivo enviado." });
      const escopo = res.locals.escopo as Escopo;
      try {
        const key = chaveDeArquivo(`${escopo.pasta}/${escopo.id}`, req.file.originalname);
        const { url } = await storagePut(key, req.file.buffer, req.file.mimetype);
        return res.json({
          url,
          key,
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
        });
      } catch (error) {
        console.error("Upload error:", error);
        /* Sem `error.message`: ele carrega caminho de disco e detalhe do driver. */
        return res.status(500).json({ error: "Falha ao guardar o arquivo. Tente novamente." });
      }
    },
  );
}
