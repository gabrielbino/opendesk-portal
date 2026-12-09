/**
 * Cabeçalhos de segurança HTTP (server/cabecalhosSeguranca.ts).
 *
 * O modo de falhar é silencioso: sem os cabeçalhos a tela funciona igual, e o portal do cliente só
 * volta a poder ser emoldurado por outro site — ou volta a carregar script inline sem ninguém notar.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.PUBLIC_CLIENTE_BASE_URL = "https://cliente.opendesk.example";
});

import type { Express, NextFunction, Request, Response } from "express";
import {
  CSP_CONTEUDO_CLIENTE,
  UM_ANO_EM_SEGUNDOS,
  cabecalhosDeSeguranca,
  registrarCabecalhosDeSeguranca,
  registrarRelatorioCsp,
  resumoDaViolacao,
} from "./cabecalhosSeguranca";
import { ENDPOINT_RELATORIO_CSP } from "./portalClienteHost";

const raiz = (caminho: string) => new URL(`../${caminho}`, import.meta.url);

/** Roda o middleware registrado sobre um pedido falso e devolve os cabeçalhos gravados. */
function respostaPara(headers: Record<string, string>, protocolo: "http" | "https" = "http") {
  let handler: ((req: Request, res: Response, next: NextFunction) => void) | undefined;
  registrarCabecalhosDeSeguranca({ use: (h: typeof handler) => (handler = h) } as unknown as Express);
  const gravados: Record<string, string> = {};
  let seguiu = false;
  handler!(
    { headers, protocol: protocolo } as unknown as Request,
    { setHeader: (n: string, v: string) => (gravados[n] = v) } as unknown as Response,
    () => (seguiu = true),
  );
  return { gravados, seguiu };
}

/** Diretivas da CSP como mapa: `script-src` → `['self']`. */
function diretivas(csp: string): Map<string, string[]> {
  return new Map(
    csp.split(";").map((d) => {
      const [nome, ...valores] = d.trim().split(/\s+/);
      return [nome, valores] as [string, string[]];
    }),
  );
}

describe("cabecalhosDeSeguranca", () => {
  it("nosniff e Referrer-Policy em qualquer pedido", () => {
    for (const hostCliente of [true, false]) {
      for (const https of [true, false]) {
        const c = cabecalhosDeSeguranca({ hostCliente, https, producao: true });
        expect(c["X-Content-Type-Options"]).toBe("nosniff");
        expect(c["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
      }
    }
  });

  it("TRAVA: o host do cliente não pode ser emoldurado", () => {
    const c = cabecalhosDeSeguranca({ hostCliente: true, https: true, producao: false });
    expect(c["Content-Security-Policy"]).toBe("frame-ancestors 'none'");
    expect(c["X-Frame-Options"]).toBe("DENY");
    expect(c["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=()");
  });

  it("o portal interno segue podendo ser emoldurado e fica sem CSP nenhuma", () => {
    const c = cabecalhosDeSeguranca({ hostCliente: false, https: true, producao: true });
    expect(c["Content-Security-Policy"]).toBeUndefined();
    expect(c["Content-Security-Policy-Report-Only"]).toBeUndefined();
    expect(c["X-Frame-Options"]).toBeUndefined();
    expect(c["Permissions-Policy"]).toBeUndefined();
  });

  it("TRAVA: a CSP que VALE é só frame-ancestors; a de conteúdo segue em Report-Only", () => {
    const c = cabecalhosDeSeguranca({ hostCliente: true, https: true, producao: true });
    expect(c["Content-Security-Policy"]).not.toMatch(/script-src|default-src|style-src/);
    expect(c["Content-Security-Policy-Report-Only"]).toBe(CSP_CONTEUDO_CLIENTE);
  });

  it("a CSP de conteúdo fica fora do dev (o Vite injeta script inline e abre websocket)", () => {
    const c = cabecalhosDeSeguranca({ hostCliente: true, https: false, producao: false });
    expect(c["Content-Security-Policy-Report-Only"]).toBeUndefined();
  });

  it("TRAVA: HSTS só por HTTPS, de um ano, sem includeSubDomains nem preload", () => {
    for (const hostCliente of [true, false]) {
      expect(
        cabecalhosDeSeguranca({ hostCliente, https: false, producao: true })["Strict-Transport-Security"],
      ).toBeUndefined();
    }
    const hsts = cabecalhosDeSeguranca({ hostCliente: false, https: true, producao: true })[
      "Strict-Transport-Security"
    ];
    expect(hsts).toBe(`max-age=${UM_ANO_EM_SEGUNDOS}`);
    expect(UM_ANO_EM_SEGUNDOS).toBe(365 * 24 * 60 * 60);
    expect(hsts).not.toMatch(/includeSubDomains|preload/i);
  });
});

describe("CSP de conteúdo do portal do cliente", () => {
  const d = diretivas(CSP_CONTEUDO_CLIENTE);

  it("TRAVA: script só do próprio portal — nada de inline, eval nem domínio de fora", () => {
    expect(d.get("script-src")).toEqual(["'self'"]);
    expect(d.get("default-src")).toEqual(["'self'"]);
    expect(CSP_CONTEUDO_CLIENTE).not.toMatch(/unsafe-eval|\*/);
    /* 'unsafe-inline' só pode aparecer no style-src */
    for (const [nome, valores] of d) {
      if (nome !== "style-src") expect(valores, nome).not.toContain("'unsafe-inline'");
    }
  });

  it("libera só o que a tela usa: fontes do Google, imagem data:/blob:, API no mesmo endereço", () => {
    expect(d.get("style-src")).toEqual(["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]);
    expect(d.get("font-src")).toEqual(["'self'", "https://fonts.gstatic.com"]);
    expect(d.get("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(d.get("connect-src")).toEqual(["'self'"]);
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("frame-ancestors")).toEqual(["'none'"]);
  });

  it("entrega as violações na rota que o host do cliente deixa passar", () => {
    expect(d.get("report-uri")).toEqual([ENDPOINT_RELATORIO_CSP]);
  });
});

describe("registrarCabecalhosDeSeguranca", () => {
  it("pelo host do cliente atrás do túnel (HTTPS no x-forwarded-proto): moldura proibida e HSTS", () => {
    const { gravados, seguiu } = respostaPara({ host: "cliente.opendesk.example", "x-forwarded-proto": "https" });
    expect(seguiu).toBe(true);
    expect(gravados["X-Frame-Options"]).toBe("DENY");
    expect(gravados["Strict-Transport-Security"]).toBe(`max-age=${UM_ANO_EM_SEGUNDOS}`);
  });

  it("pelo host interno: sem moldura; em HTTP local, sem HSTS", () => {
    const { gravados, seguiu } = respostaPara({ host: "localhost:3000" });
    expect(seguiu).toBe(true);
    expect(gravados["X-Content-Type-Options"]).toBe("nosniff");
    expect(gravados["X-Frame-Options"]).toBeUndefined();
    expect(gravados["Strict-Transport-Security"]).toBeUndefined();
  });
});

describe("relatório de violação da CSP", () => {
  const relatorio = (r: Record<string, string>) => ({ "csp-report": r });

  it("resume diretiva, o que seria bloqueado e a página", () => {
    expect(
      resumoDaViolacao(
        relatorio({
          "document-uri": "https://cliente.opendesk.example/notas",
          "effective-directive": "script-src-elem",
          "violated-directive": "script-src-elem",
          "blocked-uri": "inline",
        }),
      ),
    ).toEqual({ diretiva: "script-src-elem", bloqueado: "inline", pagina: "/notas" });
  });

  it("sem effective-directive, usa a primeira palavra da violated-directive (navegador antigo)", () => {
    expect(
      resumoDaViolacao(relatorio({ "violated-directive": "img-src 'self' data:", "blocked-uri": "https://x.com/a.png" })),
    ).toEqual({ diretiva: "img-src", bloqueado: "https://x.com/a.png", pagina: "" });
  });

  it("TRAVA: o token da redefinição de senha (na consulta) nunca chega ao log", () => {
    const v = resumoDaViolacao(
      relatorio({
        "document-uri": "https://cliente.opendesk.example/redefinir-senha?t=SEGREDO123",
        "effective-directive": "connect-src",
        "blocked-uri": "https://fora.com/coleta?t=SEGREDO123#x",
      }),
    );
    expect(JSON.stringify(v)).not.toContain("SEGREDO123");
    expect(v).toEqual({ diretiva: "connect-src", bloqueado: "https://fora.com/coleta", pagina: "/redefinir-senha" });
  });

  it("recusa o que não é relatório", () => {
    for (const corpo of [null, "x", 1, {}, { "csp-report": "x" }, relatorio({ "effective-directive": "x; rm" })]) {
      expect(resumoDaViolacao(corpo)).toBeNull();
    }
  });

  afterEach(() => vi.restoreAllMocks());

  it("a rota responde 204 e registra cada violação distinta uma vez só", () => {
    const rotas: Record<string, (req: Request, res: Response) => void> = {};
    registrarRelatorioCsp({
      post: (caminho: string, ...manipuladores: ((req: Request, res: Response) => void)[]) =>
        (rotas[caminho] = manipuladores[manipuladores.length - 1]),
    } as unknown as Express);
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const status: number[] = [];
    const res = { status: (s: number) => (status.push(s), { end: () => {} }) } as unknown as Response;
    const corpo = relatorio({ "effective-directive": "style-src-elem", "blocked-uri": "inline", "document-uri": "https://c/x" });
    rotas[ENDPOINT_RELATORIO_CSP]({ body: corpo } as Request, res);
    rotas[ENDPOINT_RELATORIO_CSP]({ body: corpo } as Request, res);
    rotas[ENDPOINT_RELATORIO_CSP]({ body: "lixo" } as Request, res);
    expect(status).toEqual([204, 204, 204]);
    expect(aviso).toHaveBeenCalledTimes(1);
  });
});

describe("TRAVA de fonte: o servidor registra os cabeçalhos antes de qualquer rota", () => {
  const fonte = readFileSync(new URL("./_core/index.ts", import.meta.url), "utf8");

  it("logo depois da separação por host e antes do primeiro app.use/registro de rota", () => {
    const separacao = fonte.indexOf("registrarSeparacaoPorHost(app);");
    const cabecalhos = fonte.indexOf("registrarCabecalhosDeSeguranca(app);");
    const primeiroUse = fonte.indexOf("app.use(");
    expect(separacao).toBeGreaterThan(-1);
    expect(cabecalhos).toBeGreaterThan(separacao);
    expect(cabecalhos).toBeLessThan(primeiroUse);
    expect(cabecalhos).toBeLessThan(fonte.indexOf("registerStorageProxy(app);"));
    expect(fonte).toContain("registrarRelatorioCsp(app);");
  });
});

describe("TRAVA: nada no build injeta script inline (a CSP de conteúdo depende disso)", () => {
  it("os plugins do Manus não voltam ao vite.config nem ao package.json", () => {
    const vite = readFileSync(raiz("vite.config.ts"), "utf8");
    const pacote = readFileSync(raiz("package.json"), "utf8");
    for (const nome of ["vite-plugin-manus-runtime", "vite-plugin-jsx-loc", "debug-collector"]) {
      expect(vite, nome).not.toContain(nome);
      expect(pacote, nome).not.toContain(nome);
    }
    expect(existsSync(raiz("client/public/__manus__"))).toBe(false);
  });

  it("o index.html só tem script por src, nunca com corpo", () => {
    const html = readFileSync(raiz("client/index.html"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const [, atributos, corpo] of scripts) {
      expect(atributos).toMatch(/\bsrc=/);
      expect(corpo.trim()).toBe("");
    }
  });
});
