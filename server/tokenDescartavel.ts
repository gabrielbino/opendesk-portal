/**
 * TOKEN DESCARTÁVEL — sorteio, guarda e conferência de segredos de uso único.
 *
 * Camada compartilhada: serve o **código de 6 dígitos** do cadastro e o **token longo** do link de
 * recuperação de senha. Foi extraída quando surgiu o segundo consumidor — nem antes (generalizar
 * sobre um caso só é adivinhação), nem depois (aí já seriam duas cópias, e uma delas deixaria de
 * receber a correção).
 *
 * Nada disto pode ir para `shared/`: aqui existe o SEGREDO. O banco nunca guarda o valor em
 * claro — guarda um **HMAC-SHA256 com o `JWT_SECRET`**.
 *
 * Por que HMAC e não um hash simples: seis dígitos são um milhão de combinações, percorridas num
 * piscar; um `sha256(codigo)` no banco seria decorativo. Com o segredo do servidor na conta, quem
 * tem só o banco não deriva nada — e isto importa **neste projeto em particular**, porque há gente
 * com acesso de leitura ao MySQL de produção por cliente SQL (ver docs/acesso-banco-heidisql.md).
 */

import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { ENV } from "./_core/env";

/**
 * Sorteia um código numérico de `digitos` casas, com zeros à esquerda preservados.
 *
 * `randomInt` do `node:crypto`, nunca `Math.random()`: o segundo é previsível a partir de saídas
 * anteriores, e código de acesso previsível é o mesmo que código nenhum.
 */
export function sortearCodigoNumerico(digitos: number): string {
  return String(randomInt(0, 10 ** digitos)).padStart(digitos, "0");
}

/**
 * Sorteia um token longo para viajar em URL (base64url, sem `+`, `/` ou `=`).
 *
 * 32 bytes = 256 bits. Não tem superfície de chute, e é por isso que o link de recuperação **não
 * precisa** de limite de tentativas como o código de 6 dígitos precisa.
 */
export function sortearTokenLongo(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Deriva o que vai ao banco.
 *
 * O `escopo` entra na conta e não é enfeite: ele amarra o segredo ao seu dono e à sua
 * finalidade. Sem ele, o hash de um código serviria para qualquer pendência que tivesse sorteado o
 * mesmo número — e um token de recuperação valeria como token de cadastro.
 */
export function hashDeToken(escopo: string, valor: string): string {
  if (!ENV.cookieSecret) {
    /* Falhar aqui é melhor que gravar um HMAC de chave vazia e parecer protegido. */
    throw new Error("JWT_SECRET não configurado: impossível proteger o token.");
  }
  return createHmac("sha256", ENV.cookieSecret)
    .update(`${escopo}:${valor.trim()}`)
    .digest("hex");
}

/**
 * Compara em tempo constante. Os dois lados têm o mesmo tamanho (hex de 32 bytes), e um `===`
 * vazaria, pelo tempo de resposta, quantos caracteres iniciais bateram.
 */
export function tokenConfere(escopo: string, valor: string, hashGuardado: string): boolean {
  const calculado = Buffer.from(hashDeToken(escopo, valor), "hex");
  const guardado = Buffer.from(hashGuardado, "hex");
  if (calculado.length !== guardado.length) return false;
  return timingSafeEqual(calculado, guardado);
}
