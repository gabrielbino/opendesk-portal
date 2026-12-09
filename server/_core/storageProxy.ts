import type { Express } from "express";
import { ENV } from "./env";
import { sdk } from "./sdk";
import { localStoragePath } from "../storage";
import { PASTA_PDF_REPASSES } from "../repassesArquivo";

/**
 * Pastas que estas rotas NÃO servem: têm rota própria que confere a permissão do módulo, e aqui só
 * se pede sessão. Sem esta recusa, bastaria conhecer a chave para contornar a permissão — e chave
 * vaza (log, planilha, print). Pasta nova com dado sensível entra nesta lista junto com a sua rota.
 */
const PASTAS_COM_ROTA_PROPRIA = [PASTA_PDF_REPASSES];

function temRotaPropria(key: string): boolean {
  const normalizada = key.replace(/^\/+/, "");
  return PASTAS_COM_ROTA_PROPRIA.some((pasta) => normalizada.startsWith(`${pasta}/`));
}

/**
 * Serve arquivos do storage LOCAL (STORAGE_DRIVER=local) em /local-storage/*.
 * No-op efetivo para os drivers forge/s3 (as URLs deles não passam por aqui). Ver
 * docs/migracao-infra-propria.md §3.2. A guarda contra path traversal está em localStoragePath.
 *
 * ATENÇÃO: esta rota era **totalmente aberta** — nem sessão pedia. Quem tivesse a chave baixava o
 * arquivo, e a chave vinha de graça no `attachments.list`, que também não conferia nada. Os dois
 * juntos davam a qualquer pessoa logada o conteúdo de TODO anexo do portal: print de nota, de
 * folha, de tela do ERP.
 *
 * O cookie basta aqui e não precisa de permissão por módulo: a chave é longa e não é adivinhável
 * por varredura, e quem a obtém passou pela guarda do chamado no `attachments.list`. Exigir sessão
 * fecha o buraco de quem NÃO tem conta nenhuma; a guarda do chamado fecha o de quem tem.
 *
 * Nota: o `<img src>` e o clique em "abrir anexo" são requisições de MESMA ORIGEM, então o navegador
 * manda o cookie sozinho — nenhum chamador do portal precisou mudar.
 */
export function registerLocalStorage(app: Express) {
  app.get("/local-storage/*", async (req, res) => {
    try {
      await sdk.authenticateRequest(req);
    } catch {
      res.status(401).send("Sessão inválida ou expirada.");
      return;
    }

    const key = (req.params as Record<string, string>)[0];
    if (!key) {
      res.status(400).send("Missing storage key");
      return;
    }
    if (temRotaPropria(key)) {
      res.status(404).send("Not found");
      return;
    }
    let full: string;
    try {
      full = localStoragePath(key);
    } catch {
      res.status(400).send("Invalid storage key");
      return;
    }
    res.sendFile(full, (err) => {
      if (err && !res.headersSent) res.status(404).send("Not found");
    });
  });
}

export function registerStorageProxy(app: Express) {
  app.get("/manus-storage/*", async (req, res) => {
    /* Mesma guarda do storage local: a rota assina uma URL do backend e a entrega, então sem
       sessão ela é um gerador de link público para qualquer chave. */
    try {
      await sdk.authenticateRequest(req);
    } catch {
      res.status(401).send("Sessão inválida ou expirada.");
      return;
    }

    const key = (req.params as Record<string, string>)[0];
    if (!key) {
      res.status(400).send("Missing storage key");
      return;
    }
    if (temRotaPropria(key)) {
      res.status(404).send("Not found");
      return;
    }
    if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
      res.status(500).send("Storage proxy not configured");
      return;
    }
    try {
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/",
      );
      forgeUrl.searchParams.set("path", key);
      const forgeResp = await fetch(forgeUrl, {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
      });
      if (!forgeResp.ok) {
        const body = await forgeResp.text().catch(() => "");
        console.error(`[StorageProxy] forge error: ${forgeResp.status} ${body}`);
        res.status(502).send("Storage backend error");
        return;
      }
      const { url } = (await forgeResp.json()) as { url: string };
      if (!url) {
        res.status(502).send("Empty signed URL from backend");
        return;
      }
      res.set("Cache-Control", "no-store");
      res.redirect(307, url);
    } catch (err) {
      console.error("[StorageProxy] failed:", err);
      res.status(502).send("Storage proxy error");
    }
  });
}
