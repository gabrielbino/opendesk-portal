/**
 * Regras puras do PORTAL DO CLIENTE — acesso de clientes da OpenDesk (out/2026).
 *
 * Entra no bundle do cliente: nada de `node:crypto` aqui. Sorteio e HMAC ficam em
 * `server/tokenDescartavel.ts`, a sessão em `server/_core/sessaoCliente.ts`. O desenho e o porquê de
 * cada decisão estão em `docs/portal-externo.md`.
 *
 * A regra de uma linha: **e-mail + CNPJ IDENTIFICAM, não autenticam**. Os dois são públicos (nota,
 * boleto, Receita), então o que prova o vínculo é o código enviado ao e-mail **do cadastro do ERP**,
 * e o segredo do dia a dia é a senha que o próprio cliente cria.
 *
 * **Quem acessa é o CLIENTE PAGADOR** (decisão do negócio, nov/2026): o primeiro acesso é com o CNPJ
 * do pagador e o e-mail do cadastro DELE, e a conta passa a ver todas as lojas que ele paga
 * (`Cod_CliPag` do cadastro de clientes). O e-mail de uma filial não dá acesso.
 */

import { normalizarEmail } from "./cadastroVerificacao";
import { cnpjValido, soDigitos } from "./cnpj";
import { CONTATO_CLIENTE, type MotivoContato } from "./portalClienteContato";

// ─── Rotas e nomes ───────────────────────────────────────────────────────────

/**
 * Prefixo do portal do cliente no endereço do PORTAL INTERNO (e em qualquer host quando o endereço
 * próprio dos clientes não está configurado). No endereço dos clientes o portal fica na RAIZ: o
 * cliente vê `cliente.opendesk.example/entrar`, não `…/cliente/entrar`.
 */
export const ROTA_CLIENTE = "/cliente";

/**
 * As telas do portal do cliente, RELATIVAS à base (`""` na raiz do endereço dos clientes,
 * `/cliente` no resto). É a lista de páginas que o servidor deixa passar pelo host dos clientes —
 * tela nova = 1 entrada aqui + a `<Route>` (trava em server/portalClienteHost.test.ts).
 */
export const TELAS_CLIENTE = {
  inicio: "/",
  entrar: "/entrar",
  /**
   * A mesma tela de entrada, já aberta no "Primeiro acesso". É o destino do QR code do folheto
   * grampeado nas notas fiscais (`?o=nf`) — ver docs/divulgacao-folheto-nf.md. ⚠️ O QR já está
   * impresso: este caminho não muda mais.
   */
  primeiroAcesso: "/primeiro-acesso",
  redefinir: "/redefinir-senha",
} as const;

// ─── Origem da conta (campanhas de divulgação) ──────────────────────────────

/**
 * Formato aceito para a origem da campanha (`?o=` no link de divulgação). Curto e sem nada que
 * precise de escape: o valor vem de um link que qualquer um pode editar, e vai para o banco e para a
 * tela da Administração.
 */
const FORMATO_ORIGEM = /^[a-z0-9-]{1,20}$/;

/**
 * A origem da campanha, se o valor estiver no formato; senão `null` — origem inválida é IGNORADA,
 * nunca recusa a criação da conta (quem errou o link não pode ficar sem acesso por isso).
 */
export function origemDaCampanha(valor: unknown): string | null {
  return typeof valor === "string" && FORMATO_ORIGEM.test(valor) ? valor : null;
}

/** Nome legível das origens conhecidas. Origem nova sem entrada aqui aparece pelo próprio código. */
const ROTULO_ORIGEM: Record<string, string> = {
  nf: "Folheto na nota fiscal",
};

/**
 * As campanhas com nome dado. Aparecem no painel de Campanhas mesmo antes da primeira leitura,
 * zeradas, para quem acompanha ver que o medidor está ligado.
 */
export const CAMPANHAS_CONHECIDAS: readonly string[] = Object.keys(ROTULO_ORIGEM);

/** Como a Administração mostra a origem de uma conta. `null` = a conta não veio de campanha. */
export function rotuloDaOrigem(origem: string | null): string {
  if (!origem) return "Sem campanha";
  return ROTULO_ORIGEM[origem] ?? origem;
}

/**
 * Marca que o servidor põe no HTML quando o pedido chega pelo endereço dos clientes. É como o
 * navegador sabe que a RAIZ é o portal do cliente — decisão em tempo de execução, sem depender de
 * rebuild nem de uma segunda variável para manter em sincronia com a do servidor.
 */
export const META_PORTAL_CLIENTE = "opendesk-portal";
/** Endpoint tRPC próprio — o contexto interno nunca lê o cookie do cliente, e vice-versa. */
export const ENDPOINT_CLIENTE = "/api/cliente/trpc";

/** Nome do cookie da sessão do cliente. Diferente do interno (`app_session_id`) por construção. */
export const COOKIE_CLIENTE = "cliente_sessao";

/**
 * Mensagem do erro de "sem sessão" do lado do cliente. Própria, e não o `UNAUTHED_ERR_MSG` interno:
 * o redirecionamento do navegador decide para onde mandar pela mensagem, e o cliente que perdeu a
 * sessão tem de cair na tela de entrada do cliente, nunca no login dos colaboradores.
 */
export const CLIENTE_SEM_SESSAO = "Sua sessão no portal do cliente terminou. Entre de novo.";

/**
 * Validade da sessão. 30 dias, contra 1 ano da interna: a conta é de fora da empresa, e quem deixa
 * de trabalhar na farmácia não some de nenhum cadastro nosso — o prazo curto limita o estrago.
 */
export const SESSAO_CLIENTE_DIAS = 30;

/** Depois disto, o vínculo com a loja é conferido de novo contra o cadastro do ERP. */
export const REVALIDAR_VINCULO_APOS_MS = 24 * 60 * 60 * 1000;

/**
 * Janela para concluir a criação da conta depois de o código ser conferido. O código vale 5 min
 * para ser DIGITADO; escolher nome e senha é outro passo, e cobrá-lo dentro dos mesmos 5 min
 * devolveria "código expirado" a quem só estava pensando numa senha.
 */
export const CONCLUIR_CONTA_MIN = 15;

// ─── Escopos de HMAC (ver `server/tokenDescartavel.ts`) ─────────────────────

/**
 * Escopo do código do primeiro acesso. Leva CNPJ e e-mail: seis dígitos colidem entre pendências,
 * e o prefixo `cliente:` impede que um código daqui valha no cadastro interno (cujo escopo é o
 * e-mail puro) e vice-versa.
 */
export function escopoCodigoCliente(cnpj: string, email: string): string {
  return `cliente:${cnpj}:${normalizarEmail(email)}`;
}

/** Escopo do link de redefinição de senha do cliente. Diferente do interno (`"senha"`). */
export const ESCOPO_SENHA_CLIENTE = "senha-cliente";

// ─── Respostas neutras ───────────────────────────────────────────────────────

/**
 * A ÚNICA resposta do pedido de código — com CNPJ inexistente, e-mail que não confere, teto
 * atingido ou sucesso. Responder "CNPJ não é cliente" ou "e-mail não confere" deixaria qualquer um
 * descobrir **quem é cliente da OpenDesk** testando CNPJs, e a carteira é informação sensível.
 *
 * O "Não recebeu?" vem depois, na tela, com o contato pelo WhatsApp (`ContatoWhatsApp`).
 */
export const MENSAGEM_NEUTRA_CLIENTE =
  "Se os dados conferirem com o cadastro do cliente pagador, enviamos um código para o e-mail cadastrado.";

/** Resposta neutra do "esqueci a senha" — mesma razão, agora para não revelar quem tem conta. */
export const MENSAGEM_NEUTRA_SENHA_CLIENTE =
  "Se existir uma conta com este e-mail, enviamos as instruções para criar uma nova senha.";

// ─── Cadastro do ERP (consultas 1052 e `portal_cliente_lojas_pagador`) ──────

export type CadastroCliente = {
  cnpj: string;
  codCliente: number | null;
  /** `Cod_CliPag`: quem paga por esta loja. Igual ao `codCliente` quando a loja paga por si. */
  codPagador: number | null;
  /** Todos os endereços do campo `Email`, normalizados. Pode vir mais de um. */
  emails: string[];
  codVendedor: number | null;
  idPolitica: number | null;
  razaoSocial: string;
  fantasia: string;
  /** `J` = pessoa jurídica, `F` = física. */
  pessoa: string;
};

/**
 * Quebra o campo `Email` do cadastro em endereços. O formato do campo ainda não foi medido (um
 * endereço só, ou vários separados por `;`/`,`); aceitar os dois é mais barato que errar o e-mail
 * de um cliente. O que não tem `@` não é endereço e fica de fora.
 */
export function emailsDoCampo(texto: string | null | undefined): string[] {
  if (!texto) return [];
  const vistos = new Set<string>();
  for (const parte of texto.split(/[;,\s]+/)) {
    const e = normalizarEmail(parte);
    if (e.includes("@")) vistos.add(e);
  }
  return Array.from(vistos);
}

function texto(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  return s.toUpperCase() === "NULL" ? "" : s;
}

function inteiro(v: unknown): number | null {
  const s = texto(v);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** Acha a coluna sem depender de caixa — a consulta devolve `"CPF/CNPJ"`, `Id_Politica`… */
function coluna(linha: Record<string, unknown>, nomes: string[]): unknown {
  for (const nome of nomes) {
    if (linha[nome] != null) return linha[nome];
    const achada = Object.keys(linha).find((k) => k.toLowerCase() === nome.toLowerCase());
    if (achada && linha[achada] != null) return linha[achada];
  }
  return null;
}

/**
 * Lê uma linha da 1052 (ou da consulta das lojas do pagador, que devolve as mesmas colunas). Os
 * nomes DIFEREM das do cadastro de clientes (`"CPF/CNPJ"` com barra, `Id_Politica`) — daqui para dentro o código
 * fala `cnpj`/`idPolitica`. Sem CNPJ não há linha.
 */
export function lerCadastroCliente(linha: Record<string, unknown>): CadastroCliente | null {
  const cnpj = soDigitos(texto(coluna(linha, ["CPF/CNPJ", "Cgc_Cpf", "cnpj"]))).padStart(14, "0");
  if (!/^\d{14}$/.test(cnpj) || /^0+$/.test(cnpj)) return null;
  return {
    cnpj,
    codCliente: inteiro(coluna(linha, ["Cod_Cliente"])),
    codPagador: inteiro(coluna(linha, ["Cod_CliPag"])),
    emails: emailsDoCampo(texto(coluna(linha, ["Email"]))),
    codVendedor: inteiro(coluna(linha, ["Cod_Vendedor"])),
    idPolitica: inteiro(coluna(linha, ["Id_Politica", "Id_PolCOm"])),
    razaoSocial: texto(coluna(linha, ["Razao_Social"])),
    fantasia: texto(coluna(linha, ["Fantasia"])),
    pessoa: texto(coluna(linha, ["Pessoa"])).toUpperCase(),
  };
}

/** O CNPJ digitado, só com dígitos, se for um CNPJ de verdade; senão `null`. */
export function cnpjDigitado(valor: string): string | null {
  const d = soDigitos(valor);
  return d.length === 14 && cnpjValido(d) ? d : null;
}

/**
 * Este cadastro pode pedir acesso? Na primeira versão, só pessoa jurídica: CPF pesa mais na LGPD e
 * ficou para depois (decisão do negócio, out/2026). Sem e-mail no cadastro não há para onde mandar
 * o código, e liberação manual não existe — o caminho é corrigir o e-mail no ERP.
 */
export function podePedirAcesso(cadastro: CadastroCliente | null): cadastro is CadastroCliente {
  return !!cadastro && cadastro.pessoa === "J" && cnpjValido(cadastro.cnpj) && cadastro.emails.length > 0;
}

/**
 * O e-mail digitado é um dos do cadastro? É o que decide se o código sai — e ele sai para ESTE
 * endereço, que por construção é um do cadastro, nunca para um que o formulário inventou.
 */
export function emailConfereComCadastro(cadastro: CadastroCliente, email: string): boolean {
  return cadastro.emails.includes(normalizarEmail(email));
}

// ─── Cliente pagador e as lojas que ele paga ────────────────────────────────

/**
 * As lojas pagas por `codPagador`, lidas da consulta `portal_cliente_lojas_pagador`.
 *
 * - **Sem repetição de CNPJ**: o cadastro de clientes devolve o mesmo cliente em mais de uma linha (357 CNPJs
 *   repetidos, medido em nov/2026), e a lista de lojas não pode mostrar a mesma loja duas vezes.
 * - **Só as que ele paga de fato** (`Cod_CliPag` igual): a consulta já filtra, e conferir de novo
 *   aqui é o que impede uma consulta trocada de pôr a loja de outro pagador na conta.
 * - **Só pessoa jurídica**, como o acesso todo na primeira versão.
 */
export function lojasDoPagador(
  linhas: CadastroCliente[],
  codPagador: number,
): CadastroCliente[] {
  const vistas = new Map<string, CadastroCliente>();
  for (const l of linhas) {
    if (l.codPagador !== codPagador || l.pessoa !== "J" || !cnpjValido(l.cnpj)) continue;
    if (!vistas.has(l.cnpj)) vistas.set(l.cnpj, l);
  }
  return Array.from(vistas.values());
}

/**
 * Este cadastro é de um CLIENTE PAGADOR — paga por pelo menos uma loja? É a condição para o
 * primeiro acesso: a filial que tem outro pagador não entra pelo próprio CNPJ (decisão de nov/2026).
 *
 * ⚠️ Decide pelas lojas que ele paga, e não por `codCliente === codPagador`: há pagadores que têm
 * eles mesmos outro pagador (35 em nov/2026). Pela igualdade, as lojas pagas por eles ficariam sem
 * ninguém que as acessasse.
 */
export function ehClientePagador(cadastro: CadastroCliente, lojasPagas: CadastroCliente[]): boolean {
  return cadastro.codCliente !== null && lojasPagas.length > 0;
}

// ─── Vínculo conta ↔ cliente pagador ─────────────────────────────────────────

export type SituacaoVinculo = "ativo" | "suspenso";

export type MotivoSuspensao = "sem-cadastro" | "email-mudou" | "nao-e-pagador";

export type DecisaoVinculo =
  | { situacao: "ativo" }
  | { situacao: "suspenso"; motivo: MotivoSuspensao };

/**
 * O acesso ao pagador segue valendo diante do cadastro de agora?
 *
 * - Sumiu da consulta (a view só traz cliente ativo) → suspenso.
 * - O e-mail que provou o acesso não está mais no cadastro do pagador → suspenso. É assim que o
 *   comercial **corta um acesso trocando o e-mail no ERP**: quem saiu da empresa não segue entrando
 *   com a caixa antiga.
 * - Não paga mais por nenhuma loja → suspenso.
 *
 * Suspenso não é apagado: refazer o primeiro acesso com o e-mail novo religa o pagador.
 */
export function situacaoDoPagador(
  emailQueProvou: string,
  cadastroAtual: CadastroCliente | null,
  lojasPagas: CadastroCliente[],
): DecisaoVinculo {
  if (!cadastroAtual || cadastroAtual.pessoa !== "J") {
    return { situacao: "suspenso", motivo: "sem-cadastro" };
  }
  if (!emailConfereComCadastro(cadastroAtual, emailQueProvou)) {
    return { situacao: "suspenso", motivo: "email-mudou" };
  }
  if (!ehClientePagador(cadastroAtual, lojasPagas)) {
    return { situacao: "suspenso", motivo: "nao-e-pagador" };
  }
  return { situacao: "ativo" };
}

/**
 * O que a tela diz de um pagador suspenso — e o caminho de volta. `contato` = o motivo do link de
 * WhatsApp que a tela oferece em seguida (null quando o caminho é o próprio cliente refazer algo).
 */
export const SUSPENSAO: Record<MotivoSuspensao, { texto: string; contato: MotivoContato | null }> = {
  "sem-cadastro": {
    texto: "Este cliente não aparece mais como ativo no nosso cadastro.",
    contato: "cliente-inativo",
  },
  "email-mudou": {
    texto: "O e-mail deste cliente mudou no nosso cadastro. Refaça o primeiro acesso com o e-mail novo.",
    contato: null,
  },
  "nao-e-pagador": {
    texto: "Este CNPJ não é mais o cliente pagador das lojas.",
    contato: "nao-e-pagador",
  },
};

/**
 * A mesma coisa numa frase só, para mensagem de erro do servidor (toast, sem lugar para link): o
 * texto + a orientação de antes.
 */
export const TEXTO_SUSPENSAO = Object.fromEntries(
  Object.entries(SUSPENSAO).map(([motivo, { texto, contato }]) => [
    motivo,
    contato ? `${texto} ${CONTATO_CLIENTE[contato].semLink}` : texto,
  ]),
) as Record<MotivoSuspensao, string>;

/**
 * A loja que abre depois do primeiro acesso: a do próprio pagador, quando ele está entre as lojas
 * que paga; senão a primeira da lista.
 */
export function lojaDeEntrada(cnpjPagador: string, lojas: { cnpj: string }[]): string | null {
  return lojas.find((l) => l.cnpj === cnpjPagador)?.cnpj ?? lojas[0]?.cnpj ?? null;
}

/** Precisa conferir o vínculo de novo contra o ERP? */
export function precisaRevalidar(verificadoEm: number, agora: number): boolean {
  return agora - verificadoEm > REVALIDAR_VINCULO_APOS_MS;
}

/** A criação da conta ainda pode ser concluída depois de o código ter sido conferido? */
export function conclusaoNoPrazo(verificadaEm: number | null, agora: number): boolean {
  return verificadaEm !== null && agora - verificadaEm <= CONCLUIR_CONTA_MIN * 60_000;
}

/** Nome que a tela e o e-mail usam para a loja: fantasia, ou a razão social quando não há. */
export function nomeDaLoja(loja: { fantasia: string | null; razaoSocial: string | null }): string {
  return (loja.fantasia || "").trim() || (loja.razaoSocial || "").trim() || "sua loja";
}

/**
 * Link de redefinição do cliente. Com o endereço próprio dos clientes, o portal está na raiz dele
 * (`…/redefinir-senha`); sem, no prefixo do portal interno (`…/cliente/redefinir-senha`).
 *
 * Quem chama **precisa** ter passado por `baseUrlUtilizavel` (`shared/recuperacaoSenha.ts`) antes
 * — é a guarda contra o vazamento de configuração no link.
 */
export function linkRedefinicaoCliente(
  baseUrl: string,
  token: string,
  portalNaRaiz: boolean,
): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  const prefixo = portalNaRaiz ? "" : ROTA_CLIENTE;
  return `${base}${prefixo}${TELAS_CLIENTE.redefinir}?t=${encodeURIComponent(token)}`;
}
