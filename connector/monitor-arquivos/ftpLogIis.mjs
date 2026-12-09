/**
 * Leitura INCREMENTAL do log do FTP do IIS (formato W3C) — usada pelo coletor para a "confirmação
 * de recebimento" dos Layouts Integração (Indicadores): quando o cliente baixa e APAGA o arquivo pelo
 * FTP, a linha `DELE … 250` diz quem (usuário), o quê (caminho) e quando.
 *
 * Módulo puro + uma função de leitura: sem estado global, para ser testado com linhas reais
 * (server/ftpLogIis.test.ts). O estado (arquivo + posição já lida) é de quem chama.
 *
 * Formato medido em 29/10/2026 (`C:\inetpub\logs\LogFiles\FTPSVC2` no SRV-ERP):
 *   #Fields: date time c-ip cs-username s-ip s-port cs-method cs-uri-stem sc-status sc-win32-status
 *            sc-substatus x-session x-fullpath
 * - Um arquivo por dia, `u_exAAMMDD.log`, com data e hora em **UTC** (o arquivo do dia fecha às 21h
 *   de Brasília). ~70 MB/dia — por isso a leitura continua de onde parou.
 * - Os campos são separados por espaço, e o IIS troca espaço dentro de um valor por `+`.
 */

import fs from "node:fs/promises";
import path from "node:path";

/** Campos padrão (o cabeçalho `#Fields:` do arquivo prevalece, se vier). */
export const CAMPOS_PADRAO = [
  "date", "time", "c-ip", "cs-username", "s-ip", "s-port", "cs-method",
  "cs-uri-stem", "sc-status", "sc-win32-status", "sc-substatus", "x-session", "x-fullpath",
];

/** Nome do arquivo do dia (UTC): 2026-10-29 → `u_ex261029.log`. */
export function nomeDoArquivo(dataUtc) {
  const d = new Date(dataUtc);
  const aa = String(d.getUTCFullYear()).slice(2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `u_ex${aa}${mm}${dd}.log`;
}

/** `#Fields: date time …` → lista de campos; outra linha → null. */
export function camposDoCabecalho(linha) {
  return linha.startsWith("#Fields:") ? linha.slice(8).trim().split(/\s+/) : null;
}

/**
 * Uma linha do log → exclusão bem-sucedida, ou `null` se não for `DELE` com status 250.
 * `pasta` é o caminho sem o nome do arquivo, como o FTP o mostra (relativo ao usuário, ex.:
 * `/catarinense/opendesk/pre`). `+` volta a ser espaço.
 */
export function lerExclusao(linha, campos = CAMPOS_PADRAO) {
  if (!linha || linha.startsWith("#")) return null;
  const v = linha.split(" ");
  const c = (nome) => {
    const i = campos.indexOf(nome);
    return i >= 0 && i < v.length && v[i] !== "-" ? v[i].replace(/\+/g, " ") : "";
  };
  if (c("cs-method").toUpperCase() !== "DELE" || c("sc-status") !== "250") return null;
  const caminho = c("x-fullpath");
  const usuario = c("cs-username");
  if (!caminho || !usuario || !c("date") || !c("time")) return null;
  const corte = caminho.lastIndexOf("/");
  return {
    ocorridoEm: `${c("date")}T${c("time")}Z`,
    usuario,
    pasta: corte > 0 ? caminho.slice(0, corte) : "/",
    arquivo: caminho.slice(corte + 1),
  };
}

/**
 * Lê o que há de NOVO em `arquivo` a partir de `posicao` (bytes) e devolve as exclusões, a posição
 * onde parou (só linhas COMPLETAS — a última pode estar sendo escrita) e os campos do cabeçalho.
 * Arquivo menor que a posição = foi recriado: recomeça do zero.
 */
export async function lerNovidades(arquivo, posicao = 0, campos = CAMPOS_PADRAO, maxBytes = 8 * 1024 * 1024) {
  const fh = await fs.open(arquivo, "r");
  try {
    const { size } = await fh.stat();
    let inicio = posicao > size ? 0 : posicao;
    const tamanho = Math.min(size - inicio, maxBytes);
    if (tamanho <= 0) return { exclusoes: [], posicao: inicio, campos, fim: true };
    const buf = Buffer.alloc(tamanho);
    await fh.read(buf, 0, tamanho, inicio);
    const texto = buf.toString("utf8");
    const ultimaQuebra = texto.lastIndexOf("\n");
    if (ultimaQuebra < 0) return { exclusoes: [], posicao: inicio, campos, fim: true };
    const completas = texto.slice(0, ultimaQuebra);
    let camposAtuais = campos;
    const exclusoes = [];
    for (const bruta of completas.split("\n")) {
      const linha = bruta.replace(/\r$/, "");
      const cab = camposDoCabecalho(linha);
      if (cab) {
        camposAtuais = cab;
        continue;
      }
      const e = lerExclusao(linha, camposAtuais);
      if (e) exclusoes.push(e);
    }
    const novaPosicao = inicio + Buffer.byteLength(completas, "utf8") + 1;
    return { exclusoes, posicao: novaPosicao, campos: camposAtuais, fim: novaPosicao >= size };
  } finally {
    await fh.close();
  }
}

/** Estado salvo em disco entre execuções: `{ arquivo, posicao, campos }`. */
export async function carregarEstado(caminho) {
  try {
    return JSON.parse(await fs.readFile(caminho, "utf8"));
  } catch {
    return null;
  }
}

export async function salvarEstado(caminho, estado) {
  await fs.mkdir(path.dirname(path.resolve(caminho)), { recursive: true });
  await fs.writeFile(caminho, JSON.stringify(estado));
}
