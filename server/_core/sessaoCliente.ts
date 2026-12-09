/**
 * Sessão do PORTAL DO CLIENTE — cookie e JWT próprios, que nunca se confundem com a sessão interna.
 *
 * Três barreiras, cada uma suficiente sozinha:
 *
 * 1. **Cookie com outro nome** (`cliente_sessao` × `app_session_id`): o `sdk.authenticateRequest`
 *    nem lê este cookie, e o contexto do cliente nem lê o interno.
 * 2. **Chave derivada**: o JWT do cliente é assinado com `HMAC(JWT_SECRET, "sessao-cliente")`, não
 *    com o `JWT_SECRET` direto. Um token de um lado falha na assinatura do outro.
 * 3. **`aud: "cliente"`** conferido na verificação.
 *
 * Sem a 2, um JWT do cliente com os campos certos (`openId`, `appId`, `name`) validaria como sessão
 * interna — e um cliente viraria colaborador. A trava está em `server/portalCliente.test.ts`.
 */

import { createHmac } from "node:crypto";
import type { Request, Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import { parse as parseCookieHeader } from "cookie";

import { COOKIE_CLIENTE, SESSAO_CLIENTE_DIAS } from "@shared/portalCliente";
import { getSessionCookieOptions } from "./cookies";
import { ENV } from "./env";

const AUDIENCIA = "cliente";
const VALIDADE_MS = SESSAO_CLIENTE_DIAS * 24 * 60 * 60 * 1000;

function chave(): Uint8Array {
  if (!ENV.cookieSecret) {
    /* Assinar com chave vazia pareceria funcionar e não protegeria nada. */
    throw new Error("JWT_SECRET não configurado: impossível assinar a sessão do cliente.");
  }
  return new Uint8Array(createHmac("sha256", ENV.cookieSecret).update("sessao-cliente").digest());
}

export type SessaoCliente = { contaId: number; versao: number };

export async function assinarSessaoCliente(sessao: SessaoCliente): Promise<string> {
  return new SignJWT({ tv: sessao.versao })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(String(sessao.contaId))
    .setAudience(AUDIENCIA)
    .setIssuedAt()
    .setExpirationTime(Math.floor((Date.now() + VALIDADE_MS) / 1000))
    .sign(chave());
}

/** `null` para qualquer coisa que não seja uma sessão de cliente válida — nunca lança. */
export async function verificarSessaoCliente(token: string | null | undefined): Promise<SessaoCliente | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, chave(), {
      algorithms: ["HS256"],
      audience: AUDIENCIA,
    });
    const contaId = Number(payload.sub);
    const versao = payload.tv;
    if (!Number.isInteger(contaId) || contaId <= 0 || typeof versao !== "number") return null;
    return { contaId, versao };
  } catch {
    return null;
  }
}

export function lerCookieCliente(req: Request): string | null {
  const cabecalho = req.headers.cookie;
  if (!cabecalho) return null;
  return parseCookieHeader(cabecalho)[COOKIE_CLIENTE] ?? null;
}

export async function gravarCookieCliente(req: Request, res: Response, sessao: SessaoCliente): Promise<void> {
  res.cookie(COOKIE_CLIENTE, await assinarSessaoCliente(sessao), {
    ...getSessionCookieOptions(req),
    maxAge: VALIDADE_MS,
  });
}

export function apagarCookieCliente(req: Request, res: Response): void {
  res.clearCookie(COOKIE_CLIENTE, { ...getSessionCookieOptions(req), maxAge: -1 });
}
