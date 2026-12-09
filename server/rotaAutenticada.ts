/**
 * Peças compartilhadas das rotas Express que tocam arquivo (upload/download), fora do tRPC.
 *
 * Existe porque essas rotas não têm o `ctx` do tRPC, e cada uma reimplementava a guarda — ou não
 * implementava: o `/api/upload` (removido em set/2026) gravava no storage sem sessão e com a CHAVE
 * escolhida pelo cliente. Daqui para frente, rota nova de arquivo usa estas funções.
 */
import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { Request } from "express";

import type { User } from "../drizzle/schema";
import { type Action, type Module, hasPermission } from "@shared/permissions";
import { sdk } from "./_core/sdk";
import { comPermissoesEfetivas } from "./permissoesEfetivas";
import { storageGet } from "./storage";

/**
 * O usuário da sessão, com a permissão EFETIVA (grupo ∪ individual) já resolvida — o mesmo objeto
 * que o `createContext` do tRPC monta. `null` sem sessão válida.
 *
 * ⚠️ Nunca confira permissão sobre o retorno cru do `sdk.authenticateRequest`: ali estão só as
 * permissões INDIVIDUAIS (o delta), e quem recebe acesso pelo grupo seria recusado.
 */
export async function usuarioDaRequisicao(req: Request): Promise<User | null> {
  try {
    return await comPermissoesEfetivas(await sdk.authenticateRequest(req));
  } catch {
    return null;
  }
}

/** O usuário tem ALGUMA das ações pedidas no módulo? (Admin tem todas.) */
export function temAlgumaPermissao(user: User, module: Module, acoes: Action[]): boolean {
  return acoes.some((acao) => hasPermission(user, module, acao));
}

/**
 * Nome de arquivo seguro para compor a CHAVE do storage.
 *
 * ⚠️ O nome vem do cliente. Sem esta limpeza, um nome com `../` escapa da pasta e grava onde quiser
 * dentro do storage — e no driver local isso é o disco da VM. Mantemos só o nome final, sem
 * separadores, sem caractere de controle.
 */
export function nomeSeguro(nome: unknown): string {
  const bruto = typeof nome === "string" ? nome : "";
  const semCaminho = bruto.split(/[\\/]/).pop() ?? "";
  /* Lista BRANCA, não lista negra: enumerar o que é proibido (controle, `..`, `:`…) sempre deixa
     um caso de fora. O nome original, para exibir, fica no banco — aqui só se monta a chave. */
  const limpo = semCaminho
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._]+/, "")
    .slice(0, 120);
  return limpo || "arquivo";
}

/**
 * Chave de storage montada pelo SERVIDOR: `<pasta>/<epoch>-<aleatório>-<nome>`.
 *
 * O aleatório é de `crypto` (não `Math.random`): a chave é o que separa o arquivo de quem não
 * deveria vê-lo nas rotas de storage que só pedem sessão, então ela não pode ser adivinhável.
 */
export function chaveDeArquivo(pasta: string, nomeOriginal: unknown): string {
  return `${pasta}/${Date.now()}-${randomBytes(8).toString("hex")}-${nomeSeguro(nomeOriginal)}`;
}

const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A chave foi emitida por `chaveDeArquivo` PARA esta pasta? (`"tickets/12"`, `"projects/3"`,
 * `"chat/7"`, `"contratos-repasse"`.)
 *
 * É a guarda de quem REGISTRA um arquivo depois do upload (anexo de chamado, imagem de comentário,
 * anexo de projeto, imagem do chat, PDF do contrato). Sem ela o cliente mandava `fileUrl`/`fileKey`
 * livres, e dava para: registrar um link externo qualquer com cara de anexo do portal, ou apontar
 * para o arquivo de OUTRO chamado/projeto e passar a vê-lo no seu (set/2026).
 */
export function ehChaveEmitida(chave: string, pasta: string): boolean {
  return new RegExp(
    `^${escaparRegex(pasta)}/\\d{13}-[0-9a-f]{16}-[A-Za-z0-9][A-Za-z0-9._-]{0,119}$`,
  ).test(chave);
}

/**
 * Confere a chave e devolve a URL do arquivo, montada pelo SERVIDOR a partir dela — a URL que o
 * cliente mandasse não é aceita (era gravada como veio e exibida como link).
 */
export async function arquivoDaPasta(
  chave: string,
  pasta: string,
): Promise<{ fileKey: string; fileUrl: string }> {
  if (!ehChaveEmitida(chave, pasta)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Arquivo inválido — envie de novo." });
  }
  const { url } = await storageGet(chave);
  return { fileKey: chave, fileUrl: url };
}
