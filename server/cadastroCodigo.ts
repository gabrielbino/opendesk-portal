/**
 * Código de verificação do CADASTRO — a parte específica desta finalidade.
 *
 * A mecânica (sorteio seguro, HMAC com o `JWT_SECRET`, comparação em tempo constante) mora em
 * `server/tokenDescartavel.ts`, compartilhada com o link de recuperação de senha. Aqui fica só o
 * que é decisão DESTE fluxo: o tamanho do código e o **escopo** do HMAC.
 *
 * O escopo é o e-mail normalizado, e a forma da string derivada (`<email>:<codigo>`) é a mesma
 * de antes da extração — códigos já emitidos e guardados em produção continuam conferindo.
 */

import { CODIGO_DIGITOS, normalizarEmail } from "../shared/cadastroVerificacao";
import { hashDeToken, sortearCodigoNumerico, tokenConfere } from "./tokenDescartavel";

/** Sorteia um código novo de `CODIGO_DIGITOS` casas. */
export function gerarCodigo(): string {
  return sortearCodigoNumerico(CODIGO_DIGITOS);
}

/**
 * Deriva o que vai ao banco. O e-mail entra na conta para que o mesmo código sorteado para duas
 * pessoas produza hashes diferentes — sem isso, o hash de um código serviria para qualquer
 * pendência com o mesmo sorteio.
 */
export function hashCodigo(email: string, codigo: string): string {
  return hashDeToken(normalizarEmail(email), codigo);
}

/** Confere o código digitado contra o hash guardado, em tempo constante. */
export function codigoConfere(email: string, codigo: string, hashGuardado: string): boolean {
  return tokenConfere(normalizarEmail(email), codigo, hashGuardado);
}
