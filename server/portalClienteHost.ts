/**
 * Separação por HOSTNAME do Portal do Cliente (docs/portal-externo.md, seção 7).
 *
 * Um app só, duas portas de entrada. Com `PUBLIC_CLIENTE_BASE_URL` configurada
 * (ex.: `https://cliente.opendesk.example`), o portal do cliente fica na RAIZ do endereço dos
 * clientes — o cliente vê `cliente.opendesk.example/entrar`, não `…/cliente/entrar`:
 *
 * | Pedido chega por | Caminho | Resultado |
 * |---|---|---|
 * | host do cliente | telas do cliente (`/`, `/entrar`, `/primeiro-acesso`, `/redefinir-senha`), `/api/cliente/*`, relatório da CSP, arquivos estáticos | segue |
 * | host do cliente | `/cliente/…` (link antigo) | redireciona para o mesmo caminho sem o prefixo |
 * | host do cliente | qualquer outro (`/api/trpc`, `/admin`, `/login`, uploads…) | **404** |
 * | outro host | `/cliente/…` | redireciona para o host do cliente, sem o prefixo, com os parâmetros |
 * | outro host | `/api/cliente/*` | **404** |
 * | outro host | o resto | segue (portal interno) |
 *
 * A lista do host do cliente é de PERMITIDOS, não de proibidos: rota interna nova nasce fechada
 * para o cliente sem ninguém lembrar. Sem a variável (dev, ou antes do hostname existir), nada muda
 * e o portal do cliente responde em `/cliente` de qualquer host.
 *
 * O HTML servido pelo host do cliente leva a marca `META_PORTAL_CLIENTE` (`htmlDoPedido`): é por ela
 * que o navegador sabe que a raiz é o portal do cliente, e não o login dos colaboradores.
 *
 * ⚠️ Depende de o `Host` original chegar ao app. O cloudflared repassa o hostname público por
 * padrão; se alguém configurar `httpHostHeader` no túnel, todo pedido pareceria do portal interno.
 * Por isso o deploy confere com `curl` que `/api/trpc` responde 404 pelo host do cliente.
 */

import type { Express, NextFunction, Request, Response } from "express";

import { ENDPOINT_CLIENTE, META_PORTAL_CLIENTE, ROTA_CLIENTE, TELAS_CLIENTE } from "@shared/portalCliente";
import { ENV } from "./_core/env";

export type DecisaoHost =
  | { tipo: "seguir" }
  | { tipo: "redirecionar"; para: string }
  | { tipo: "negar" };

const TELAS = new Set<string>(Object.values(TELAS_CLIENTE));

/** Hostname de uma base pública (`https://cliente.x.com.br` → `cliente.x.com.br`), ou `null`. */
export function hostDaBase(base: string | null | undefined): string | null {
  if (!base) return null;
  try {
    return new URL(base).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** O pedido chegou pelo endereço dos clientes? (`Host` com ou sem porta, sem diferença de caixa) */
export function ehHostCliente(host: string, baseCliente: string | null): boolean {
  const alvo = hostDaBase(baseCliente);
  return !!alvo && host.trim().toLowerCase().replace(/:\d+$/, "") === alvo;
}

/** `/cliente/entrar` → `/entrar`; `/cliente` → `/`; outro caminho → `null`. */
function semPrefixoCliente(caminho: string): string | null {
  if (caminho === ROTA_CLIENTE) return "/";
  if (caminho.startsWith(`${ROTA_CLIENTE}/`)) return caminho.slice(ROTA_CLIENTE.length);
  return null;
}

/**
 * Onde o navegador entrega as violações da CSP (`server/cabecalhosSeguranca.ts`). Mora aqui, e não
 * lá, porque é esta lista de permitidos que precisa deixá-lo passar pelo host do cliente — a CSP vale
 * justamente nesse host.
 */
export const ENDPOINT_RELATORIO_CSP = "/api/csp-relatorio";

function ehApiCliente(caminho: string): boolean {
  return caminho === ENDPOINT_CLIENTE || caminho.startsWith(`${ENDPOINT_CLIENTE}/`);
}

/**
 * Arquivo estático que a tela do cliente precisa: o pacote do Vite (`/assets/*`) e os arquivos da
 * raiz de `client/public` (logos, ícones, manifesto). Em desenvolvimento, também o que o Vite serve
 * em tempo real (`/@vite`, `/src`, `/node_modules`).
 */
function ehArquivoPublico(caminho: string, producao: boolean): boolean {
  if (caminho.startsWith("/assets/")) return true;
  if (/^\/[\w.-]+\.(svg|png|jpe?g|ico|webp|webmanifest|txt|woff2?)$/i.test(caminho)) return true;
  if (!producao && /^\/(@|src\/|node_modules\/|__)/.test(caminho)) return true;
  return false;
}

export function decidirPorHost(p: {
  /** `Host` do pedido, com ou sem porta. */
  host: string;
  caminho: string;
  /** Parte `?…` da URL, já com o `?` (ou vazia). */
  consulta: string;
  baseCliente: string | null;
  producao: boolean;
}): DecisaoHost {
  if (!hostDaBase(p.baseCliente)) return { tipo: "seguir" };
  const semPrefixo = semPrefixoCliente(p.caminho);

  if (ehHostCliente(p.host, p.baseCliente)) {
    /* Link antigo, do tempo em que o portal do cliente morava em /cliente: tira o prefixo. */
    if (semPrefixo !== null) return { tipo: "redirecionar", para: `${semPrefixo}${p.consulta}` };
    if (
      TELAS.has(p.caminho) ||
      ehApiCliente(p.caminho) ||
      p.caminho === ENDPOINT_RELATORIO_CSP ||
      ehArquivoPublico(p.caminho, p.producao)
    ) {
      return { tipo: "seguir" };
    }
    return { tipo: "negar" };
  }

  if (semPrefixo !== null) {
    const base = p.baseCliente!.trim().replace(/\/+$/, "");
    return { tipo: "redirecionar", para: `${base}${semPrefixo}${p.consulta}` };
  }
  if (ehApiCliente(p.caminho)) return { tipo: "negar" };
  return { tipo: "seguir" };
}

/**
 * O `index.html` como deve sair para ESTE pedido: pelo host do cliente, com a marca que diz ao
 * navegador que a raiz é o portal do cliente; por qualquer outro, intacto.
 */
export function htmlDoPedido(html: string, host: string): string {
  if (!ehHostCliente(host, ENV.publicClienteBaseUrl || null)) return html;
  return html.replace("</head>", `  <meta name="${META_PORTAL_CLIENTE}" content="cliente" />\n  </head>`);
}

/** Registra a separação. Tem de vir ANTES de qualquer outra rota do Express. */
export function registrarSeparacaoPorHost(app: Express): void {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const indice = req.originalUrl.indexOf("?");
    const decisao = decidirPorHost({
      host: req.headers.host ?? "",
      caminho: req.path,
      consulta: indice >= 0 ? req.originalUrl.slice(indice) : "",
      baseCliente: ENV.publicClienteBaseUrl || null,
      producao: ENV.isProduction,
    });
    if (decisao.tipo === "seguir") return next();
    if (decisao.tipo === "redirecionar") return res.redirect(302, decisao.para);
    res.status(404).type("text/plain").send("Não encontrado.");
  });
}
