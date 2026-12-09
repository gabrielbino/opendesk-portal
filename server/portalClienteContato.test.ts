/**
 * Contato do Portal do Cliente pelo WhatsApp (shared/portalClienteContato.ts, docs/portal-externo.md).
 *
 * As travas pegam falha SILENCIOSA: o link abre normalmente e o que se perde é a garantia — o
 * e-mail indo para fora do portal na mensagem pronta, ou um número mal digitado no parâmetro
 * virando link para outra pessoa.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CONTATO_CLIENTE,
  linkWhatsApp,
  mensagemDeContato,
  numeroWhatsApp,
  type ContextoContato,
  type MotivoContato,
} from "@shared/portalClienteContato";
import { SUSPENSAO, TEXTO_SUSPENSAO } from "@shared/portalCliente";

const MOTIVOS = Object.keys(CONTATO_CLIENTE) as MotivoContato[];

describe("numeroWhatsApp", () => {
  it.each([
    ["(48) 99999-1234", "5548999991234"],
    ["+55 48 99999-1234", "5548999991234"],
    ["5548999991234", "5548999991234"],
    ["048 99999-1234", "5548999991234"],
    ["(48) 3333-1234", "554833331234"], // fixo
    ["+55 (48) 3333-1234", "554833331234"],
    ["55999991234", "5555999991234"], // celular do DDD 55 (RS), sem o código do país
    ["5555999991234", "5555999991234"],
  ])("%s → %s", (entrada, esperado) => {
    expect(numeroWhatsApp(entrada)).toBe(esperado);
  });

  it.each([
    "",
    null,
    undefined,
    "não configurado",
    "99999-1234", // sem DDD
    "(48) 89999-1234", // 9 dígitos sem começar por 9
    "(10) 99999-1234", // DDD não existe
    "+1 415 555 0100", // fora do Brasil
    "554899999123456",
  ])("recusa %s", (entrada) => {
    expect(numeroWhatsApp(entrada)).toBeNull();
  });
});

describe("mensagemDeContato", () => {
  it("todo motivo tem mensagem e o texto de quando não há número", () => {
    for (const m of MOTIVOS) {
      expect(CONTATO_CLIENTE[m].mensagem.trim(), m).not.toBe("");
      expect(CONTATO_CLIENTE[m].semLink.trim(), m).not.toBe("");
    }
  });

  it("leva o contexto que a tela mostra, formatado", () => {
    const texto = mensagemDeContato("boleto-indisponivel", {
      loja: "FARMACIA SAO JOSE",
      cnpj: "94911184000195",
      titulo: "1123384-A",
      notaFiscal: "123456",
      vencimento: "2026-12-10",
    });
    expect(texto).toContain("Loja: FARMACIA SAO JOSE");
    expect(texto).toContain("CNPJ: 94.911.184/0001-95");
    expect(texto).toContain("Título: 1123384-A");
    expect(texto).toContain("Nota fiscal: 123456");
    expect(texto).toContain("Vencimento: 10/12/2026");
  });

  it("no primeiro acesso diz que o CNPJ é do cliente pagador", () => {
    expect(mensagemDeContato("codigo-nao-recebido", { cnpj: "94.911.184/0001-95" })).toContain(
      "CNPJ do cliente pagador: 94.911.184/0001-95",
    );
  });

  it("dado ausente não vira linha vazia nem 'undefined'", () => {
    const texto = mensagemDeContato("nota-antiga", {});
    expect(texto).toBe(CONTATO_CLIENTE["nota-antiga"].mensagem);
    expect(mensagemDeContato("nota-antiga", { cnpj: "123" })).not.toContain("CNPJ");
    expect(mensagemDeContato("boleto-indisponivel", { titulo: "  " })).not.toContain("Título");
  });

  /*
    TRAVA: a mensagem sai do portal para o WhatsApp. A tela de código responde de forma NEUTRA (não
    revela quem é cliente nem confirma o e-mail do cadastro); uma mensagem com o e-mail desfaria isso
    do lado de quem atende. O contexto não tem campo de e-mail, e mesmo que um chegue no objeto ele
    não pode ser lido.
  */
  it("trava: nunca leva e-mail, mesmo que chegue no contexto", () => {
    const comEmail = {
      cnpj: "94911184000195",
      loja: "FARMACIA",
      email: "farma.saojose@hotmail.com",
      emailCadastro: "outro@cliente.com.br",
    } as ContextoContato;
    for (const m of MOTIVOS) expect(mensagemDeContato(m, comEmail), m).not.toContain("@");
  });
});

describe("linkWhatsApp", () => {
  it("monta o wa.me com o texto codificado (acento e quebra de linha)", () => {
    const url = linkWhatsApp("5548999991234", "Olá!\nTítulo: 1/2 & 3");
    expect(url).toBe("https://wa.me/5548999991234?text=Ol%C3%A1!%0AT%C3%ADtulo%3A%201%2F2%20%26%203");
  });
});

describe("suspensão", () => {
  it("a frase do servidor é o texto + a orientação de quando não há link", () => {
    expect(TEXTO_SUSPENSAO["sem-cadastro"]).toBe(
      `${SUSPENSAO["sem-cadastro"].texto} ${CONTATO_CLIENTE["cliente-inativo"].semLink}`,
    );
    expect(TEXTO_SUSPENSAO["email-mudou"]).toBe(SUSPENSAO["email-mudou"].texto);
  });
});

/*
  TRAVA: link de WhatsApp no portal do cliente só pelo `linkWhatsApp`. Um `wa.me/…` escrito à mão
  numa tela fixaria o número no código (trocar o atendimento pediria deploy) e escaparia da régua do
  `numeroWhatsApp` e da mensagem sem e-mail.
*/
describe("trava: nenhum link de WhatsApp montado à mão no portal do cliente", () => {
  const pastas = [
    join("client", "src", "pages", "cliente"),
    join("client", "src", "components", "cliente"),
  ];
  const arquivos = (pasta: string): string[] =>
    readdirSync(pasta).flatMap((nome) => {
      const caminho = join(pasta, nome);
      return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
    });

  it("nenhuma tela escreve wa.me / api.whatsapp.com", () => {
    const achados = pastas
      .flatMap(arquivos)
      .filter((f) => /wa\.me|api\.whatsapp\.com|web\.whatsapp\.com/.test(readFileSync(f, "utf8")));
    expect(achados).toEqual([]);
  });
});
