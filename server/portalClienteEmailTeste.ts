/**
 * E-mail de TESTE do portal do cliente — só no ambiente de desenvolvimento.
 *
 * Para testar o primeiro acesso com um cliente REAL (a API do ERP é a mesma no dev) sem que o
 * código chegue à caixa do cliente: com `PORTAL_CLIENTE_EMAIL_TESTE` no `.env` do dev, esse endereço
 * passa a valer como se estivesse no cadastro de todo cliente. Quem testa digita o CNPJ do pagador
 * com o próprio e-mail, e o código vem para ele.
 *
 * ⚠️ Fora do dev isto seria uma porta dos fundos: quem lê aquela caixa entraria em qualquer cliente,
 * e um `.env` copiado para a VM mandaria o código de todo cliente real para a caixa de teste — sem
 * erro nenhum na tela. Por isso a guarda exige PROVA de desenvolvimento (`NODE_ENV=development`,
 * que é o que o `pnpm dev` põe) em vez de procurar sinal de produção: variável ausente vale "não"
 * (trava em `server/portalCliente.test.ts`).
 */

import { normalizarEmail } from "@shared/cadastroVerificacao";
import type { CadastroCliente } from "@shared/portalCliente";

/** As variáveis lidas (o `process.env`, ou um objeto à mão nos testes). */
type Ambiente = Record<string, string | undefined>;

/** O e-mail de teste em vigor, ou `null` (fora do dev, ou sem a variável). */
export function emailDeTeste(ambiente: Ambiente = process.env): string | null {
  if (ambiente.NODE_ENV !== "development") return null;
  const email = normalizarEmail(ambiente.PORTAL_CLIENTE_EMAIL_TESTE ?? "");
  return email.includes("@") ? email : null;
}

/** O cadastro com o e-mail de teste acrescentado — ou intacto, se não há e-mail de teste. */
export function comEmailDeTeste<T extends CadastroCliente | null>(cadastro: T, email: string | null): T {
  if (!cadastro || !email || cadastro.emails.includes(email)) return cadastro;
  return { ...cadastro, emails: [...cadastro.emails, email] };
}

let avisado = false;

/** Aviso no log quando a variável está no `.env` de um ambiente que a ignora (uma vez por processo). */
export function avisarSeIgnorado(ambiente: Ambiente = process.env): void {
  if (avisado || !ambiente.PORTAL_CLIENTE_EMAIL_TESTE || emailDeTeste(ambiente)) return;
  avisado = true;
  console.error(
    "[Portal do Cliente] PORTAL_CLIENTE_EMAIL_TESTE está no .env mas foi IGNORADA (só vale com NODE_ENV=development). Tire a variável deste ambiente.",
  );
}
