/**
 * Cabeçalhos de segurança HTTP (docs/portal-externo.md, "Cabeçalhos de segurança").
 *
 * Etapa 1 — nenhum deles restringe o que a página carrega, então não há como quebrar tela:
 *
 * | Cabeçalho | Onde | Por quê |
 * |---|---|---|
 * | `X-Content-Type-Options: nosniff` | tudo | o navegador não "adivinha" tipo: arquivo servido como texto não vira script |
 * | `Referrer-Policy: strict-origin-when-cross-origin` | tudo | link para fora (Sefaz, WhatsApp) leva só o domínio, nunca o caminho |
 * | `Content-Security-Policy: frame-ancestors 'none'` + `X-Frame-Options: DENY` | host do cliente | ninguém emoldura o portal do cliente (clickjacking) |
 * | `Permissions-Policy` | host do cliente | o portal do cliente não usa câmera, microfone nem localização |
 * | `Strict-Transport-Security: max-age=31536000` | pedido por HTTPS | o navegador não volta a tentar HTTP |
 *
 * A moldura fica liberada no portal INTERNO de propósito: não há inventário de quem o embute (Modo
 * TV, painéis em outra ferramenta), e lá o risco é menor (só colaborador logado).
 *
 * O HSTS vai sem `includeSubDomains`/`preload` até inventariar os subdomínios de `opendesk.example`: com
 * eles, um subdomínio que ainda responda só em HTTP ficaria inacessível por um ano, sem volta pelo
 * servidor. Por HTTP ele não sai (o navegador o ignoraria, e em dev travaria o `localhost`).
 *
 * Etapa 2 — a CSP de CONTEÚDO (`CSP_CONTEUDO_CLIENTE`), só no host do cliente e por enquanto em
 * **Report-Only**: o navegador não bloqueia nada, só entrega ao `ENDPOINT_RELATORIO_CSP` o que
 * bloquearia, e o servidor registra no log. Ela só ficou viável depois de tirar os plugins do Manus do
 * build (o runtime embutia um script inline de ~360 KB). Passar a valer = trocar o nome do cabeçalho,
 * depois de um período sem relatório no log. Fica fora do dev: o Vite injeta script inline e abre
 * websocket em outra porta, e isso apareceria como violação que a produção não tem.
 */

import express, { type Express, type NextFunction, type Request, type Response } from "express";

import { ENV } from "./_core/env";
import { isSecureRequest } from "./_core/cookies";
import { ENDPOINT_RELATORIO_CSP, ehHostCliente } from "./portalClienteHost";

export const UM_ANO_EM_SEGUNDOS = 31_536_000;

/**
 * O que a página do portal do cliente pode carregar. `'unsafe-inline'` só no `style-src`: o `sonner`
 * injeta `<style>` e o React escreve `style=`; script inline, nunca.
 */
export const CSP_CONTEUDO_CLIENTE = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  `report-uri ${ENDPOINT_RELATORIO_CSP}`,
].join("; ");

export function cabecalhosDeSeguranca(p: {
  /** O pedido chegou pelo endereço dos clientes? */
  hostCliente: boolean;
  /** O pedido chegou por HTTPS (direto ou pelo proxy)? */
  https: boolean;
  /** Produção? (a CSP de conteúdo fica fora do dev) */
  producao: boolean;
}): Record<string, string> {
  const cabecalhos: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
  if (p.hostCliente) {
    cabecalhos["Content-Security-Policy"] = "frame-ancestors 'none'";
    cabecalhos["X-Frame-Options"] = "DENY";
    cabecalhos["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    if (p.producao) cabecalhos["Content-Security-Policy-Report-Only"] = CSP_CONTEUDO_CLIENTE;
  }
  if (p.https) {
    cabecalhos["Strict-Transport-Security"] = `max-age=${UM_ANO_EM_SEGUNDOS}`;
  }
  return cabecalhos;
}

/**
 * Registra os cabeçalhos em todo pedido. Vem logo depois da separação por host e antes de qualquer
 * rota, para valer também nos arquivos estáticos e no `index.html`.
 */
export function registrarCabecalhosDeSeguranca(app: Express): void {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const cabecalhos = cabecalhosDeSeguranca({
      hostCliente: ehHostCliente(req.headers.host ?? "", ENV.publicClienteBaseUrl || null),
      https: isSecureRequest(req),
      producao: ENV.isProduction,
    });
    for (const [nome, valor] of Object.entries(cabecalhos)) res.setHeader(nome, valor);
    next();
  });
}

// ─── Relatório de violação da CSP ───

export type ViolacaoCsp = { diretiva: string; bloqueado: string; pagina: string };

const LIMITE_CAMPO = 200;

/**
 * URL sem consulta nem fragmento. A página de redefinir senha leva o TOKEN na consulta (`?t=…`), e o
 * relatório da CSP traz a URL inteira: sem este corte, o token iria parar no log do servidor.
 */
function semConsulta(valor: string): string {
  try {
    const url = new URL(valor);
    return `${url.origin}${url.pathname}`.slice(0, LIMITE_CAMPO);
  } catch {
    /* "inline", "eval", "data", "self"… ou lixo: só a palavra, sem nada depois de ? ou # */
    return valor.split(/[?#]/)[0].slice(0, LIMITE_CAMPO);
  }
}

/**
 * O essencial de um relatório `application/csp-report` (o formato do `report-uri`), ou `null` se o
 * corpo não for um. A rota é pública (o navegador envia sem sessão), então nada do corpo vai ao log
 * sem passar por aqui.
 */
export function resumoDaViolacao(corpo: unknown): ViolacaoCsp | null {
  if (!corpo || typeof corpo !== "object") return null;
  const r = (corpo as Record<string, unknown>)["csp-report"];
  if (!r || typeof r !== "object") return null;
  const campo = (nome: string) => {
    const v = (r as Record<string, unknown>)[nome];
    return typeof v === "string" ? v : "";
  };
  const diretiva = (campo("effective-directive") || campo("violated-directive")).split(" ")[0];
  if (!/^[a-z-]{1,40}$/.test(diretiva)) return null;
  let pagina = "";
  try {
    pagina = new URL(campo("document-uri")).pathname.slice(0, LIMITE_CAMPO);
  } catch {
    /* sem página reconhecível: registra mesmo assim, a diretiva é o que importa */
  }
  return { diretiva, bloqueado: semConsulta(campo("blocked-uri")) || "(vazio)", pagina };
}

/** Cada violação distinta vai ao log uma vez por processo; acima do teto, nenhuma nova. */
const TETO_VIOLACOES_DISTINTAS = 200;
const jaRegistradas = new Set<string>();

/**
 * A rota que recebe os relatórios. Responde 204 sempre (o navegador não faz nada com a resposta, e
 * diferenciar viraria sonda). Corpo pequeno: relatório de verdade tem poucas centenas de bytes.
 */
export function registrarRelatorioCsp(app: Express): void {
  app.post(
    ENDPOINT_RELATORIO_CSP,
    express.json({ type: ["application/csp-report", "application/json"], limit: "16kb" }),
    (req: Request, res: Response) => {
      const v = resumoDaViolacao(req.body);
      if (v) {
        const chave = `${v.diretiva}|${v.bloqueado}|${v.pagina}`;
        if (!jaRegistradas.has(chave) && jaRegistradas.size < TETO_VIOLACOES_DISTINTAS) {
          jaRegistradas.add(chave);
          console.warn(`[CSP] ${v.diretiva} bloquearia ${v.bloqueado} em ${v.pagina || "(página?)"}`);
        }
      }
      res.status(204).end();
    },
  );
}
