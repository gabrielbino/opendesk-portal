/**
 * Backup REMOTO do banco: o `mysqldump` diário da VM, CRIPTOGRAFADO, numa conta Cloudflare R2
 * (compatível com S3). Ver docs/backup-remoto.md; regras puras em shared/backupRemoto.ts.
 *
 * Substitui (set/2026) os dois backups JSON embutidos que vinham do Manus — um no storage (que na VM
 * é o MESMO disco) e um no GitHub. Os dois eram parciais (17 e ~27 de 125 tabelas), levavam o hash de
 * senha dos usuários em texto aberto e ofereciam restauração PARCIAL pela tela, que deixaria o banco
 * incoerente. Este aqui é o banco inteiro, ilegível sem a chave, restaurável por script.
 *
 * Garantias:
 * - NUNCA envia sem criptografar: sem chave válida, o job recusa;
 * - cada envio é CONFERIDO (o tamanho gravado no R2 tem de bater com o enviado);
 * - falha, atraso e uso perto do limite gratuito viram aviso no sino dos admins.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { S3Client } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";

import { sysBackupRemoto } from "../drizzle/schema";
import {
  avisoDeUso,
  copiaAtrasada,
  copiasParaApagar,
  diaDaCopia,
  diaDoDumpLocal,
  faixaDeUso,
  nomeDaCopia,
} from "@shared/backupRemoto";
import { formatarDataHoraBr, hojeSP } from "@shared/datas";
import { ENV } from "./_core/env";
import { notificarAdmins } from "./_core/notification";
import { getDb } from "./db";

const ROTA_DA_TELA = "/admin/backups";

/* ────────────────────────────── criptografia ────────────────────────────── */

/** Formato do arquivo: MAGICO(8) · iv(12) · tag(16) · conteúdo cifrado (AES-256-GCM). */
const MAGICO = Buffer.from("ODESKBK1");

/** A chave do .env, validada: 32 bytes em base64. */
export function chaveDeCriptografia(base64 = ENV.backupRemotoChave): Buffer {
  const chave = Buffer.from(base64.trim(), "base64");
  if (chave.length !== 32) {
    throw new Error("BACKUP_REMOTO_CHAVE ausente ou inválida — precisa ter 32 bytes em base64.");
  }
  return chave;
}

export function criptografar(conteudo: Buffer, chave: Buffer): Buffer {
  const iv = randomBytes(12);
  const cifra = createCipheriv("aes-256-gcm", chave, iv);
  const cifrado = Buffer.concat([cifra.update(conteudo), cifra.final()]);
  return Buffer.concat([MAGICO, iv, cifra.getAuthTag(), cifrado]);
}

/** Abre um pacote. Chave errada ou arquivo alterado LANÇA — o GCM autentica o conteúdo. */
export function descriptografar(pacote: Buffer, chave: Buffer): Buffer {
  if (pacote.length < 36 || !pacote.subarray(0, 8).equals(MAGICO)) {
    throw new Error("Este arquivo não é um backup do portal (cabeçalho desconhecido).");
  }
  const decifra = createDecipheriv("aes-256-gcm", chave, pacote.subarray(8, 20));
  decifra.setAuthTag(pacote.subarray(20, 36));
  return Buffer.concat([decifra.update(pacote.subarray(36)), decifra.final()]);
}

/* ────────────────────────────── R2 (S3) ────────────────────────────── */

export function backupRemotoConfigurado(): boolean {
  return Boolean(
    ENV.backupRemotoEndpoint &&
      ENV.backupRemotoBucket &&
      ENV.backupRemotoAccessKeyId &&
      ENV.backupRemotoSecretAccessKey &&
      ENV.backupRemotoChave,
  );
}

let _cliente: S3Client | null = null;
async function cliente(): Promise<S3Client> {
  if (_cliente) return _cliente;
  const { S3Client } = await import("@aws-sdk/client-s3");
  _cliente = new S3Client({
    region: "auto", // R2
    endpoint: ENV.backupRemotoEndpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: ENV.backupRemotoAccessKeyId,
      secretAccessKey: ENV.backupRemotoSecretAccessKey,
    },
  });
  return _cliente;
}

export interface CopiaRemota {
  nome: string;
  dia: string;
  bytes: number;
}

/** Cópias no bucket (só os objetos com o nome do backup; o resto do bucket é ignorado). */
export async function listarCopias(): Promise<{ copias: CopiaRemota[]; usoBytes: number }> {
  const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const s3 = await cliente();
  const copias: CopiaRemota[] = [];
  let usoBytes = 0;
  let token: string | undefined;
  do {
    const r = await s3.send(
      new ListObjectsV2Command({ Bucket: ENV.backupRemotoBucket, ContinuationToken: token }),
    );
    for (const o of r.Contents ?? []) {
      usoBytes += o.Size ?? 0; // o LIMITE conta o bucket inteiro, não só as nossas cópias
      const dia = o.Key ? diaDaCopia(o.Key) : null;
      if (dia && o.Key) copias.push({ nome: o.Key, dia, bytes: o.Size ?? 0 });
    }
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  copias.sort((a, b) => b.dia.localeCompare(a.dia));
  return { copias, usoBytes };
}

/** Baixa uma cópia (cifrada) — para o script de restauração. */
export async function baixarCopia(nome: string): Promise<Buffer> {
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const r = await (await cliente()).send(new GetObjectCommand({ Bucket: ENV.backupRemotoBucket, Key: nome }));
  if (!r.Body) throw new Error(`Cópia vazia: ${nome}`);
  return Buffer.from(await r.Body.transformToByteArray());
}

/* ────────────────────────────── dumps locais ────────────────────────────── */

export interface DumpLocal {
  nome: string;
  dia: string;
  bytes: number;
  caminho: string;
}

/** Dumps que o cron da VM gravou (`opendesk-AAAA-MM-DD.sql.gz`), do mais novo para o mais antigo. */
export async function dumpsLocais(dir = ENV.backupLocalDir): Promise<DumpLocal[]> {
  let nomes: string[];
  try {
    nomes = await fs.readdir(dir);
  } catch {
    return [];
  }
  const saida: DumpLocal[] = [];
  for (const nome of nomes) {
    const dia = diaDoDumpLocal(nome);
    if (!dia) continue;
    const caminho = path.join(dir, nome);
    saida.push({ nome, dia, bytes: (await fs.stat(caminho)).size, caminho });
  }
  return saida.sort((a, b) => b.dia.localeCompare(a.dia));
}

/* ────────────────────────────── estado ────────────────────────────── */

type Estado = typeof sysBackupRemoto.$inferSelect;

async function lerEstado(): Promise<Estado | null> {
  const db = await getDb();
  if (!db) return null;
  const [linha] = await db.select().from(sysBackupRemoto).where(eq(sysBackupRemoto.id, 1)).limit(1);
  return linha ?? null;
}

async function gravarEstado(parcial: Partial<Omit<Estado, "id">>) {
  const db = await getDb();
  if (!db) return;
  await db
    .insert(sysBackupRemoto)
    .values({ id: 1, ...parcial })
    .onDuplicateKeyUpdate({ set: parcial });
}

const mb = (bytes: number) => `${(bytes / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;

/* ────────────────────────────── o job ────────────────────────────── */

export interface ResultadoDoEnvio {
  ok: boolean;
  enviado: string | null;
  jaExistia: boolean;
  apagadas: string[];
  usoBytes: number;
  erro?: string;
}

let emAndamento = false;

/**
 * Envia o dump local mais recente para o R2 (se ainda não estiver lá), aplica a retenção, mede o uso
 * e avisa quando o uso sobe de faixa. Idempotente: rodar de novo no mesmo dia não reenvia.
 */
export async function enviarBackupDoDia(opcoes: { forcar?: boolean } = {}): Promise<ResultadoDoEnvio> {
  if (emAndamento) throw new Error("Já há um envio de backup em andamento.");
  emAndamento = true;
  const agora = Date.now();
  try {
    if (!backupRemotoConfigurado()) {
      throw new Error("Backup remoto não configurado — defina as variáveis BACKUP_REMOTO_* no .env.");
    }
    const chave = chaveDeCriptografia(); // antes de qualquer envio: sem chave, nada sai da VM

    const [maisRecente] = await dumpsLocais();
    if (!maisRecente) throw new Error(`Nenhum dump local em ${ENV.backupLocalDir}.`);

    const { PutObjectCommand, HeadObjectCommand, DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const s3 = await cliente();
    const nome = nomeDaCopia(maisRecente.dia);
    const antes = await listarCopias();
    const jaExistia = antes.copias.some((c) => c.nome === nome);

    if (!jaExistia || opcoes.forcar) {
      const conteudo = await fs.readFile(maisRecente.caminho);
      const pacote = criptografar(conteudo, chave);
      await s3.send(
        new PutObjectCommand({
          Bucket: ENV.backupRemotoBucket,
          Key: nome,
          Body: pacote,
          ContentType: "application/octet-stream",
          Metadata: { sha256: createHash("sha256").update(conteudo).digest("hex") },
        }),
      );
      /* Conferência: o que o R2 guardou tem o tamanho do que foi enviado. */
      const gravado = await s3.send(new HeadObjectCommand({ Bucket: ENV.backupRemotoBucket, Key: nome }));
      if (gravado.ContentLength !== pacote.length) {
        throw new Error(`Conferência falhou: enviado ${pacote.length} bytes, o R2 guardou ${gravado.ContentLength}.`);
      }
    }

    /* Retenção: 30 diárias + 1 por mês por 12 meses (shared/backupRemoto.ts). */
    const dias = [...antes.copias.map((c) => c.dia), maisRecente.dia];
    const apagar = copiasParaApagar(dias, hojeSP(agora));
    for (const dia of apagar) {
      await s3.send(new DeleteObjectCommand({ Bucket: ENV.backupRemotoBucket, Key: nomeDaCopia(dia) }));
    }

    const depois = await listarCopias();
    const copia = depois.copias.find((c) => c.nome === nome);
    const estado = await lerEstado();
    const uso = avisoDeUso(faixaDeUso(depois.usoBytes, ENV.backupRemotoLimiteGb), estado?.faixaAvisada ?? 0);
    await gravarEstado({
      ultimaExecucaoEm: agora,
      ultimoSucessoEm: agora,
      ultimaCopia: nome,
      ultimaCopiaBytes: copia?.bytes ?? null,
      totalCopias: depois.copias.length,
      usoBytes: depois.usoBytes,
      faixaAvisada: uso.novaFaixa,
      atrasoAvisadoEm: null,
      ultimoErro: null,
    });
    if (uso.avisar) {
      const limite = ENV.backupRemotoLimiteGb;
      await notificarAdmins({
        title: `Backup remoto: ${uso.novaFaixa}% do limite gratuito`,
        content:
          `O bucket do backup no Cloudflare R2 está com ${mb(depois.usoBytes)} de ${limite} GB ` +
          `(${depois.copias.length} cópias). Decida com antecedência: reduzir a retenção ou migrar para o plano pago.`,
        actionUrl: ROTA_DA_TELA,
      });
    }
    return { ok: true, enviado: jaExistia && !opcoes.forcar ? null : nome, jaExistia, apagadas: apagar, usoBytes: depois.usoBytes };
  } catch (error) {
    const erro = error instanceof Error ? error.message : String(error);
    await gravarEstado({ ultimaExecucaoEm: agora, ultimoErro: erro }).catch(() => undefined);
    if (backupRemotoConfigurado()) {
      await notificarAdmins({
        title: "Backup remoto falhou",
        content: `A cópia do backup do banco para o Cloudflare R2 não foi feita: ${erro}`,
        type: "system",
        actionUrl: ROTA_DA_TELA,
      });
    }
    return { ok: false, enviado: null, jaExistia: false, apagadas: [], usoBytes: 0, erro };
  } finally {
    emAndamento = false;
  }
}

/**
 * A última cópia remota boa está velha? Roda no check diário de frescor (independente do job de
 * envio: se o cron do envio parar de existir, ninguém mais o chamaria para reclamar de si mesmo).
 * Avisa no máximo 1x por dia.
 */
export async function avisarSeBackupAtrasado(agora = Date.now()): Promise<boolean> {
  if (!backupRemotoConfigurado()) return false;
  const estado = await lerEstado();
  if (!copiaAtrasada(estado?.ultimoSucessoEm ?? null, agora)) return false;
  if (estado?.atrasoAvisadoEm && agora - estado.atrasoAvisadoEm < 24 * 3_600_000) return false;
  await notificarAdmins({
    title: "Backup remoto atrasado",
    content: estado?.ultimoSucessoEm
      ? `A última cópia do banco no Cloudflare R2 é de ${formatarDataHoraBr(estado.ultimoSucessoEm)}.`
      : "Nenhuma cópia do banco foi enviada ao Cloudflare R2 até agora.",
    actionUrl: ROTA_DA_TELA,
  });
  await gravarEstado({ atrasoAvisadoEm: agora });
  return true;
}

/** Tudo o que a tela de status mostra — sem nenhum segredo. */
export async function statusDoBackup() {
  const configurado = backupRemotoConfigurado();
  const [estado, locais] = await Promise.all([lerEstado(), dumpsLocais()]);
  let remoto: Awaited<ReturnType<typeof listarCopias>> | null = null;
  let erroAoListar: string | null = null;
  if (configurado) {
    try {
      remoto = await listarCopias();
    } catch (error) {
      erroAoListar = error instanceof Error ? error.message : String(error);
    }
  }
  return {
    configurado,
    bucket: configurado ? ENV.backupRemotoBucket : null,
    limiteGb: ENV.backupRemotoLimiteGb,
    estado,
    atrasado: configurado && copiaAtrasada(estado?.ultimoSucessoEm ?? null, Date.now()),
    copias: remoto?.copias ?? [],
    usoBytes: remoto?.usoBytes ?? estado?.usoBytes ?? 0,
    erroAoListar,
    dumpsLocais: locais.map(({ nome, dia, bytes }) => ({ nome, dia, bytes })),
  };
}
