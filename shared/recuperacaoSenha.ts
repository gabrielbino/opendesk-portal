/**
 * Regras puras da RECUPERAÇÃO DE SENHA por link enviado ao e-mail.
 *
 * Este arquivo entra no bundle do cliente — nada de `node:crypto`. O sorteio e o HMAC do token
 * ficam em `server/tokenDescartavel.ts`, que tem o segredo.
 *
 * Diferenças deliberadas em relação ao código de cadastro, e o porquê de cada uma:
 *
 * | | Cadastro | Recuperação |
 * |---|---|---|
 * | Segredo | 6 dígitos digitados | **token longo em link** |
 * | Tentativas | 3, depois queima | **não existe** — 256 bits não se chutam |
 * | Validade | 5 min | 5 min (mesma régua) |
 * | Resposta | diz se o e-mail já existe | **neutra, sempre** |
 */

import { avaliarEnvioCom, type ContadorEnvio, type ResultadoEnvio } from "./envioThrottle";

/**
 * Validade do link, em minutos. **5**, igual ao código de cadastro (decisão do negócio, set/2026).
 *
 * Janela curta troca risco por atrito: quem demorar a abrir o e-mail vê "o link expirou" e pede
 * outro — e pedir outro é barato (um clique, com teto de 3 por hora). O tempo em que um link de
 * troca de senha fica válido numa caixa de entrada é o que ele expõe.
 */
export const VALIDADE_MIN = 5;

/** Espera mínima entre dois pedidos para a mesma conta. */
export const REENVIO_ESPERA_SEG = 60;

/** Teto de pedidos por conta dentro de uma hora. */
export const MAX_ENVIOS_POR_HORA = 3;

/** Rota da tela onde o link cai. */
export const ROTA_REDEFINIR = "/redefinir-senha";

/** Nome do parâmetro que carrega o token. */
export const PARAM_TOKEN = "t";

/**
 * Escopo do HMAC do token (ver `server/tokenDescartavel.ts`).
 *
 * É a **finalidade**, não a pessoa. O escopo do código de cadastro inclui o e-mail porque seis
 * dígitos colidem entre pendências; aqui o token tem 256 bits, então o que o escopo precisa impedir
 * é um token de uma finalidade valer noutra — e o vínculo com o usuário já está na coluna `userId`.
 * Incluir o id aqui tornaria a busca impossível: o link não o carrega, e não deve carregar.
 */
export const ESCOPO_TOKEN = "senha";

/**
 * A ÚNICA resposta que o pedido de recuperação devolve — exista a conta ou não.
 *
 * Não é excesso de zelo: um formulário que responde diferente para e-mail existente e
 * inexistente é um **verificador de quem trabalha aqui**. Qualquer pessoa testa endereços e monta a
 * lista. Como o endpoint é público e sem autenticação, essa é a defesa que existe.
 *
 * Registrado por honestidade: o portal ainda vaza essa informação pela OUTRA porta — o cadastro
 * responde "este email já está cadastrado". Manter a recuperação neutra continua certo (é o
 * comportamento esperado e fecha metade do buraco), mas o vazamento só acaba quando o cadastro
 * também ficar neutro.
 */
export const MENSAGEM_NEUTRA =
  "Se existir uma conta com este e-mail, enviamos as instruções de recuperação.";

/** Instante em que um link emitido agora expira. */
export function expiraEmDe(agora: number): number {
  return agora + VALIDADE_MIN * 60_000;
}

/** Decide se pode emitir (ou reemitir) um link para esta conta. */
export function avaliarEnvio(contador: ContadorEnvio | null, agora: number): ResultadoEnvio {
  const r = avaliarEnvioCom(contador, agora, {
    esperaSeg: REENVIO_ESPERA_SEG,
    maxPorHora: MAX_ENVIOS_POR_HORA,
  });
  if (!r.pode && r.motivo === "espera") {
    return { ...r, mensagem: `Aguarde ${r.esperarSeg}s para pedir um novo link.` };
  }
  return r;
}

/** O que a decisão precisa saber sobre o token guardado. */
export type TokenParaDecisao = {
  expiraEm: number;
  /** Epoch ms em que foi consumido; `null` = ainda não. */
  usadoEm: number | null;
};

export type ResultadoToken =
  | { ok: true }
  | { ok: false; motivo: "expirado" | "usado"; mensagem: string };

/**
 * Decide se o token ainda vale.
 *
 * "usado" antes de "expirado" não faria diferença prática, mas a ordem escolhida dá a mensagem
 * mais útil: quem clicou num link velho ouve "expirou, peça outro"; quem clicou duas vezes ouve
 * "já foi usado". Duas situações diferentes, duas saídas diferentes.
 */
export function avaliarToken(token: TokenParaDecisao, agora: number): ResultadoToken {
  if (agora > token.expiraEm) {
    return {
      ok: false,
      motivo: "expirado",
      mensagem: `O link expirou (vale por ${VALIDADE_MIN} minutos). Peça um novo.`,
    };
  }
  if (token.usadoEm !== null) {
    return {
      ok: false,
      motivo: "usado",
      mensagem: "Este link já foi usado. Peça um novo se precisar trocar a senha de novo.",
    };
  }
  return { ok: true };
}

/**
 * A base pública do portal serve para montar link de e-mail?
 *
 * **Nasceu de um vazamento real (set/2026).** O `PUBLIC_BASE_URL` da VM ficou com um valor
 * quebrado que arrastou junto outras linhas do `.env`, e o link de recuperação saiu assim:
 *
 * ```
 * https://portal.opendesk.example.brLOCAL_STORAGE_DIR=/var/lib/opendesk/uploads
 * SMTP_HOST=smtp.example.comSMTP_PORT=587SMTP_USER=empresa-demo"/redefinir-senha?t=…
 * ```
 *
 * Ou seja: **host, porta e usuário do SMTP foram enviados por e-mail**, e o parser de URL do
 * cliente apagou as quebras de linha, deixando tudo numa linha só com cara de endereço. Ninguém
 * recebeu erro — o e-mail saiu bonito, com o segredo dentro.
 *
 * Por isso a validação é **positiva e estreita**: exige `http(s)`, hostname só com letras,
 * dígitos, ponto e hífen, porta opcional, e **nada depois do host**. Valor estranho tem de virar
 * "não", nunca virar um endereço plausível — é a mesma regra do script de refresh do banco.
 */
export function baseUrlUtilizavel(baseUrl: string): boolean {
  return /^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?\/?$/.test(baseUrl.trim());
}

/**
 * Monta o link que vai no e-mail.
 *
 * `encodeURIComponent` mesmo o token sendo base64**url** (que não produz `+`, `/` nem `=`): a
 * garantia tem de estar em quem monta a URL, não na suposição sobre quem a gerou.
 *
 * Quem chama **precisa** ter passado por `baseUrlUtilizavel` antes — ver o vazamento acima.
 */
export function linkDeRecuperacao(baseUrl: string, token: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  return `${base}${ROTA_REDEFINIR}?${PARAM_TOKEN}=${encodeURIComponent(token)}`;
}
