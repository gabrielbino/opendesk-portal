import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  avisoDeUso,
  BYTES_POR_GB,
  copiaAtrasada,
  copiasParaApagar,
  diaDaCopia,
  diaDoDumpLocal,
  faixaDeUso,
  nomeDaCopia,
} from "@shared/backupRemoto";
import { somarDias } from "@shared/datas";
import { chaveDeCriptografia, criptografar, descriptografar } from "./backupRemoto";

describe("nomes", () => {
  it("cópia remota e dump local vão e voltam pelo dia", () => {
    expect(nomeDaCopia("2026-09-25")).toBe("opendesk-2026-09-25.sql.gz.enc");
    expect(diaDaCopia("opendesk-2026-09-25.sql.gz.enc")).toBe("2026-09-25");
    expect(diaDoDumpLocal("opendesk-2026-09-25.sql.gz")).toBe("2026-09-25");
    /* Outros objetos do bucket / arquivos da pasta nunca entram na conta (nem na retenção). */
    expect(diaDaCopia("leia-me.txt")).toBeNull();
    expect(diaDaCopia("opendesk-2026-02-30.sql.gz.enc")).toBeNull();
    expect(diaDoDumpLocal("opendesk-manual.sql.gz")).toBeNull();
  });
});

describe("retenção — 30 diárias + a 1ª de cada um dos últimos 12 meses", () => {
  const HOJE = "2026-09-25";
  const diasSeguidos = (de: string, n: number) => Array.from({ length: n }, (_, i) => somarDias(de, i));

  it("não apaga nada dentro dos 30 dias", () => {
    expect(copiasParaApagar(diasSeguidos(somarDias(HOJE, -29), 30), HOJE)).toEqual([]);
  });

  it("depois dos 30 dias fica só a 1ª de cada mês", () => {
    const dias = diasSeguidos("2026-07-01", 87); // 01/07 → 25/09
    const apagar = copiasParaApagar(dias, HOJE);
    const ficam = dias.filter((d) => !apagar.includes(d));
    expect(ficam).toContain("2026-07-01");
    expect(ficam).toContain("2026-08-01");
    expect(ficam).not.toContain("2026-07-02");
    expect(ficam.filter((d) => d < somarDias(HOJE, -29))).toEqual(["2026-07-01", "2026-08-01"]);
    expect(ficam).toContain(HOJE);
  });

  it("12 meses = o corrente + os 11 anteriores; o 13º sai", () => {
    /* Hoje é set/2026: a janela vai de out/2025 a set/2026. */
    expect(copiasParaApagar(["2025-09-01", "2025-10-01", HOJE], HOJE)).toEqual(["2025-09-01"]);
  });

  it("nunca apaga a mais recente, nem com o relógio adiantado", () => {
    expect(copiasParaApagar(["2024-01-10"], HOJE)).toEqual([]);
  });
});

describe("limite gratuito", () => {
  const gb = (n: number) => n * BYTES_POR_GB;

  it("faixas 70% e 90% de 10 GB", () => {
    expect(faixaDeUso(gb(6.9))).toBe(0);
    expect(faixaDeUso(gb(7))).toBe(70);
    expect(faixaDeUso(gb(9.5))).toBe(90);
    expect(faixaDeUso(gb(3.5), 5)).toBe(70); // limite configurável
  });

  it("avisa só ao SUBIR de faixa — não todo dia", () => {
    expect(avisoDeUso(70, 0)).toEqual({ avisar: true, novaFaixa: 70 });
    expect(avisoDeUso(70, 70)).toEqual({ avisar: false, novaFaixa: 70 });
    expect(avisoDeUso(90, 70)).toEqual({ avisar: true, novaFaixa: 90 });
    /* Limpou o bucket: a faixa desce, e o próximo aumento avisa de novo. */
    expect(avisoDeUso(0, 90)).toEqual({ avisar: false, novaFaixa: 0 });
  });
});

describe("atraso", () => {
  const agora = Date.parse("2026-09-25T12:00:00Z");
  it("mais de 36h sem cópia boa, ou nunca houve uma", () => {
    expect(copiaAtrasada(agora - 30 * 3_600_000, agora)).toBe(false);
    expect(copiaAtrasada(agora - 37 * 3_600_000, agora)).toBe(true);
    expect(copiaAtrasada(null, agora)).toBe(true);
  });
});

describe("criptografia (AES-256-GCM)", () => {
  const chave = randomBytes(32);
  const dump = Buffer.from("INSERT INTO sys_usuarios (email, passwordHash) VALUES ('a@b', '$2b$10$xyz');");

  it("ida e volta devolve exatamente o dump", () => {
    expect(descriptografar(criptografar(dump, chave), chave).equals(dump)).toBe(true);
  });

  it("o arquivo enviado não contém nada legível do dump", () => {
    const pacote = criptografar(dump, chave);
    expect(pacote.includes("passwordHash")).toBe(false);
    expect(pacote.includes("sys_usuarios")).toBe(false);
  });

  it("chave errada e arquivo alterado são RECUSADOS (não devolvem lixo)", () => {
    const pacote = criptografar(dump, chave);
    expect(() => descriptografar(pacote, randomBytes(32))).toThrow();
    const adulterado = Buffer.from(pacote);
    adulterado[adulterado.length - 1] ^= 0xff;
    expect(() => descriptografar(adulterado, chave)).toThrow();
    expect(() => descriptografar(Buffer.from("qualquer coisa que nao e backup do portal"), chave)).toThrow(/cabeçalho/);
  });

  it("a mesma entrada sai diferente a cada envio (IV aleatório)", () => {
    expect(criptografar(dump, chave).equals(criptografar(dump, chave))).toBe(false);
  });

  it("chave do .env tem de ter 32 bytes", () => {
    expect(() => chaveDeCriptografia("")).toThrow(/32 bytes/);
    expect(() => chaveDeCriptografia(randomBytes(16).toString("base64"))).toThrow(/32 bytes/);
    expect(chaveDeCriptografia(randomBytes(32).toString("base64")).length).toBe(32);
  });
});

describe("trava: nada sai da VM sem criptografar", () => {
  it("o job valida a chave ANTES de qualquer envio, e envia o pacote cifrado", () => {
    const fonte = readFileSync(join("server", "backupRemoto.ts"), "utf8");
    const corpo = fonte.slice(fonte.indexOf("export async function enviarBackupDoDia"));
    const chave = corpo.indexOf("chaveDeCriptografia()");
    const envio = corpo.indexOf("new PutObjectCommand(");
    expect(chave).toBeGreaterThan(-1);
    expect(envio).toBeGreaterThan(chave);
    /* O corpo do PutObject é o `pacote` (cifrado), nunca o `conteudo` lido do disco. */
    expect(corpo.slice(envio, corpo.indexOf("})", envio))).toMatch(/Body: pacote/);
  });
});
