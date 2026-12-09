import { readFileSync } from "node:fs";

import { describe, it, expect, vi, afterEach } from "vitest";

import {
  CODIGO_DIGITOS,
  MAX_ENVIOS_POR_HORA,
  MAX_TENTATIVAS,
  REENVIO_ESPERA_SEG,
  VALIDADE_MIN,
  avaliarConfirmacao,
  avaliarEnvio,
  codigoBemFormado,
  codigoDeNumero,
  ehDominioCorporativo,
  expiraEmDe,
  normalizarEmail,
  type PendenciaParaDecisao,
} from "../shared/cadastroVerificacao";

const AGORA = Date.UTC(2026, 8, 22, 12, 0, 0);

function pend(over: Partial<PendenciaParaDecisao> = {}): PendenciaParaDecisao {
  return {
    expiraEm: AGORA + 10 * 60_000,
    tentativas: 0,
    ultimoEnvioEm: AGORA - 5 * 60_000,
    enviosNaJanela: 1,
    janelaEnvioEm: AGORA - 5 * 60_000,
    ...over,
  };
}

describe("codigoDeNumero", () => {
  /*
     TRAVA. Sorteio menor que 100.000 tem menos de seis dígitos, e sem o `padStart` o sistema
    enviaria "4211" por e-mail enquanto o campo da tela exige seis — o código CORRETO seria
    recusado, e o defeito só apareceria em ~10% dos cadastros.
  */
  it("completa com zeros à esquerda", () => {
    expect(codigoDeNumero(4211)).toBe("004211");
    expect(codigoDeNumero(0)).toBe("000000");
    expect(codigoDeNumero(7)).toBe("000007");
  });

  it("nunca passa do tamanho previsto", () => {
    for (const n of [0, 1, 99, 100_000, 999_999]) {
      expect(codigoDeNumero(n)).toHaveLength(CODIGO_DIGITOS);
    }
  });

  it("aceita o que gera como bem formado", () => {
    for (const n of [0, 42, 4211, 999_999]) {
      expect(codigoBemFormado(codigoDeNumero(n))).toBe(true);
    }
    expect(codigoBemFormado("12345")).toBe(false);
    expect(codigoBemFormado("12345a")).toBe(false);
  });
});

describe("domínio corporativo", () => {
  it("aceita o domínio da casa, em qualquer caixa", () => {
    expect(ehDominioCorporativo("Fulano@empresa-demo.com.BR")).toBe(true);
    expect(ehDominioCorporativo("  fulano@empresa-demo.com.br  ")).toBe(true);
  });

  /*
     TRAVA. `empresa-demo.com` (sem o `.br`) NÃO é o domínio da casa — e não é hipótese
    de laboratório: há conta com esse endereço no banco de produção, criada por admin. Uma
    comparação frouxa (`endsWith`, `includes`) deixaria passar esta e as duas de baixo, e aí o
    auto-cadastro estaria aberto a um domínio de fora com cara de dentro.
  */
  it("recusa domínios parecidos", () => {
    expect(ehDominioCorporativo("x@empresa-demo.com")).toBe(false);
    expect(ehDominioCorporativo("x@sub.empresa-demo.com.br")).toBe(false);
    expect(ehDominioCorporativo("x@empresa-demo.com.br.invasor.com")).toBe(false);
    expect(ehDominioCorporativo("x@opendesk.example")).toBe(false);
    expect(ehDominioCorporativo("x@gmail.com")).toBe(false);
  });

  it("normaliza o e-mail para minúsculas", () => {
    expect(normalizarEmail("  Fulano@opendesk.example  ")).toBe("fulano@opendesk.example");
  });
});

describe("avaliarConfirmacao", () => {
  it("aceita o código certo dentro do prazo", () => {
    expect(avaliarConfirmacao(pend(), true, AGORA)).toEqual({ ok: true });
  });

  it("recusa o código errado e informa quantas tentativas restam", () => {
    const r = avaliarConfirmacao(pend({ tentativas: 0 }), false, AGORA);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivo).toBe("incorreto");
    expect(r.restantes).toBe(MAX_TENTATIVAS - 1);
  });

  /*
     TRAVA (verificada injetando a regressão: trocar a ordem faz este teste passar a aceitar).
    Código QUEIMADO não pode ser aceito nem quando os dígitos batem. Se a conferência viesse antes
    da contagem, o teto de tentativas não existiria na prática — bastaria continuar chutando até
    acertar, e a tela responderia normalmente o tempo todo.
  */
  it("não aceita código já queimado, mesmo correto", () => {
    const r = avaliarConfirmacao(pend({ tentativas: MAX_TENTATIVAS }), true, AGORA);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivo).toBe("tentativas");
  });

  /*
     TRAVA. Expirado vence código correto — e vence também "tentativas esgotadas", porque a
    mensagem certa para quem demorou é "solicite um novo", não "você errou demais".
  */
  it("expirado ganha de tudo", () => {
    const vencido = AGORA + 1;
    const certo = avaliarConfirmacao(pend({ expiraEm: AGORA }), true, vencido);
    expect(certo.ok).toBe(false);
    if (!certo.ok) expect(certo.motivo).toBe("expirado");

    const esgotado = avaliarConfirmacao(
      pend({ expiraEm: AGORA, tentativas: MAX_TENTATIVAS }),
      false,
      vencido,
    );
    expect(esgotado.ok).toBe(false);
    if (!esgotado.ok) expect(esgotado.motivo).toBe("expirado");
  });

  it("a última tentativa errada zera o saldo", () => {
    const r = avaliarConfirmacao(pend({ tentativas: MAX_TENTATIVAS - 1 }), false, AGORA);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.restantes).toBe(0);
    expect(r.mensagem).toContain("Solicite um novo");
  });

  it("o código vale pela janela anunciada", () => {
    expect(expiraEmDe(AGORA)).toBe(AGORA + VALIDADE_MIN * 60_000);
  });
});

describe("avaliarEnvio", () => {
  it("primeiro pedido sempre passa", () => {
    const r = avaliarEnvio(null, AGORA);
    expect(r.pode).toBe(true);
    if (r.pode) expect(r.enviosNaJanela).toBe(1);
  });

  /*
     TRAVA. Sem a espera, o botão "reenviar" vira metralhadora: o destinatário é escolhido por
    quem preenche o formulário, então isto é o que impede usar o cadastro para encher a caixa de
    e-mail de um colega.
  */
  it("segura reenvio dentro da espera mínima", () => {
    const r = avaliarEnvio(pend({ ultimoEnvioEm: AGORA - 10_000 }), AGORA);
    expect(r.pode).toBe(false);
    if (r.pode) return;
    expect(r.motivo).toBe("espera");
    expect(r.esperarSeg).toBe(REENVIO_ESPERA_SEG - 10);
  });

  it("passa depois da espera, somando na janela corrente", () => {
    const janela = AGORA - 30 * 60_000;
    const r = avaliarEnvio(
      pend({ ultimoEnvioEm: AGORA - REENVIO_ESPERA_SEG * 1000, enviosNaJanela: 1, janelaEnvioEm: janela }),
      AGORA,
    );
    expect(r.pode).toBe(true);
    if (!r.pode) return;
    expect(r.enviosNaJanela).toBe(2);
    expect(r.janelaEnvioEm).toBe(janela);
  });

  it("barra ao atingir o teto da hora", () => {
    const r = avaliarEnvio(
      pend({
        ultimoEnvioEm: AGORA - 10 * 60_000,
        enviosNaJanela: MAX_ENVIOS_POR_HORA,
        janelaEnvioEm: AGORA - 30 * 60_000,
      }),
      AGORA,
    );
    expect(r.pode).toBe(false);
    if (!r.pode) expect(r.motivo).toBe("teto");
  });

  /*
     TRAVA. Janela vencida REINICIA o contador. Sem isto o teto seria vitalício: quem gastou os
    três envios de uma hora nunca mais conseguiria um código — e o sintoma seria "o cadastro parou
    de funcionar para essa pessoa", sem erro em log nenhum.
  */
  it("reinicia o contador quando a hora virou", () => {
    const r = avaliarEnvio(
      pend({
        ultimoEnvioEm: AGORA - 61 * 60_000,
        enviosNaJanela: MAX_ENVIOS_POR_HORA,
        janelaEnvioEm: AGORA - 61 * 60_000,
      }),
      AGORA,
    );
    expect(r.pode).toBe(true);
    if (!r.pode) return;
    expect(r.enviosNaJanela).toBe(1);
    expect(r.janelaEnvioEm).toBe(AGORA);
  });
});

// ─── Código: sorteio e HMAC (precisa do segredo, então mora no servidor) ─────

async function carregarCodigo(segredo: string | undefined) {
  vi.resetModules();
  if (segredo === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = segredo;
  return await import("./cadastroCodigo");
}

describe("cadastroCodigo", () => {
  afterEach(() => {
    vi.resetModules();
    delete process.env.JWT_SECRET;
  });

  it("sorteia sempre um código bem formado", async () => {
    const { gerarCodigo } = await carregarCodigo("segredo-de-teste");
    for (let i = 0; i < 300; i++) {
      expect(codigoBemFormado(gerarCodigo())).toBe(true);
    }
  });

  it("confere o código certo e recusa o errado", async () => {
    const { gerarCodigo, hashCodigo, codigoConfere } = await carregarCodigo("segredo-de-teste");
    const email = "fulano@empresa-demo.com.br";
    const codigo = gerarCodigo();
    const hash = hashCodigo(email, codigo);

    expect(codigoConfere(email, codigo, hash)).toBe(true);
    expect(codigoConfere(email, codigoDeNumero(Number(codigo) + 1), hash)).toBe(false);
  });

  /*
     TRAVA. O e-mail entra no HMAC. Sem ele, o hash de um código serviria para QUALQUER pendência
    que tivesse sorteado o mesmo número — e com um milhão de combinações e várias pendências vivas,
    colidir deixa de ser hipótese remota.
  */
  it("o mesmo código gera hashes diferentes para pessoas diferentes", async () => {
    const { hashCodigo, codigoConfere } = await carregarCodigo("segredo-de-teste");
    const hashA = hashCodigo("a@empresa-demo.com.br", "123456");
    const hashB = hashCodigo("b@empresa-demo.com.br", "123456");

    expect(hashA).not.toBe(hashB);
    expect(codigoConfere("b@empresa-demo.com.br", "123456", hashA)).toBe(false);
  });

  /*
     TRAVA. A caixa do e-mail não pode mudar o hash: quem digita "Fulano@..." no cadastro e
    "fulano@..." na confirmação tem de conferir igual, senão o código certo é recusado.
  */
  it("a caixa do e-mail não altera a conferência", async () => {
    const { hashCodigo, codigoConfere } = await carregarCodigo("segredo-de-teste");
    const hash = hashCodigo("Fulano@empresa-demo.com.BR", "123456");
    expect(codigoConfere("fulano@empresa-demo.com.br", "123456", hash)).toBe(true);
  });

  /*
     TRAVA. Sem segredo, falhar é obrigatório. Um HMAC de chave vazia é determinístico e
    reproduzível por qualquer um — pareceria protegido no banco e não protegeria nada.
  */
  it("recusa operar sem JWT_SECRET", async () => {
    const { hashCodigo } = await carregarCodigo(undefined);
    expect(() => hashCodigo("a@empresa-demo.com.br", "123456")).toThrow(/JWT_SECRET/);
  });

  it("segredos diferentes produzem hashes diferentes", async () => {
    const um = await carregarCodigo("segredo-um");
    const hashUm = um.hashCodigo("a@empresa-demo.com.br", "123456");
    const dois = await carregarCodigo("segredo-dois");
    const hashDois = dois.hashCodigo("a@empresa-demo.com.br", "123456");
    expect(hashUm).not.toBe(hashDois);
  });
});

// Aposentadoria da aprovação por admin (varredura do fonte) 

/*
 * A migração vive num `apply-schema.mjs` — SQL contra banco, sem como exercitar por comportamento
 * aqui. E a ORDEM dentro dela é a regra inteira: largar a coluna `approvalStatus` antes de
 * desabilitar quem não estava aprovado faria essas contas passarem a **logar sozinhas**, inclusive
 * quem um admin recusou de propósito. O modo de falhar é silencioso — ninguém recebe erro, alguém
 * só ganha acesso.
 */
describe("migração que aposenta a aprovação", () => {
  const script = readFileSync(
    new URL("./scripts/cadastro/apply-schema.mjs", import.meta.url),
    "utf8",
  );

  it("desabilita quem não estava aprovado ANTES de largar a coluna", () => {
    const desabilita = script.indexOf("SET `enabled` = 0");
    const larga = script.indexOf("DROP COLUMN `approvalStatus`");
    expect(desabilita, "o UPDATE precisa existir").toBeGreaterThan(-1);
    expect(larga, "o DROP precisa existir").toBeGreaterThan(-1);
    expect(desabilita).toBeLessThan(larga);
  });

  it("alcança pendentes E rejeitados, não só um dos dois", () => {
    expect(script).toContain("`approvalStatus` <> 'approved'");
  });

  it("é idempotente: sem a coluna, não faz nada", () => {
    expect(script).toContain("COLUMN_NAME = 'approvalStatus'");
    expect(script).toMatch(/if \(Number\(col\[0\]\?\.n\) === 0\)/);
  });
});
