import { readFileSync } from "node:fs";

import { describe, it, expect, vi, afterEach } from "vitest";

import { SENHA_MIN, problemaNaSenha, senhaAceitavel } from "../shared/senha";
import {
  ESCOPO_TOKEN,
  MENSAGEM_NEUTRA,
  PARAM_TOKEN,
  ROTA_REDEFINIR,
  VALIDADE_MIN,
  avaliarEnvio,
  avaliarToken,
  expiraEmDe,
  linkDeRecuperacao,
} from "../shared/recuperacaoSenha";
import { avaliarEnvioCom } from "../shared/envioThrottle";

const AGORA = Date.UTC(2026, 8, 23, 12, 0, 0);

describe("política de senha", () => {
  it("cobra o comprimento mínimo", () => {
    expect(problemaNaSenha("a".repeat(SENHA_MIN - 1))).toContain(String(SENHA_MIN));
    expect(senhaAceitavel("chuva-de-verao-77")).toBe(true);
  });

  /*
     TRAVA. "OpenDesk" é o primeiro palpite de quem conhece a empresa, e `OpenDesk2026` passa em
    qualquer régua que só olhe comprimento e variedade de caracteres — tem 10, letras e números.
  */
  it("recusa o que é adivinhável neste contexto", () => {
    for (const ruim of ["OpenDesk2026", "portal12345", "SenhaSegura1", "Password123"]) {
      expect(problemaNaSenha(ruim), ruim).not.toBeNull();
    }
  });

  /*
     TRAVA. Sequências atendem ao comprimento e não protegem nada: `1234567890` tem exatamente
    os 10 caracteres exigidos.
  */
  it("recusa sequências e repetições", () => {
    expect(problemaNaSenha("1234567890")).not.toBeNull();
    expect(problemaNaSenha("aaaaaaaaaa")).not.toBeNull();
    expect(problemaNaSenha("abcdefghij")).not.toBeNull();
    /* Decrescente também: inverter não vira criatividade. */
    expect(problemaNaSenha("9876543210")).not.toBeNull();
  });

  it("devolve o motivo, não só um 'inválida'", () => {
    const p = problemaNaSenha("abc");
    expect(p).toBeTruthy();
    expect(p!.length).toBeGreaterThan(20);
  });
});

describe("validade do link", () => {
  const token = (over: Partial<{ expiraEm: number; usadoEm: number | null }> = {}) => ({
    expiraEm: AGORA + 5 * 60_000,
    usadoEm: null,
    ...over,
  });

  it("aceita link novo e não usado", () => {
    expect(avaliarToken(token(), AGORA)).toEqual({ ok: true });
  });

  it("recusa link vencido", () => {
    const r = avaliarToken(token({ expiraEm: AGORA - 1 }), AGORA);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("expirado");
  });

  /*
     TRAVA — o coração do uso único. Um link de redefinição que funciona duas vezes continua
    valendo na caixa de e-mail depois de usado: quem tiver acesso àquela caixa mais tarde troca a
    senha de novo, e a pessoa não tem como saber.
  */
  it("recusa link já usado", () => {
    const r = avaliarToken(token({ usadoEm: AGORA - 1000 }), AGORA);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("usado");
  });

  it("o link vale pela janela anunciada", () => {
    expect(expiraEmDe(AGORA)).toBe(AGORA + VALIDADE_MIN * 60_000);
  });
});

describe("link de recuperação", () => {
  it("monta a URL da rota que a tela registra", () => {
    const url = linkDeRecuperacao("https://portal.exemplo.com.br", "abc123");
    expect(url).toBe(`https://portal.exemplo.com.br${ROTA_REDEFINIR}?${PARAM_TOKEN}=abc123`);
  });

  it("não duplica a barra quando a base termina com uma", () => {
    expect(linkDeRecuperacao("https://x.com.br/", "t")).not.toContain("//redefinir");
  });

  /*
     TRAVA. O token é base64url, que hoje não produz `+`, `/` nem `=` — mas a garantia tem de
    estar em quem MONTA a URL, não na suposição sobre quem a gerou. Se o sorteio mudar de
    codificação um dia, o link continua válido.
  */
  it("escapa o que quebraria a query string", () => {
    expect(linkDeRecuperacao("https://x.com.br", "a+b/c=d")).toContain("a%2Bb%2Fc%3Dd");
  });
});

describe("teto de envio", () => {
  it("primeiro pedido passa", () => {
    expect(avaliarEnvio(null, AGORA).pode).toBe(true);
  });

  it("segura o reenvio dentro da espera e fala em 'link'", () => {
    const r = avaliarEnvio(
      { ultimoEnvioEm: AGORA - 10_000, enviosNaJanela: 1, janelaEnvioEm: AGORA - 10_000 },
      AGORA,
    );
    expect(r.pode).toBe(false);
    if (!r.pode) expect(r.mensagem).toContain("link");
  });

  /*
     TRAVA da camada compartilhada: janela vencida REINICIA o contador. Sem isto o teto seria
    vitalício — quem gastou os três pedidos de uma hora nunca mais conseguiria recuperar a senha, e
    o sintoma seria "o portal parou de funcionar para essa pessoa", sem erro em log nenhum.
  */
  it("reinicia o contador quando a hora virou", () => {
    const r = avaliarEnvioCom(
      { ultimoEnvioEm: AGORA - 61 * 60_000, enviosNaJanela: 3, janelaEnvioEm: AGORA - 61 * 60_000 },
      AGORA,
      { esperaSeg: 60, maxPorHora: 3 },
    );
    expect(r.pode).toBe(true);
    if (r.pode) expect(r.enviosNaJanela).toBe(1);
  });
});

describe("resposta neutra", () => {
  /*
     TRAVA. A mensagem não pode afirmar que o e-mail foi enviado nem que a conta existe — é
    exatamente essa ambiguidade que impede o formulário de virar um verificador de quem tem conta
    no portal.
  */
  it("não confirma a existência da conta", () => {
    expect(MENSAGEM_NEUTRA.toLowerCase()).toContain("se existir");
    for (const proibido of ["enviamos para você", "conta encontrada", "não encontrada"]) {
      expect(MENSAGEM_NEUTRA.toLowerCase()).not.toContain(proibido);
    }
  });
});

// ─── Escopo do HMAC (precisa do segredo, então mora no servidor) ──────────────

async function carregar(segredo: string) {
  vi.resetModules();
  process.env.JWT_SECRET = segredo;
  return {
    token: await import("./tokenDescartavel"),
    cadastro: await import("./cadastroCodigo"),
  };
}

describe("escopo do token", () => {
  afterEach(() => {
    vi.resetModules();
    delete process.env.JWT_SECRET;
  });

  /*
     TRAVA. O escopo é o que impede um segredo de uma finalidade valer noutra. Sem ele, um código
    de cadastro que por acaso batesse com um token de senha abriria a porta errada — e o modo de
    falhar seria silencioso, porque tudo responderia normalmente.
  */
  it("o mesmo valor produz hashes diferentes por finalidade", async () => {
    const { token, cadastro } = await carregar("segredo-de-teste");
    const valor = "123456";
    const hashSenha = token.hashDeToken(ESCOPO_TOKEN, valor);
    const hashCadastro = cadastro.hashCodigo("fulano@empresa-demo.com.br", valor);

    expect(hashSenha).not.toBe(hashCadastro);
    expect(token.tokenConfere(ESCOPO_TOKEN, valor, hashCadastro)).toBe(false);
  });

  it("o token longo é grande o bastante para dispensar limite de tentativas", async () => {
    const { token } = await carregar("segredo-de-teste");
    for (let i = 0; i < 50; i++) {
      const t = token.sortearTokenLongo();
      /* 32 bytes em base64url = 43 caracteres. */
      expect(t.length).toBeGreaterThanOrEqual(43);
      /* Nada que precise de escape em URL. */
      expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });

  it("sorteios seguidos não se repetem", async () => {
    const { token } = await carregar("segredo-de-teste");
    const vistos = new Set(Array.from({ length: 200 }, () => token.sortearTokenLongo()));
    expect(vistos.size).toBe(200);
  });
});

// ─── Revogação de sessão (varredura do fonte) ────────────────────────────────

/*
 * Esta parte não tem como ser exercitada por comportamento aqui: ela vive no núcleo de
 * autenticação, atrás de cookie, banco e requisição HTTP. E é justamente a mais crítica — se ela
 * sumir, **tudo continua funcionando**: o login entra, a senha troca, e só o intruso permanece
 * dentro com o cookie antigo, por até um ano. Defeito invisível pede trava de fonte.
 */
describe("revogação de sessão", () => {
  const ler = (rel: string) =>
    readFileSync(new URL(rel, import.meta.url), "utf8");

  it("a autenticação compara a versão do cookie com a do banco", () => {
    const sdk = ler("./_core/sdk.ts");
    expect(sdk).toMatch(/user\.tokenVersion[^\n]*!==[^\n]*session\.tv/);
  });

  it("o cookie NOVO carrega a versão do usuário", () => {
    expect(ler("./routers.ts")).toMatch(/createInternalSessionToken\([\s\S]{0,160}tokenVersion/);
  });

  /*
     Cookie antigo (sem `tv`) e coluna nova (default 0) precisam continuar batendo — foi isso que
    permitiu a coluna entrar sem deslogar o portal inteiro no deploy.
  */
  it("ausência da versão vale ZERO nos dois lados", () => {
    const sdk = ler("./_core/sdk.ts");
    expect(sdk).toContain('typeof tv === "number" ? tv : 0');
    expect(sdk).toMatch(/user\.tokenVersion \?\? 0/);
  });

  it("redefinir a senha derruba as sessões", () => {
    const routers = ler("./routers.ts");
    const corpo = routers.slice(routers.indexOf("redefinirSenha:"));
    expect(corpo).toContain("derrubarSessoesDoUsuario");
    expect(corpo).toContain("updateUserPassword");
  });
});
