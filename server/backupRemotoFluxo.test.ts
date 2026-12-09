/**
 * Fluxo do job de backup remoto contra um R2 EM MEMÓRIA (mock do cliente S3) e uma pasta temporária
 * de dumps: envio + conferência, idempotência, retenção, aviso de uso e o arquivo que chega cifrado.
 * O R2 de verdade é validado na VM com `--conferir` (docs/backup-remoto.md).
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const bucket = new Map<string, Buffer>();
const avisos: { title: string }[] = [];

vi.mock("@aws-sdk/client-s3", () => {
  class Comando {
    constructor(public input: Record<string, unknown>) {}
  }
  class PutObjectCommand extends Comando {}
  class HeadObjectCommand extends Comando {}
  class DeleteObjectCommand extends Comando {}
  class ListObjectsV2Command extends Comando {}
  class GetObjectCommand extends Comando {}
  class S3Client {
    async send(cmd: Comando) {
      const i = cmd.input as { Key?: string; Body?: Buffer };
      if (cmd instanceof PutObjectCommand) bucket.set(i.Key!, i.Body!);
      if (cmd instanceof DeleteObjectCommand) bucket.delete(i.Key!);
      if (cmd instanceof HeadObjectCommand) return { ContentLength: bucket.get(i.Key!)?.length };
      if (cmd instanceof GetObjectCommand) {
        const b = bucket.get(i.Key!)!;
        return { Body: { transformToByteArray: async () => new Uint8Array(b) } };
      }
      if (cmd instanceof ListObjectsV2Command) {
        return { Contents: Array.from(bucket, ([Key, b]) => ({ Key, Size: b.length })), IsTruncated: false };
      }
      return {};
    }
  }
  return { S3Client, PutObjectCommand, HeadObjectCommand, DeleteObjectCommand, ListObjectsV2Command, GetObjectCommand };
});
vi.mock("./_core/notification", () => ({
  notificarAdmins: async (p: { title: string }) => {
    avisos.push(p);
    return true;
  },
}));

const { ENV } = await import("./_core/env");
const { baixarCopia, chaveDeCriptografia, descriptografar, enviarBackupDoDia } = await import("./backupRemoto");

const pasta = mkdtempSync(join(tmpdir(), "opendesk-backup-"));
const DUMP = Buffer.from("-- MySQL dump\nCREATE TABLE sys_usuarios (passwordHash varchar(255));\n");

Object.assign(ENV, {
  backupRemotoEndpoint: "https://conta.r2.cloudflarestorage.com",
  backupRemotoBucket: "opendesk-backup",
  backupRemotoAccessKeyId: "id",
  backupRemotoSecretAccessKey: "segredo",
  backupRemotoChave: randomBytes(32).toString("base64"),
  backupRemotoLimiteGb: 10,
  backupLocalDir: pasta,
});

afterAll(() => rmSync(pasta, { recursive: true, force: true }));
beforeEach(() => {
  avisos.length = 0;
});

describe("enviarBackupDoDia", () => {
  it("envia o dump mais recente CIFRADO, e ele abre com a chave", async () => {
    writeFileSync(join(pasta, "opendesk-2026-09-24.sql.gz"), Buffer.from("velho"));
    writeFileSync(join(pasta, "opendesk-2026-09-25.sql.gz"), DUMP);
    writeFileSync(join(pasta, "leia-me.txt"), "não é dump");

    const r = await enviarBackupDoDia();
    expect(r).toMatchObject({ ok: true, enviado: "opendesk-2026-09-25.sql.gz.enc", jaExistia: false });

    const guardado = bucket.get("opendesk-2026-09-25.sql.gz.enc")!;
    expect(guardado.includes("passwordHash")).toBe(false);
    expect(descriptografar(await baixarCopia("opendesk-2026-09-25.sql.gz.enc"), chaveDeCriptografia()).equals(DUMP)).toBe(true);
  });

  it("rodar de novo no mesmo dia não reenvia", async () => {
    const r = await enviarBackupDoDia();
    expect(r).toMatchObject({ ok: true, enviado: null, jaExistia: true });
  });

  it("aplica a retenção nas cópias antigas do bucket", async () => {
    bucket.set("opendesk-2025-01-15.sql.gz.enc", Buffer.from("antigo"));
    bucket.set("outro-arquivo.bin", Buffer.from("de outra pessoa")); // nunca é tocado
    const r = await enviarBackupDoDia();
    expect(r.apagadas).toContain("2025-01-15");
    expect(bucket.has("opendesk-2025-01-15.sql.gz.enc")).toBe(false);
    expect(bucket.has("outro-arquivo.bin")).toBe(true);
  });

  it("uso acima de 70% do limite gera aviso", async () => {
    ENV.backupRemotoLimiteGb = 0.0000001; // 100 bytes: qualquer cópia já passa de 90%
    const r = await enviarBackupDoDia();
    ENV.backupRemotoLimiteGb = 10;
    expect(r.ok).toBe(true);
    expect(avisos.some((a) => /limite gratuito/.test(a.title))).toBe(true);
  });

  it("sem chave válida recusa ANTES de enviar qualquer coisa, e avisa", async () => {
    const chave = ENV.backupRemotoChave;
    ENV.backupRemotoChave = "curta";
    writeFileSync(join(pasta, "opendesk-2026-09-26.sql.gz"), DUMP);
    const r = await enviarBackupDoDia();
    ENV.backupRemotoChave = chave;
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/32 bytes/);
    expect(bucket.has("opendesk-2026-09-26.sql.gz.enc")).toBe(false);
    expect(avisos.some((a) => /falhou/.test(a.title))).toBe(true);
  });
});
