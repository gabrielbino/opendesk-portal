/**
 * Separação por hostname do Portal do Cliente (server/portalClienteHost.ts).
 *
 * O modo de falhar é silencioso: se uma rota interna passar pelo host dos clientes, nada quebra — o
 * portal interno só fica servido por um endereço que não devia servi-lo.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.PUBLIC_CLIENTE_BASE_URL = "https://cliente.opendesk.example";
});

import { ENDPOINT_RELATORIO_CSP, decidirPorHost, hostDaBase, htmlDoPedido } from "./portalClienteHost";
import { META_PORTAL_CLIENTE, TELAS_CLIENTE, linkRedefinicaoCliente } from "../shared/portalCliente";

const BASE = "https://cliente.opendesk.example";

function por(host: string, caminho: string, extra: { consulta?: string; producao?: boolean; base?: string | null } = {}) {
  return decidirPorHost({
    host,
    caminho,
    consulta: extra.consulta ?? "",
    baseCliente: extra.base === undefined ? BASE : extra.base,
    producao: extra.producao ?? true,
  });
}

describe("sem endereço dos clientes configurado", () => {
  it("nada muda: o portal do cliente responde em /cliente de qualquer host", () => {
    for (const caminho of ["/", "/cliente/entrar", "/api/cliente/trpc/sessao.eu", "/api/trpc/auth.me"]) {
      expect(por("portal.opendesk.example", caminho, { base: null })).toEqual({ tipo: "seguir" });
    }
  });

  it("base inválida conta como não configurada", () => {
    expect(hostDaBase("isto não é url")).toBeNull();
    expect(por("x", "/admin", { base: "isto não é url" })).toEqual({ tipo: "seguir" });
  });
});

describe("pelo endereço dos clientes", () => {
  const cliente = (caminho: string, extra: { consulta?: string; producao?: boolean } = {}) =>
    por("cliente.opendesk.example", caminho, extra);

  it("o portal do cliente fica na raiz, junto com a API dele e os arquivos estáticos", () => {
    for (const caminho of [
      "/",
      "/entrar",
      "/primeiro-acesso",
      "/redefinir-senha",
      "/api/cliente/trpc/sessao.eu,financeiro.titulos",
      "/assets/index-abc123.js",
      "/logo-opendesk-dashboard.svg",
      "/favicon.ico",
      "/site.webmanifest",
    ]) {
      expect(cliente(caminho), caminho).toEqual({ tipo: "seguir" });
    }
  });

  it("link antigo com /cliente perde o prefixo e mantém os parâmetros", () => {
    expect(cliente("/cliente/redefinir-senha", { consulta: "?t=abc" })).toEqual({
      tipo: "redirecionar",
      para: "/redefinir-senha?t=abc",
    });
    expect(cliente("/cliente")).toEqual({ tipo: "redirecionar", para: "/" });
  });

  /* TRAVA: tudo o que é interno responde 404 por aqui. */
  it("nada do portal interno responde", () => {
    for (const caminho of [
      "/login",
      "/dashboard",
      "/admin/contas-cliente",
      "/api/trpc/auth.me",
      "/api/upload",
      "/api/upload-attachment",
      "/api/scheduled/ticket-auto-close",
      "/api/parcial/heartbeat",
      "/api/connector/sync",
      "/local-storage/tickets/1/a.png",
      "/manus-storage/x",
      "/clientes",
      "/cliente-falso",
      `${ENDPOINT_RELATORIO_CSP}/x`,
      `${ENDPOINT_RELATORIO_CSP}x`,
    ]) {
      expect(cliente(caminho), caminho).toEqual({ tipo: "negar" });
    }
  });

  it("o relatório da CSP passa: é neste host que a CSP vale", () => {
    expect(cliente(ENDPOINT_RELATORIO_CSP)).toEqual({ tipo: "seguir" });
  });

  it("o código-fonte do Vite só passa em desenvolvimento", () => {
    expect(cliente("/src/main.tsx", { producao: true })).toEqual({ tipo: "negar" });
    expect(cliente("/@vite/client", { producao: true })).toEqual({ tipo: "negar" });
    expect(cliente("/src/main.tsx", { producao: false })).toEqual({ tipo: "seguir" });
  });

  it("reconhece o host com porta e em maiúsculas", () => {
    expect(por("Cliente.opendesk.example:443", "/api/trpc/auth.me")).toEqual({ tipo: "negar" });
  });

  /* Só o endereço EXATO da variável é o dos clientes: com o túnel num nome e a variável noutro
     (o plural `clientes.` de antes), o endereço do túnel cairia no portal interno. */
  it("só o endereço configurado é o dos clientes — um parecido não é", () => {
    expect(por("clientes.opendesk.example", "/api/cliente/trpc/sessao.eu")).toEqual({ tipo: "negar" });
  });
});

describe("pelo endereço do portal interno", () => {
  const interno = (caminho: string, consulta = "") => por("portal.opendesk.example", caminho, { consulta });

  it("as telas do cliente vão para a raiz do endereço dos clientes, com o link inteiro", () => {
    expect(interno("/cliente/redefinir-senha", "?t=abc")).toEqual({
      tipo: "redirecionar",
      para: "https://cliente.opendesk.example/redefinir-senha?t=abc",
    });
    expect(interno("/cliente")).toEqual({ tipo: "redirecionar", para: "https://cliente.opendesk.example/" });
  });

  it("o primeiro acesso pelo prefixo antigo chega à raiz com a origem da campanha", () => {
    expect(interno("/cliente/primeiro-acesso", "?o=nf")).toEqual({
      tipo: "redirecionar",
      para: "https://cliente.opendesk.example/primeiro-acesso?o=nf",
    });
  });

  it("a API do cliente não responde por aqui", () => {
    expect(interno("/api/cliente/trpc/sessao.eu")).toEqual({ tipo: "negar" });
  });

  it("o portal interno segue normal", () => {
    for (const caminho of ["/", "/login", "/entrar", "/api/trpc/auth.me", "/clientes"]) {
      expect(interno(caminho), caminho).toEqual({ tipo: "seguir" });
    }
  });
});

describe("link de nova senha do cliente", () => {
  it("com o endereço dos clientes, aponta para a raiz dele", () => {
    expect(linkRedefinicaoCliente("https://cliente.opendesk.example/", "a+b", true)).toBe(
      "https://cliente.opendesk.example/redefinir-senha?t=a%2Bb",
    );
  });
  it("sem ele, aponta para o prefixo do portal interno", () => {
    expect(linkRedefinicaoCliente("https://portal.opendesk.example", "abc", false)).toBe(
      "https://portal.opendesk.example/cliente/redefinir-senha?t=abc",
    );
  });
});

/*
  TRAVA: só o HTML servido pelo endereço dos clientes leva a marca. Sem ela, a raiz dos clientes
  abriria o login dos colaboradores; com ela no host errado, o portal interno abriria o do cliente.
*/
describe("marca do portal do cliente no HTML", () => {
  const html = "<html><head><title>x</title></head><body></body></html>";

  it("pelo endereço dos clientes, o HTML sai marcado", () => {
    expect(htmlDoPedido(html, "cliente.opendesk.example")).toContain(`name="${META_PORTAL_CLIENTE}" content="cliente"`);
  });

  it("pelo portal interno, o HTML sai intacto", () => {
    expect(htmlDoPedido(html, "portal.opendesk.example")).toBe(html);
    expect(htmlDoPedido(html, "localhost:3000")).toBe(html);
  });
});

/*
  TRAVA: a separação é a PRIMEIRA coisa registrada no Express. Registrada depois de uma rota, essa
  rota responderia pelo endereço dos clientes antes de a separação ser consultada.
*/
describe("trava: a separação vem antes de qualquer rota", () => {
  it("registrarSeparacaoPorHost aparece antes do primeiro app.use/get/post e register*(app)", () => {
    const fonte = readFileSync("server/_core/index.ts", "utf8");
    const separacao = fonte.indexOf("registrarSeparacaoPorHost(app)");
    const primeiraRota = fonte.search(/\bapp\.(use|get|post|all)\(|\bregister\w+\(app\)/);
    expect(separacao).toBeGreaterThan(0);
    expect(separacao).toBeLessThan(primeiraRota);
  });
});

/*
  TRAVA: toda tela do portal do cliente vem de `TELAS_CLIENTE`. É essa lista que o servidor deixa
  passar pelo endereço dos clientes — uma `<Route path="/nova">` escrita à mão funcionaria em
  `/cliente/nova` e daria 404 no endereço dos clientes.
*/
/*
  TRAVA: o QR code do folheto grampeado nas notas fiscais já está IMPRESSO apontando para
  `https://cliente.opendesk.example/primeiro-acesso?o=nf` (docs/divulgacao-folheto-nf.md). Renomear a
  tela ou tirá-la do registro não quebra nada aqui dentro — só faz cada folheto em circulação abrir
  um 404.
*/
describe("trava: a rota do QR do folheto da nota fiscal", () => {
  it("/primeiro-acesso segue no registro, aceita pelo endereço dos clientes e com a <Route>", () => {
    expect(TELAS_CLIENTE.primeiroAcesso).toBe("/primeiro-acesso");
    expect(por("cliente.opendesk.example", "/primeiro-acesso", { consulta: "?o=nf" })).toEqual({ tipo: "seguir" });
    const raiz = readFileSync("client/src/pages/cliente/PortalClienteRaiz.tsx", "utf8");
    expect(raiz).toMatch(/<Route\s+path=\{TELAS_CLIENTE\.primeiroAcesso\}/);
  });

  it("a tela de entrada abre no primeiro acesso por esse caminho", () => {
    const fonte = readFileSync("client/src/pages/cliente/ClienteEntrar.tsx", "utf8");
    expect(fonte).toMatch(/TELAS_CLIENTE\.primeiroAcesso\s*\?\s*"identificar"/);
  });
});

describe("trava: telas do cliente saem do registro", () => {
  it("nenhuma <Route path> do portal do cliente é escrita à mão", () => {
    const fonte = readFileSync("client/src/pages/cliente/PortalClienteRaiz.tsx", "utf8");
    const caminhos = Array.from(fonte.matchAll(/<Route\s+path=\{?([^}\s>]+)/g)).map((m) => m[1]);
    expect(caminhos.length).toBeGreaterThan(0);
    for (const c of caminhos) expect(c, c).toMatch(/^TELAS_CLIENTE\./);
  });
});
