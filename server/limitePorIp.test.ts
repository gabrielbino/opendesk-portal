/**
 * Limite por IP dos formulários públicos do portal do cliente (server/limitePorIp.ts).
 *
 * O modo de falhar é silencioso: sem o limite, ou com o IP lido do lugar errado, tudo funciona igual
 * — só que quem varre CNPJs passa a não esbarrar em nada (ou todo mundo esbarra junto, contado como
 * 127.0.0.1).
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import {
  LIMITE_PEDIDO_CODIGO,
  TETO_CHAVES,
  avaliarLimiteIp,
  chaveDoIp,
  consumirLimiteIp,
  exigirLimiteIp,
  ipDoPedido,
  mensagemLimiteIp,
  zerarLimitesIp,
} from "./limitePorIp";

const HORA = 60 * 60_000;
const limite = { max: 3, janelaMs: HORA };

describe("ipDoPedido", () => {
  const pelo = (remoto: string | undefined, cabecalhos: Record<string, string> = {}) =>
    ipDoPedido({ remoto, cabecalhos });

  it("pelo túnel da Cloudflare (conexão do loopback): CF-Connecting-IP", () => {
    expect(pelo("127.0.0.1", { "cf-connecting-ip": "200.10.20.30" })).toBe("200.10.20.30");
    expect(pelo("::ffff:127.0.0.1", { "cf-connecting-ip": "200.10.20.30" })).toBe("200.10.20.30");
    expect(pelo("::1", { "cf-connecting-ip": "2804:14c:1::5" })).toBe("2804:14c:1::5");
  });

  it("pelo nginx da rede interna: X-Real-IP", () => {
    expect(pelo("127.0.0.1", { "x-real-ip": "10.0.36.17" })).toBe("10.0.36.17");
  });

  it("TRAVA: CF-Connecting-IP vence X-Real-IP (pela Cloudflare, um X-Real-IP inventado chega intacto)", () => {
    expect(pelo("127.0.0.1", { "cf-connecting-ip": "200.10.20.30", "x-real-ip": "1.1.1.1" })).toBe("200.10.20.30");
  });

  it("TRAVA: conexão que não vem do loopback ignora qualquer cabeçalho", () => {
    expect(pelo("10.0.36.17", { "cf-connecting-ip": "8.8.8.8", "x-real-ip": "9.9.9.9" })).toBe("10.0.36.17");
    expect(pelo("::ffff:10.0.36.17", { "cf-connecting-ip": "8.8.8.8" })).toBe("10.0.36.17");
  });

  it("cabeçalho que não é IP é ignorado; lista fica com o primeiro", () => {
    expect(pelo("127.0.0.1", { "cf-connecting-ip": "lixo", "x-real-ip": "10.0.0.1" })).toBe("10.0.0.1");
    expect(pelo("127.0.0.1", { "cf-connecting-ip": "200.1.1.1, 10.0.0.1" })).toBe("200.1.1.1");
    expect(pelo("127.0.0.1")).toBe("127.0.0.1");
    expect(pelo(undefined)).toBe("desconhecido");
  });
});

describe("chaveDoIp", () => {
  it("IPv4 conta o endereço inteiro", () => {
    expect(chaveDoIp("200.10.20.30")).toBe("200.10.20.30");
  });

  it("TRAVA: IPv6 conta por /64 — trocar o final do endereço não zera o limite", () => {
    const a = chaveDoIp("2804:14c:65a1:1234:aaaa:bbbb:cccc:dddd");
    expect(chaveDoIp("2804:14c:65a1:1234::1")).toBe(a);
    expect(chaveDoIp("2804:014c:65a1:1234:0:0:0:ffff")).toBe(a);
    expect(chaveDoIp("2804:14c:65a1:1235::1")).not.toBe(a);
    expect(a).toBe("2804:14c:65a1:1234::/64");
  });

  it("expande o :: em qualquer posição", () => {
    expect(chaveDoIp("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(chaveDoIp("::1")).toBe("0:0:0:0::/64");
    expect(chaveDoIp("fe80::")).toBe("fe80:0:0:0::/64");
  });
});

describe("avaliarLimiteIp", () => {
  it("aceita até o máximo e recusa o seguinte, dizendo quanto falta", () => {
    let r: number[] = [];
    for (let i = 0; i < 3; i++) {
      const a = avaliarLimiteIp(r, 1000 + i, limite);
      expect(a.pode).toBe(true);
      if (a.pode) r = a.registros;
    }
    const recusa = avaliarLimiteIp(r, 1000 + 10 * 60_000, limite);
    expect(recusa).toEqual({ pode: false, esperarSeg: 50 * 60 });
  });

  it("a janela desliza: o pedido mais antigo sai e libera a vez", () => {
    const r = [0, 10 * 60_000, 20 * 60_000];
    expect(avaliarLimiteIp(r, HORA - 1, limite).pode).toBe(false);
    const a = avaliarLimiteIp(r, HORA + 1, limite);
    expect(a).toEqual({ pode: true, registros: [10 * 60_000, 20 * 60_000, HORA + 1] });
  });

  it("mensagem em minutos, com plural", () => {
    expect(mensagemLimiteIp(30)).toMatch(/1 minuto\.$/);
    expect(mensagemLimiteIp(61)).toMatch(/2 minutos\.$/);
  });
});

describe("consumirLimiteIp", () => {
  beforeEach(() => zerarLimitesIp());

  it("TRAVA: pedido recusado não conta (insistir não estende a espera)", () => {
    for (let i = 0; i < 3; i++) consumirLimiteIp("x", "1.1.1.1", i, limite);
    for (let i = 0; i < 50; i++) expect(consumirLimiteIp("x", "1.1.1.1", HORA - 1, limite).pode).toBe(false);
    expect(consumirLimiteIp("x", "1.1.1.1", HORA + 3, limite).pode).toBe(true);
  });

  it("cada IP e cada formulário têm o seu teto", () => {
    for (let i = 0; i < 3; i++) consumirLimiteIp("pedir-codigo", "1.1.1.1", i, limite);
    expect(consumirLimiteIp("pedir-codigo", "1.1.1.1", 10, limite).pode).toBe(false);
    expect(consumirLimiteIp("pedir-codigo", "2.2.2.2", 10, limite).pode).toBe(true);
    expect(consumirLimiteIp("pedir-senha", "1.1.1.1", 10, limite).pode).toBe(true);
  });

  it("IPv6 rotativo no mesmo /64 esbarra no mesmo teto", () => {
    for (let i = 0; i < 3; i++) consumirLimiteIp("x", `2804:14c:65a1:1234::${i + 1}`, i, limite);
    expect(consumirLimiteIp("x", "2804:14c:65a1:1234::99", 10, limite).pode).toBe(false);
  });

  it("no teto de endereços, esquece primeiro quem pediu há mais tempo (a memória não cresce sem fim)", () => {
    for (let i = 0; i < 3; i++) consumirLimiteIp("x", "1.1.1.1", i, limite);
    expect(consumirLimiteIp("x", "1.1.1.1", 10, limite).pode).toBe(false);
    for (let i = 0; i < TETO_CHAVES; i++) {
      consumirLimiteIp("x", `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, 20, limite);
    }
    /* 1.1.1.1 era o mais antigo e saiu para caber os novos */
    expect(consumirLimiteIp("x", "1.1.1.1", 30, limite).pode).toBe(true);
  });

  it("exigirLimiteIp recusa com TOO_MANY_REQUESTS lendo o IP do pedido", () => {
    const req = { socket: { remoteAddress: "127.0.0.1" }, headers: { "cf-connecting-ip": "200.1.2.3" } };
    for (let i = 0; i < LIMITE_PEDIDO_CODIGO.max; i++) exigirLimiteIp(req, "pedir-codigo", LIMITE_PEDIDO_CODIGO);
    expect(() => exigirLimiteIp(req, "pedir-codigo", LIMITE_PEDIDO_CODIGO)).toThrow(/Muitos pedidos/);
    /* outro visitante pelo mesmo túnel segue livre */
    const outro = { ...req, headers: { "cf-connecting-ip": "200.1.2.4" } };
    expect(() => exigirLimiteIp(outro, "pedir-codigo", LIMITE_PEDIDO_CODIGO)).not.toThrow();
  });
});

describe("TRAVA de fonte: os formulários públicos passam pelo limite antes de olhar qualquer coisa", () => {
  /** Corpo do endpoint: do nome até o próximo endpoint do mesmo roteador. */
  function corpo(arquivo: string, inicio: string, fim: string): string {
    const fonte = readFileSync(new URL(arquivo, import.meta.url), "utf8");
    const a = fonte.indexOf(inicio);
    expect(a, inicio).toBeGreaterThan(-1);
    return fonte.slice(a, fonte.indexOf(fim, a));
  }

  it.each([
    ["./routers/cliente/acesso.ts", "pedirCodigo:", "confirmarCodigo:", 'exigirLimiteIp(ctx.req, "pedir-codigo", LIMITE_PEDIDO_CODIGO)'],
    ["./routers/cliente/conta.ts", "pedir: publicoClienteProcedure", "validar:", 'exigirLimiteIp(ctx.req, "pedir-senha", LIMITE_PEDIDO_SENHA)'],
  ])("%s %s", (arquivo, inicio, fim, chamada) => {
    const c = corpo(arquivo, inicio, fim);
    expect(c).toContain(chamada);
    /* antes da primeira consulta (ERP ou banco) e antes de validar o CNPJ */
    expect(c.indexOf(chamada)).toBeLessThan(c.indexOf("await "));
    expect(c.indexOf(chamada)).toBeLessThan(c.indexOf("normalizarEmail("));
  });

  it("o nginx da rede interna apaga o CF-Connecting-IP", () => {
    const conf = readFileSync(new URL("../deploy/nginx-portal-opendesk.conf", import.meta.url), "utf8");
    expect(conf).toMatch(/proxy_set_header\s+CF-Connecting-IP\s+"";/);
  });
});
