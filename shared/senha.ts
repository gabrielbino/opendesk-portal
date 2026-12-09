/**
 * Política de SENHA — regra pura, válida nas QUATRO portas onde uma senha nasce ou muda:
 * cadastro, redefinição por e-mail, troca pelo Perfil e criação de usuário pelo admin.
 *
 * A quarta entrou em set/2026: o `userManagement.createUser` pedia só `min(6)` e era a única que
 * escapava da régua — justamente a porta em que a senha é escolhida por uma pessoa e usada por
 * outra.
 *
 * Vale para senha NOVA, nunca para login: endurecer a regra não pode trancar para fora quem já
 * tem uma senha mais curta. O `auth.login` continua só conferindo o hash.
 */

/**
 * Mínimo de caracteres. Subiu de 6 para 10 em set/2026 — o `docs/operacao-vm.md` já listava
 * "política de senha mais forte" no radar de endurecimento.
 *
 * Comprimento é o que mais importa, e de longe: exigir símbolo e maiúscula produz `Senha@123`,
 * que é curta e está em qualquer dicionário de ataque. Por isso a régua aqui é tamanho + recusa do
 * que é obviamente adivinhável, e não um checklist de tipos de caractere.
 */
export const SENHA_MIN = 10;

/**
 * Palavras que tornam a senha adivinhável NESTE contexto. Não é um dicionário — é a lista curta do
 * que um atacante que conhece a empresa tentaria primeiro.
 */
const PALAVRAS_OBVIAS = ["opendesk", "portal", "senha", "password", "123456", "qwerty", "admin"];

/** A senha é uma sequência trivial (só repetição, ou dígitos/letras em ordem)? */
function ehSequenciaTrivial(senha: string): boolean {
  const s = senha.toLowerCase();
  if (/^(.)\1*$/.test(s)) return true;

  let crescente = true;
  let decrescente = true;
  for (let i = 1; i < s.length; i++) {
    const passo = s.charCodeAt(i) - s.charCodeAt(i - 1);
    if (passo !== 1) crescente = false;
    if (passo !== -1) decrescente = false;
  }
  return crescente || decrescente;
}

/**
 * Devolve o que há de errado com a senha, ou `null` se ela serve.
 *
 * Mensagem em vez de booleano de propósito: "senha inválida" obriga a pessoa a adivinhar qual regra
 * quebrou, e a saída dela costuma ser tentar variações até passar — o oposto do objetivo.
 */
export function problemaNaSenha(senha: string): string | null {
  if (senha.length < SENHA_MIN) {
    return `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`;
  }

  const s = senha.toLowerCase();
  const obvia = PALAVRAS_OBVIAS.find((p) => s.includes(p));
  if (obvia) {
    return `A senha não pode conter "${obvia}" — é a primeira coisa que alguém tentaria.`;
  }

  if (ehSequenciaTrivial(senha)) {
    return "A senha não pode ser uma sequência (como 1234567890 ou aaaaaaaaaa).";
  }

  return null;
}

/** Atalho para schema/validação onde só interessa passar ou não. */
export function senhaAceitavel(senha: string): boolean {
  return problemaNaSenha(senha) === null;
}
