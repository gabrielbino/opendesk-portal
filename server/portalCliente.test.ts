/**
 * Portal do Cliente — regras puras + as travas de segurança do acesso (docs/portal-externo.md).
 *
 * As travas pegam falhas SILENCIOSAS: o fluxo continua "funcionando" e o que se perde é a garantia
 * (cliente virando colaborador, código indo para outro e-mail, resposta que conta quem é cliente).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.JWT_SECRET = "segredo-de-teste-do-portal-do-cliente";
});

vi.mock("./db/externo", () => ({
  limparPendenciasExpiradas: vi.fn(async () => {}),
  getPendencia: vi.fn(async () => null),
  salvarPendencia: vi.fn(async () => {}),
  getContaPorEmail: vi.fn(async () => null),
  getContaPorId: vi.fn(async () => null),
}));
vi.mock("./portalClienteAcesso", () => ({
  buscarCadastro: vi.fn(async () => null),
  buscarLojasDoPagador: vi.fn(async () => []),
  lojaDaConta: vi.fn(async () => null),
  revalidarTodos: vi.fn(async () => {}),
}));
vi.mock("./email", () => ({ enviarEmail: vi.fn(async () => {}) }));
vi.mock("./emailMensagens", () => ({
  mensagemPrimeiroAcessoCliente: vi.fn(async (d: { para: string }) => ({ para: d.para, assunto: "", texto: "" })),
  mensagemRecuperacaoSenhaCliente: vi.fn(),
  mensagemSenhaAlteradaCliente: vi.fn(),
}));
vi.mock("./_core/notification", () => ({ notificarAdmins: vi.fn(async () => {}) }));

import * as dbExterno from "./db/externo";
import * as acessoErp from "./portalClienteAcesso";
import * as mensagens from "./emailMensagens";
import { clienteRouter } from "./routers/cliente";
import { assinarSessaoCliente, verificarSessaoCliente } from "./_core/sessaoCliente";
import { sdk } from "./_core/sdk";
import { SignJWT } from "jose";
import {
  ESCOPO_SENHA_CLIENTE,
  MENSAGEM_NEUTRA_CLIENTE,
  conclusaoNoPrazo,
  cnpjDigitado,
  ehClientePagador,
  emailsDoCampo,
  escopoCodigoCliente,
  lerCadastroCliente,
  lojaDeEntrada,
  lojasDoPagador,
  origemDaCampanha,
  podePedirAcesso,
  precisaRevalidar,
  rotuloDaOrigem,
  situacaoDoPagador,
  type CadastroCliente,
} from "../shared/portalCliente";
import { ESCOPO_TOKEN } from "../shared/recuperacaoSenha";
import { comEmailDeTeste, emailDeTeste } from "./portalClienteEmailTeste";

/* CNPJs de exemplo com dígitos verificadores válidos — nada de dado real de cliente. */
const CNPJ = "11222333000181";
const CNPJ_FILIAL = "11222333000262";
const CNPJ_OUTRA_EMPRESA = "90915235000104";
const AGORA = Date.UTC(2026, 9, 30, 15, 0, 0);

function cadastro(over: Partial<CadastroCliente> = {}): CadastroCliente {
  return {
    cnpj: CNPJ,
    codCliente: 51637,
    codPagador: 51637,
    emails: ["loja@exemplo.com.br"],
    codVendedor: 2195,
    idPolitica: 0,
    razaoSocial: "DROGARIA EXEMPLO LTDA",
    fantasia: "FARMACIA EXEMPLO",
    pessoa: "J",
    ...over,
  };
}

describe("leitura do cadastro (consulta 1052)", () => {
  it("lê as colunas com os nomes que a 1052 devolve", () => {
    const lido = lerCadastroCliente({
      Cod_CliPag: 51637,
      "CPF/CNPJ": CNPJ,
      Cod_Cliente: 51637,
      Email: "LOJA@EXEMPLO.COM.BR",
      Cod_Vendedor: 2195,
      Id_Politica: 0,
      Razao_Social: "DROGARIA EXEMPLO LTDA",
      Fantasia: "FARMACIA EXEMPLO",
      Pessoa: "J",
    });
    expect(lido).toEqual(cadastro());
  });

  it("devolve o CNPJ com zero à esquerda mesmo se vier como número", () => {
    expect(lerCadastroCliente({ "CPF/CNPJ": 9589145000225, Pessoa: "J" })?.cnpj).toBe("09589145000225");
  });

  it("aceita mais de um e-mail no campo e descarta o que não é endereço", () => {
    expect(emailsDoCampo(" A@X.COM; b@y.com , NULL c@z.com")).toEqual(["a@x.com", "b@y.com", "c@z.com"]);
    expect(emailsDoCampo("")).toEqual([]);
    expect(emailsDoCampo(null)).toEqual([]);
  });

  it("CNPJ digitado só vale com dígito verificador certo", () => {
    expect(cnpjDigitado("11.222.333/0001-81")).toBe(CNPJ);
    expect(cnpjDigitado("11.222.333/0001-82")).toBeNull();
    expect(cnpjDigitado("123")).toBeNull();
  });
});

describe("quem pode pedir acesso", () => {
  it("pessoa jurídica com e-mail no cadastro", () => {
    expect(podePedirAcesso(cadastro())).toBe(true);
  });
  it("pessoa física fica de fora na primeira versão", () => {
    expect(podePedirAcesso(cadastro({ pessoa: "F" }))).toBe(false);
  });
  it("sem e-mail no cadastro não há para onde mandar o código", () => {
    expect(podePedirAcesso(cadastro({ emails: [] }))).toBe(false);
  });
  it("sem cadastro (não é cliente ativo)", () => {
    expect(podePedirAcesso(null)).toBe(false);
  });
});

describe("lojas do cliente pagador", () => {
  const filial = cadastro({ cnpj: CNPJ_FILIAL, codCliente: 60001, emails: ["filial@exemplo.com.br"] });

  it("tira o CNPJ repetido (o cadastro de clientes devolve o mesmo cliente em mais de uma linha)", () => {
    expect(lojasDoPagador([cadastro(), filial, filial], 51637).map((l) => l.cnpj)).toEqual([CNPJ, CNPJ_FILIAL]);
  });

  it("só fica a loja que ESTE pagador paga, mesmo que a consulta mande outra", () => {
    const deOutro = cadastro({ cnpj: CNPJ_OUTRA_EMPRESA, codCliente: 7, codPagador: 7 });
    expect(lojasDoPagador([cadastro(), deOutro], 51637).map((l) => l.cnpj)).toEqual([CNPJ]);
  });

  it("lojas de outra empresa (outra raiz de CNPJ) pagas por ele entram — decisão do negócio", () => {
    const outraEmpresa = cadastro({ cnpj: CNPJ_OUTRA_EMPRESA, codCliente: 7 });
    expect(lojasDoPagador([cadastro(), outraEmpresa], 51637)).toHaveLength(2);
  });

  it("pessoa física fica de fora, como no acesso todo", () => {
    expect(lojasDoPagador([cadastro({ pessoa: "F" })], 51637)).toEqual([]);
  });

  it("é pagador quem paga por pelo menos uma loja — inclusive quem tem, ele mesmo, outro pagador", () => {
    expect(ehClientePagador(cadastro(), [cadastro()])).toBe(true);
    /* Pagador "em cadeia": paga pela filial, mas o próprio pagador é outro. */
    expect(ehClientePagador(cadastro({ codPagador: 999 }), [filial])).toBe(true);
    /* Filial com outro pagador não paga por ninguém. */
    expect(ehClientePagador(cadastro({ cnpj: CNPJ_FILIAL, codPagador: 51637 }), [])).toBe(false);
  });

  it("depois do primeiro acesso abre a loja do próprio pagador; senão a primeira", () => {
    expect(lojaDeEntrada(CNPJ, [filial, cadastro()])).toBe(CNPJ);
    expect(lojaDeEntrada(CNPJ, [filial])).toBe(CNPJ_FILIAL);
    expect(lojaDeEntrada(CNPJ, [])).toBeNull();
  });
});

describe("situação do acesso ao pagador", () => {
  const lojas = [cadastro()];
  it("segue ativo com o mesmo e-mail no cadastro (sem diferença de caixa)", () => {
    expect(situacaoDoPagador("LOJA@exemplo.com.br", cadastro(), lojas)).toEqual({ situacao: "ativo" });
  });
  it("suspende quando o e-mail que provou o acesso saiu do cadastro", () => {
    expect(situacaoDoPagador("antigo@exemplo.com.br", cadastro(), lojas)).toEqual({
      situacao: "suspenso",
      motivo: "email-mudou",
    });
  });
  it("suspende quando o pagador sumiu da consulta", () => {
    expect(situacaoDoPagador("loja@exemplo.com.br", null, lojas)).toEqual({
      situacao: "suspenso",
      motivo: "sem-cadastro",
    });
  });
  it("suspende quando ele não paga mais por nenhuma loja", () => {
    expect(situacaoDoPagador("loja@exemplo.com.br", cadastro(), [])).toEqual({
      situacao: "suspenso",
      motivo: "nao-e-pagador",
    });
  });
  it("revalida depois de 24 h", () => {
    expect(precisaRevalidar(AGORA - 23 * 3600_000, AGORA)).toBe(false);
    expect(precisaRevalidar(AGORA - 25 * 3600_000, AGORA)).toBe(true);
  });
  it("a criação da conta tem janela própria depois do código conferido", () => {
    expect(conclusaoNoPrazo(null, AGORA)).toBe(false);
    expect(conclusaoNoPrazo(AGORA - 14 * 60_000, AGORA)).toBe(true);
    expect(conclusaoNoPrazo(AGORA - 16 * 60_000, AGORA)).toBe(false);
  });
});

/*
  TRAVA. Escopos do HMAC do cliente diferentes dos internos: sem isto, um código de 6 dígitos do
  cadastro interno ou um token de senha de colaborador valeria do lado do cliente.
*/
describe("origem da conta (campanha de divulgação)", () => {
  it("aceita só minúsculas, dígitos e hífen, até 20", () => {
    expect(origemDaCampanha("nf")).toBe("nf");
    expect(origemDaCampanha("feira-2026")).toBe("feira-2026");
    expect(origemDaCampanha("a".repeat(20))).toBe("a".repeat(20));
  });

  it("o resto é ignorado (null), nunca recusa", () => {
    for (const v of ["", "NF", "nf ", "n_f", "a".repeat(21), "<script>", "nf?x=1", null, undefined, 1]) {
      expect(origemDaCampanha(v), String(v)).toBeNull();
    }
  });

  it("rótulo: conhecida pelo nome, nova pelo código, ausente como sem campanha", () => {
    expect(rotuloDaOrigem("nf")).toBe("Folheto na nota fiscal");
    expect(rotuloDaOrigem("feira-2026")).toBe("feira-2026");
    expect(rotuloDaOrigem(null)).toBe("Sem campanha");
  });

  /*
    TRAVA: a origem só é gravada na CRIAÇÃO da conta, e sempre passando pela validação. Gravá-la ao
    ligar um pagador a conta existente reescreveria de onde a conta veio; gravá-la crua levaria ao
    banco (e à tela da Administração) o que quer que estivesse no link.
  */
  it("trava: só criarConta grava a origem, e validada", () => {
    const fonte = readFileSync(join("server", "routers", "cliente", "acesso.ts"), "utf8");
    expect(fonte).toMatch(/origem:\s*origemDaCampanha\(input\.origem\)/);
    /* Fora os campos de input (`origem: z.…`), só a gravação na conta. O medidor de campanhas
       também recebe a origem, mas grava o EVENTO (`registrarEtapa`), nunca a conta. */
    expect(fonte.match(/\borigem:(?!\s*z\.)/g)?.length).toBe(1);
  });
});

describe("trava: escopos de HMAC próprios", () => {
  it("código e link do cliente não colidem com os internos", () => {
    expect(escopoCodigoCliente(CNPJ, "loja@exemplo.com.br")).toBe(`cliente:${CNPJ}:loja@exemplo.com.br`);
    expect(escopoCodigoCliente(CNPJ, "loja@exemplo.com.br")).not.toBe("loja@exemplo.com.br");
    expect(ESCOPO_SENHA_CLIENTE).not.toBe(ESCOPO_TOKEN);
  });
});

/*
  TRAVA. A sessão do cliente nunca vale como interna, e vice-versa. O modo de falhar é o pior
  possível: um cliente entraria como colaborador, sem erro nenhum na tela.
*/
describe("trava: sessões separadas", () => {
  it("token do cliente não vale como sessão interna", async () => {
    const token = await assinarSessaoCliente({ contaId: 7, versao: 0 });
    expect(await sdk.verifySession(token)).toBeNull();
  });

  it("token interno não vale como sessão do cliente", async () => {
    const token = await sdk.createInternalSessionToken(7, "Fulano", { tokenVersion: 0 });
    expect(await verificarSessaoCliente(token)).toBeNull();
  });

  it("assinado com o JWT_SECRET cru, mesmo no formato do cliente, é recusado (a chave é derivada)", async () => {
    const forjado = await new SignJWT({ tv: 0 })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject("7")
      .setAudience("cliente")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));
    expect(await verificarSessaoCliente(forjado)).toBeNull();
  });

  it("a sessão do próprio cliente vale", async () => {
    const token = await assinarSessaoCliente({ contaId: 7, versao: 3 });
    expect(await verificarSessaoCliente(token)).toEqual({ contaId: 7, versao: 3 });
  });
});

/*
  TRAVA. Só `acesso`, `sessao` e `senha` têm porta pública; o resto do roteador do cliente nasce
  sobre `contaProcedure`/`lojaProcedure`. E nenhum arquivo dali usa os builders internos.
*/
describe("trava: portas do roteador do cliente", () => {
  const pasta = join("server", "routers", "cliente");
  const COM_PORTA_PUBLICA = new Set(["acesso.ts", "conta.ts"]);

  it("procedure pública só nos arquivos de acesso/sessão/senha", () => {
    const fora: string[] = [];
    for (const nome of readdirSync(pasta)) {
      if (COM_PORTA_PUBLICA.has(nome)) continue;
      if (/publicoClienteProcedure/.test(readFileSync(join(pasta, nome), "utf8"))) fora.push(nome);
    }
    expect(fora, `Procedure pública fora de acesso/sessão/senha: ${fora.join(", ")}`).toEqual([]);
  });

  it("nenhum arquivo do roteador do cliente usa os builders internos", () => {
    const fora: string[] = [];
    for (const nome of readdirSync(pasta)) {
      if (/_core\/trpc["']/.test(readFileSync(join(pasta, nome), "utf8"))) fora.push(nome);
    }
    expect(fora).toEqual([]);
  });

  it("a trava morde", () => {
    expect(/_core\/trpc["']/.test('import { protectedProcedure } from "../../_core/trpc";')).toBe(true);
    expect(/_core\/trpc["']/.test('import { lojaProcedure } from "../../_core/trpcCliente";')).toBe(false);
  });
});

/*
  TRAVAS do pedido de código: a resposta é a MESMA em todos os caminhos, e o código só sai para um
  e-mail do CADASTRO.
*/
describe("trava: pedido de código neutro e destino do cadastro", () => {
  const caller = clienteRouter.createCaller({ req: {} as never, res: {} as never, info: {} as never, conta: null });
  const pedir = (email: string) => caller.acesso.pedirCodigo({ cnpj: CNPJ, email });

  beforeEach(() => {
    vi.mocked(acessoErp.buscarCadastro).mockReset();
    /* Por padrão o CNPJ é pagador (paga pela própria loja); a trava da filial troca isto. */
    vi.mocked(acessoErp.buscarLojasDoPagador).mockReset().mockResolvedValue([cadastro()]);
    vi.mocked(dbExterno.getPendencia).mockReset().mockResolvedValue(null);
    vi.mocked(dbExterno.salvarPendencia).mockClear();
    vi.mocked(mensagens.mensagemPrimeiroAcessoCliente).mockClear();
  });

  it("CNPJ que não é cliente, que não é pagador, e-mail errado, teto e sucesso respondem igual", async () => {
    const respostas = [];

    vi.mocked(acessoErp.buscarCadastro).mockResolvedValue(null);
    respostas.push(await pedir("loja@exemplo.com.br"));

    vi.mocked(acessoErp.buscarCadastro).mockResolvedValue(cadastro());
    respostas.push(await pedir("outro@exemplo.com.br"));

    vi.mocked(acessoErp.buscarLojasDoPagador).mockResolvedValueOnce([]);
    respostas.push(await pedir("loja@exemplo.com.br"));

    vi.mocked(dbExterno.getPendencia).mockResolvedValue({
      id: 1, cnpj: CNPJ, email: "loja@exemplo.com.br", codCliente: 1, razaoSocial: "", fantasia: "",
      codigoHash: "x", expiraEm: Date.now() + 60_000, tentativas: 0, verificadaEm: null,
      ultimoEnvioEm: Date.now(), enviosNaJanela: 1, janelaEnvioEm: Date.now(),
    });
    respostas.push(await pedir("loja@exemplo.com.br"));

    vi.mocked(dbExterno.getPendencia).mockResolvedValue(null);
    respostas.push(await pedir("loja@exemplo.com.br"));

    for (const r of respostas) expect(r).toEqual({ success: true, message: MENSAGEM_NEUTRA_CLIENTE });
    /* Só o último caminho grava e envia. */
    expect(dbExterno.salvarPendencia).toHaveBeenCalledTimes(1);
  });

  it("e-mail que não está no cadastro: nada é gravado e nada sai", async () => {
    vi.mocked(acessoErp.buscarCadastro).mockResolvedValue(cadastro());
    await pedir("intruso@exemplo.com.br");
    expect(dbExterno.salvarPendencia).not.toHaveBeenCalled();
    expect(mensagens.mensagemPrimeiroAcessoCliente).not.toHaveBeenCalled();
  });

  /*
    TRAVA (nov/2026). Só o CLIENTE PAGADOR entra. A filial tem e-mail próprio no cadastro e o
    e-mail confere — sem esta guarda, o gerente da filial receberia o código e a conta dele veria
    a filial; o fluxo "funcionaria" e a decisão do negócio estaria desfeita sem erro nenhum.
  */
  it("filial com outro pagador: e-mail do cadastro dela confere, e mesmo assim nada sai", async () => {
    vi.mocked(acessoErp.buscarCadastro).mockResolvedValue(
      cadastro({ cnpj: CNPJ_FILIAL, codCliente: 60001, codPagador: 51637, emails: ["filial@exemplo.com.br"] }),
    );
    vi.mocked(acessoErp.buscarLojasDoPagador).mockResolvedValue([]);
    const r = await caller.acesso.pedirCodigo({ cnpj: CNPJ_FILIAL, email: "filial@exemplo.com.br" });
    expect(r).toEqual({ success: true, message: MENSAGEM_NEUTRA_CLIENTE });
    expect(acessoErp.buscarLojasDoPagador).toHaveBeenCalledWith(60001);
    expect(dbExterno.salvarPendencia).not.toHaveBeenCalled();
    expect(mensagens.mensagemPrimeiroAcessoCliente).not.toHaveBeenCalled();
  });

  it("o código sai para o endereço do cadastro", async () => {
    vi.mocked(acessoErp.buscarCadastro).mockResolvedValue(cadastro({ emails: ["compras@exemplo.com.br", "loja@exemplo.com.br"] }));
    await pedir("  LOJA@Exemplo.com.br ");
    expect(dbExterno.salvarPendencia).toHaveBeenCalledWith(expect.objectContaining({ email: "loja@exemplo.com.br" }));
    expect(mensagens.mensagemPrimeiroAcessoCliente).toHaveBeenCalledWith(
      expect.objectContaining({ para: "loja@exemplo.com.br" }),
    );
  });
});

/*
  TRAVA. O e-mail de teste só vale com PROVA de desenvolvimento. Fora do dev ele seria uma porta dos
  fundos (quem lê a caixa de teste entraria em qualquer cliente) e, num .env copiado para a VM,
  mandaria o código de todo cliente real para a caixa de teste — sem erro nenhum na tela.
*/
describe("trava: e-mail de teste só no desenvolvimento", () => {
  const TESTE = "dev@exemplo.com.br";

  it("vale com NODE_ENV=development", () => {
    expect(emailDeTeste({ NODE_ENV: "development", PORTAL_CLIENTE_EMAIL_TESTE: " DEV@Exemplo.com.br " })).toBe(TESTE);
  });

  it("não vale em produção, em teste nem com NODE_ENV ausente (ausência é 'não')", () => {
    for (const NODE_ENV of ["production", "test", "", undefined]) {
      expect(emailDeTeste({ NODE_ENV, PORTAL_CLIENTE_EMAIL_TESTE: TESTE })).toBeNull();
    }
  });

  it("sem a variável, ou com valor que não é e-mail, não há e-mail de teste", () => {
    expect(emailDeTeste({ NODE_ENV: "development" })).toBeNull();
    expect(emailDeTeste({ NODE_ENV: "development", PORTAL_CLIENTE_EMAIL_TESTE: "sim" })).toBeNull();
  });

  it("acrescenta ao cadastro sem tirar o e-mail real, e não mexe sem e-mail de teste", () => {
    expect(comEmailDeTeste(cadastro(), TESTE)?.emails).toEqual(["loja@exemplo.com.br", TESTE]);
    expect(comEmailDeTeste(cadastro(), null)?.emails).toEqual(["loja@exemplo.com.br"]);
    expect(comEmailDeTeste(null, TESTE)).toBeNull();
  });
});
