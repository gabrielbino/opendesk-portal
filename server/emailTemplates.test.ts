import { describe, it, expect } from "vitest";

import {
  CAMPOS_EMAIL,
  MODELOS_EMAIL,
  MODELO_RECUPERACAO_SENHA,
  MODELO_SENHA_ALTERADA,
  MODELO_VERIFICACAO_CADASTRO,
  camposDoModelo,
  acharModelo,
  aplicarVariaveis,
  ehFundoEscuro,
  escaparHtml,
  exemplosDe,
  larguraBotao,
  montarMensagem,
  validarConfig,
  variaveisCitadas,
  type ConfigEmail,
} from "../shared/emailTemplates";

const modelo = acharModelo(MODELO_VERIFICACAO_CADASTRO)!;

function cfg(over: Partial<ConfigEmail> = {}): ConfigEmail {
  return { ...modelo.padrao, ...over };
}

const VALORES = { codigo: "342528", nome: "Fulano", validade: "15" };

describe("registro dos modelos", () => {
  it("todo modelo tem padrão válido de fábrica", () => {
    for (const m of MODELOS_EMAIL) {
      expect(validarConfig(m, m.padrao)).toEqual([]);
    }
  });

  /*
     TRAVA. O padrão de fábrica é o que vale quando não há linha no banco — ou seja, no instante
    do deploy e sempre que alguém restaura. Um padrão que não passa na própria validação deixaria o
    sistema num estado que a tela recusa salvar, mas que está no ar.
  */
  it("todo campo do registro existe na configuração padrão", () => {
    for (const m of MODELOS_EMAIL) {
      for (const campo of CAMPOS_EMAIL) {
        expect(m.padrao[campo.chave], `${m.id}.${campo.chave}`).toBeDefined();
      }
      /* E os campos oferecidos na tela são os do destaque daquele modelo. */
      for (const campo of camposDoModelo(m.destaque)) {
        if (campo.apenasQuandoDestaque) expect(campo.apenasQuandoDestaque).toBe(m.destaque);
      }
    }
  });

  it("as variáveis obrigatórias são um subconjunto das declaradas", () => {
    for (const m of MODELOS_EMAIL) {
      for (const o of m.obrigatorias) expect(m.variaveis).toContain(o);
    }
  });
});

describe("variáveis", () => {
  it("encontra as citadas, sem repetir", () => {
    expect(variaveisCitadas("{{codigo}} e {{nome}} e {{codigo}}")).toEqual(["codigo", "nome"]);
    expect(variaveisCitadas("sem nenhuma")).toEqual([]);
  });

  it("tolera espaço dentro das chaves", () => {
    expect(aplicarVariaveis("x {{ codigo }} y", VALORES)).toBe("x 342528 y");
  });

  /*
     TRAVA. Valor que CONTÉM um marcador não pode ser reinterpretado. O nome vem de quem se
    cadastra: alguém chamado "{{codigo}}" não pode fazer o próprio nome virar o código de outra
    pessoa. `String.replace` com função varre o original uma vez só — este teste guarda essa
    propriedade contra uma reescrita que fizesse duas passadas.
  */
  it("não reinterpreta marcador vindo do valor", () => {
    const saida = aplicarVariaveis("Olá, {{nome}}.", { nome: "{{codigo}}", codigo: "999999" });
    expect(saida).toBe("Olá, {{codigo}}.");
    expect(saida).not.toContain("999999");
  });
});

describe("validarConfig", () => {
  /*
     TRAVA — a mais importante do módulo. Um corpo sem {{codigo}} produz um e-mail bem formatado
    e INÚTIL: a pessoa recebe a mensagem, não tem o que digitar, e não há erro em log nenhum. O
    cadastro para de funcionar para todo mundo, em silêncio.
  */
  it("recusa perder a variável obrigatória", () => {
    const erros = validarConfig(
      modelo,
      cfg({ assunto: "Seu cadastro", instrucao: "Use o código abaixo:" }),
    );
    expect(erros.length).toBeGreaterThan(0);
    expect(erros.some((e) => e.mensagem.includes("{{codigo}}"))).toBe(true);
  });

  it("aceita a obrigatória em QUALQUER campo de texto", () => {
    /* Só no assunto, sem estar no corpo, ainda cumpre a função de entregar o código. */
    expect(validarConfig(modelo, cfg({ instrucao: "Use o código:" }))).toEqual([]);
  });

  /*
     TRAVA. `{{codgo}}` não sai escrito no e-mail — ele some, porque o substituidor troca
    qualquer marcador pelo valor e o valor de uma variável inexistente é vazio. O resultado é uma
    frase mutilada ("Seu código é ."), que é mais difícil de notar do que um erro.
  */
  it("recusa variável inexistente (erro de digitação)", () => {
    const erros = validarConfig(modelo, cfg({ instrucao: "Seu código é {{codgo}}." }));
    expect(erros.some((e) => e.mensagem.includes("{{codgo}}"))).toBe(true);

    /* E a razão de recusar: ela desapareceria em vez de aparecer. */
    expect(aplicarVariaveis("Seu código é {{codgo}}.", VALORES)).toBe("Seu código é .");
  });

  it("recusa campo obrigatório em branco", () => {
    const erros = validarConfig(modelo, cfg({ titulo: "   " }));
    expect(erros.some((e) => e.campo === "titulo")).toBe(true);
  });

  it("recusa cor fora do formato #RRGGBB", () => {
    for (const cor of ["azul", "#fff", "0b2545", "#gggggg"]) {
      const erros = validarConfig(modelo, cfg({ corCabecalho: cor }));
      expect(erros.some((e) => e.campo === "corCabecalho"), cor).toBe(true);
    }
    expect(validarConfig(modelo, cfg({ corCabecalho: "#0B2545" }))).toEqual([]);
  });
});

describe("montarMensagem", () => {
  it("entrega o código no assunto, no HTML e no texto puro", () => {
    const m = montarMensagem(cfg(), VALORES, "codigo");
    expect(m.assunto).toContain("342528");
    expect(m.html).toContain("342528");
    expect(m.texto).toContain("342528");
  });

  /*
     TRAVA. O corpo em texto puro é o que sobra para quem bloqueia HTML, para o leitor de tela e
    para a prévia da notificação. Um e-mail de código que só existe em HTML é ilegível justamente
    para quem mais depende dele.
  */
  it("o texto puro nunca é vazio nem contém marcação", () => {
    const m = montarMensagem(cfg(), VALORES, "codigo");
    expect(m.texto.trim().length).toBeGreaterThan(0);
    expect(m.texto).not.toContain("<");
    expect(m.texto).not.toContain("{{");
  });

  it("o assunto não sai com entidade HTML escapada", () => {
    const m = montarMensagem(cfg({ assunto: "Código & acesso — {{codigo}}" }), VALORES, "codigo");
    expect(m.assunto).toContain("&");
    expect(m.assunto).not.toContain("&amp;");
  });

  /*
     TRAVA. O nome é digitado por QUEM SE CADASTRA — entrada de terceiro que o portal reenvia
    por e-mail com a sua marca e o seu domínio. Escapar só o gabarito (o descuido natural) deixaria
    passar exatamente esse valor.
  */
  it("escapa o valor interpolado, não só o texto do administrador", () => {
    const m = montarMensagem(cfg(), { ...VALORES, nome: "<script>alert(1)</script>" }, "codigo");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
  });

  it("escapa também o texto escrito pelo administrador", () => {
    const m = montarMensagem(cfg({ instrucao: "<img onerror=x>" }), VALORES, "codigo");
    expect(m.html).not.toContain("<img onerror");
  });

  it("usa a marca quando há logo, e o título quando não há", () => {
    const comLogo = montarMensagem(cfg({ mostrarLogo: true }), VALORES, "codigo", { logoSrc: "cid:marca" });
    expect(comLogo.html).toContain('src="cid:marca"');

    const semLogo = montarMensagem(cfg({ mostrarLogo: false }), VALORES, "codigo", { logoSrc: "cid:marca" });
    expect(semLogo.html).not.toContain("cid:marca");
    expect(semLogo.html).toContain("Portal OPENDESK");
  });

  /*
     E-mail não é página web: o Outlook usa o motor do Word, sem flexbox nem grid. Este teste
    guarda a estrutura de tabelas contra uma "modernização" bem-intencionada.
  */
  it("o HTML é feito de tabelas com estilo inline", () => {
    const m = montarMensagem(cfg(), VALORES, "codigo");
    expect(m.html).toContain("<table");
    expect(m.html).not.toContain("display:flex");
    expect(m.html).not.toContain("display:grid");
    /* `<style>` externo é removido por vários clientes; tudo tem de ser inline. */
    expect(m.html).not.toContain("<style");
  });

  it("campos vazios não deixam bloco órfão no HTML", () => {
    const m = montarMensagem(cfg({ validade: "", aviso: "", rodape: "" }), VALORES, "codigo");
    expect(m.html).not.toContain("undefined");
    expect(m.html).not.toContain("null");
  });

  it("a prévia tem valor de exemplo para toda variável do modelo", () => {
    const exemplos = exemplosDe(modelo);
    for (const v of modelo.variaveis) expect(exemplos[v]).toBeTruthy();
    /* Prévia com marcador cru não deixa ninguém avaliar o resultado. */
    expect(montarMensagem(modelo.padrao, exemplos, modelo.destaque).html).not.toContain("{{");
  });
});

describe("escolha da assinatura por luminância", () => {
  /*
     TRAVA. É o sistema que decide, não o administrador: a assinatura colorida some num fundo
    escuro e a branca some num claro. Errar aqui apaga a marca do e-mail sem erro nenhum.
  */
  it("reconhece fundo escuro e claro", () => {
    expect(ehFundoEscuro("#0b2545")).toBe(true);
    expect(ehFundoEscuro("#000000")).toBe(true);
    expect(ehFundoEscuro("#ffffff")).toBe(false);
    expect(ehFundoEscuro("#f1f5f9")).toBe(false);
  });

  it("o padrão de fábrica é escuro, então pede a assinatura branca", () => {
    expect(ehFundoEscuro(modelo.padrao.corCabecalho)).toBe(true);
  });
});

describe("escaparHtml", () => {
  it("cobre os cinco caracteres perigosos", () => {
    expect(escaparHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#039;");
  });
});

// ─── Destaque: código, botão ou nada ─────────────────────────────────────────

describe("destaque do modelo", () => {
  const recuperacao = acharModelo(MODELO_RECUPERACAO_SENHA)!;
  const avisado = acharModelo(MODELO_SENHA_ALTERADA)!;
  const LINK = "https://portal.exemplo.com.br/redefinir-senha?t=abc123";

  it("botão: vira link clicável no HTML e endereço escrito no texto puro", () => {
    const m = montarMensagem(
      recuperacao.padrao,
      { nome: "Fulano", validade: "15", link: LINK },
      "botao",
    );
    expect(m.html).toContain(`href="${LINK}"`);
    expect(m.html).toContain(recuperacao.padrao.rotuloBotao);
    /* No texto puro não existe botão: sem o endereço escrito, essa versão fica sem saída. */
    expect(m.texto).toContain(LINK);
    expect(m.texto).not.toContain("<a ");
  });

  /*
     TRAVA (verificada injetando a regressão). Só `http(s)` vira botão. Hoje o endereço é montado
    pelo servidor, então não há entrada de terceiro — mas um `href` aceita `javascript:`, e a
    garantia tem de morar em quem ESCREVE o atributo, não na confiança sobre quem passou o valor.
  */
  it("recusa virar botão para esquema que não seja http(s)", () => {
    for (const perigoso of ["javascript:alert(1)", "data:text/html,<script>", "/relativo"]) {
      const m = montarMensagem(
        recuperacao.padrao,
        { nome: "Fulano", validade: "15", link: perigoso },
        "botao",
      );
      expect(m.html, perigoso).not.toContain("href=");
      expect(m.texto, perigoso).not.toContain(perigoso);
    }
  });

  /*
     TRAVA nascida de um defeito VISTO em produção (set/2026): o espaçamento estava só no `<a>`, e
    o Outlook ignora `padding` em link — o botão chegou como um retângulo colado no texto, com cara
    de trecho grifado. O espaçamento tem de estar na CÉLULA, que todo cliente respeita.
  */
  it("o botão tem espaçamento na célula, não só no link", () => {
    const m = montarMensagem(
      recuperacao.padrao,
      { nome: "Fulano", validade: "5", link: LINK },
      "botao",
    );
    /* A célula colorida do botão carrega o padding… */
    const celula = m.html.match(/<td[^>]*bgcolor="[^"]*"[^>]*>/g)?.find((t) => t.includes("padding"));
    expect(celula, "a célula do botão precisa de padding").toBeTruthy();
    /* …inclusive na forma que o motor do Word entende. */
    expect(celula).toContain("mso-padding-alt");
  });

  /*
     TRAVA. O Outlook desktop renderiza com o motor do Word, que **ignora `border-radius`** — o
    botão saía quadrado lá enquanto a prévia mostrava canto redondo. A única forma de arredondar
    naquele cliente é desenhar um `v:roundrect` (VML), e ele só pode existir dentro do comentário
    condicional: fora dele, todo mundo veria DOIS botões.
  */
  it("o botão arredonda no Outlook por VML, sem duplicar nos demais clientes", () => {
    const m = montarMensagem(
      recuperacao.padrao,
      { nome: "Fulano", validade: "5", link: LINK },
      "botao",
    );
    expect(m.html).toContain("<!--[if mso]>");
    expect(m.html).toContain("v:roundrect");
    expect(m.html).toContain("arcsize=");
    /* A versão normal fica no ramo NEGADO — é o que impede o botão de aparecer duas vezes. */
    expect(m.html).toContain("<!--[if !mso]><!-->");
    expect(m.html).toContain("<!--<![endif]-->");
    /* Cada versão traz o rótulo uma vez: duas ocorrências no total, nunca três. */
    const ocorrencias = m.html.split(recuperacao.padrao.rotuloBotao).length - 1;
    expect(ocorrencias).toBe(2);
  });

  /*
     O VML exige largura em PIXEL e não cresce com o texto. Como o rótulo é editável, a largura é
    estimada — e precisa de piso e teto, senão um rótulo de uma letra viraria um botão minúsculo e
    um rótulo longo estouraria a largura do e-mail.
  */
  it("a largura estimada do botão tem piso e teto", () => {
    expect(larguraBotao("Ir")).toBeGreaterThanOrEqual(200);
    expect(larguraBotao("x".repeat(200))).toBeLessThanOrEqual(420);
    /* E cresce com o rótulo, entre os limites. */
    expect(larguraBotao("Redefinir minha senha")).toBeGreaterThan(larguraBotao("Entrar agora"));
  });

  it("nenhum: não desenha caixa de código nem botão", () => {
    const m = montarMensagem(avisado.padrao, { nome: "Fulano" }, "nenhum");
    expect(m.html).not.toContain("href=");
    expect(m.html).not.toContain("letter-spacing:8px");
    /* Mas o corpo continua inteiro — é um aviso, e precisa ser legível. */
    expect(m.texto).toContain("Fulano");
    expect(m.html).toContain("senha");
  });

  /*
     TRAVA. "Texto do botão" é obrigatório, mas só para modelo COM botão. Sem o recorte por
    destaque, o modelo de código (que tem o campo vazio) passaria a ser recusado pela própria tela
    que o edita — e o padrão de fábrica ficaria insalvável.
  */
  it("o texto do botão só é cobrado de quem tem botão", () => {
    expect(validarConfig(recuperacao, { ...recuperacao.padrao, rotuloBotao: "" }).length)
      .toBeGreaterThan(0);
    expect(validarConfig(modelo, { ...modelo.padrao, rotuloBotao: "" })).toEqual([]);
  });
});
