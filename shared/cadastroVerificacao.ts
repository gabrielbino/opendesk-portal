/**
 * Regras puras da VERIFICAÇÃO DE CADASTRO por código enviado ao e-mail corporativo.
 *
 * Vale nas duas pontas: o servidor decide de verdade, a tela de login usa as mesmas constantes
 * para dizer ao operador quanto tempo o código dura e quantas tentativas restam. Regra escrita
 * duas vezes é como uma das cópias deixa de receber a correção.
 *
 * Este arquivo **não pode** importar `node:crypto` nem nada de servidor — ele entra no bundle do
 * cliente. Por isso a conferência do código não mora aqui: `avaliarConfirmacao` recebe um booleano
 * já calculado (`codigoConfere`), e quem calcula é `server/cadastroCodigo.ts`, que tem o segredo.
 */

import { avaliarEnvioCom, type ResultadoEnvio } from "./envioThrottle";

/** Auto-cadastro é só para a casa. O portal EXTERNO de clientes/fornecedores terá fluxo próprio. */
export const DOMINIO_CORPORATIVO = "empresa-demo.com.br";

/** Dígitos do código enviado por e-mail. */
export const CODIGO_DIGITOS = 6;

/** Validade do código, em minutos. */
export const VALIDADE_MIN = 5;

/**
 * Tentativas por código antes de queimá-lo. Três, por decisão do negócio (set/2026): o código é
 * digitado a partir do e-mail aberto ao lado, então errar muito é sinal de chute, não de engano.
 */
export const MAX_TENTATIVAS = 3;

/** Espera mínima entre dois envios para o mesmo e-mail, em segundos. */
export const REENVIO_ESPERA_SEG = 60;

/** Teto de envios por e-mail dentro da janela de uma hora. */
export const MAX_ENVIOS_POR_HORA = 3;

/**
 * O que a decisão precisa saber sobre a pendência guardada. É um subconjunto da linha do banco de
 * propósito: a regra não deve depender de `nome`/`passwordHash`, que não participam de decisão
 * nenhuma.
 */
export type PendenciaParaDecisao = {
  /** Epoch ms em que o código perde a validade. */
  expiraEm: number;
  /** Quantas vezes o código já foi conferido sem sucesso. */
  tentativas: number;
  /** Epoch ms do último envio de código para este e-mail. */
  ultimoEnvioEm: number;
  /** Quantos envios já ocorreram na janela corrente. */
  enviosNaJanela: number;
  /** Epoch ms em que a janela corrente de uma hora começou. */
  janelaEnvioEm: number;
};

/**
 * Normaliza o e-mail para a forma que vai ao banco e às comparações.
 *
 * A minúscula não é cosmética: sem ela `Fulano@` e `fulano@` viram duas pendências, e o e-mail
 * também entra no cálculo do hash do código — com caixa diferente a conferência falharia para um
 * código correto.
 */
export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** O e-mail pertence ao domínio corporativo? */
export function ehDominioCorporativo(email: string): boolean {
  return normalizarEmail(email).split("@").pop() === DOMINIO_CORPORATIVO;
}

/**
 * Formata um sorteio qualquer como código de `CODIGO_DIGITOS` dígitos.
 *
 * O `padStart` é parte da regra, não enfeite: sem ele um sorteio de 4.211 viraria o código
 * "4211", de quatro dígitos — e um campo que espera seis recusaria o código que o próprio sistema
 * enviou. Quem sorteia é o servidor (`crypto.randomInt`), para esta função continuar pura.
 */
export function codigoDeNumero(sorteio: number): string {
  const teto = 10 ** CODIGO_DIGITOS;
  const n = ((Math.trunc(sorteio) % teto) + teto) % teto;
  return String(n).padStart(CODIGO_DIGITOS, "0");
}

/** O código tem a forma esperada? Usado na borda, antes de gastar uma tentativa. */
export function codigoBemFormado(codigo: string): boolean {
  return new RegExp(`^\\d{${CODIGO_DIGITOS}}$`).test(codigo.trim());
}

/** Instante em que um código emitido agora expira. */
export function expiraEmDe(agora: number): number {
  return agora + VALIDADE_MIN * 60_000;
}

export type ResultadoConfirmacao =
  | { ok: true }
  | {
      ok: false;
      motivo: "expirado" | "tentativas" | "incorreto";
      mensagem: string;
      /** Tentativas que ainda restam depois desta. Zero quando o código foi queimado. */
      restantes: number;
    };

/**
 * Decide se a confirmação passa.
 *
 * A ordem importa: **expirado antes de tentativas**, e as duas antes de conferir o código. Um
 * código vencido consumindo tentativa puniria quem demorou a abrir o e-mail, e conferir primeiro
 * daria ao atacante tentativas ilimitadas em código expirado.
 */
export function avaliarConfirmacao(
  pendencia: PendenciaParaDecisao,
  codigoConfere: boolean,
  agora: number,
): ResultadoConfirmacao {
  if (agora > pendencia.expiraEm) {
    return {
      ok: false,
      motivo: "expirado",
      mensagem: "O código expirou. Solicite um novo.",
      restantes: 0,
    };
  }

  if (pendencia.tentativas >= MAX_TENTATIVAS) {
    return {
      ok: false,
      motivo: "tentativas",
      mensagem: "Muitas tentativas. Solicite um novo código.",
      restantes: 0,
    };
  }

  if (!codigoConfere) {
    const restantes = MAX_TENTATIVAS - (pendencia.tentativas + 1);
    return {
      ok: false,
      motivo: "incorreto",
      /* Sem plural na frase: "Tentativas restantes: 1" serve para qualquer número. */
      mensagem:
        restantes > 0
          ? `Código incorreto. Tentativas restantes: ${restantes}.`
          : "Código incorreto. Solicite um novo código.",
      restantes: Math.max(restantes, 0),
    };
  }

  return { ok: true };
}

export type { ResultadoEnvio };

/**
 * Decide se pode emitir (ou reemitir) um código para este e-mail.
 *
 * A mecânica do teto mora em `shared/envioThrottle.ts` desde set/2026, compartilhada com o link de
 * recuperação de senha — os dois fluxos têm a mesma exposição (o destinatário é escolhido por quem
 * preenche o formulário). Aqui ficam só os LIMITES desta finalidade e o texto da espera, que fala
 * em "código".
 *
 * `null` = não há pendência para este e-mail; é o primeiro pedido e passa.
 */
export function avaliarEnvio(
  pendencia: PendenciaParaDecisao | null,
  agora: number,
): ResultadoEnvio {
  const r = avaliarEnvioCom(pendencia, agora, {
    esperaSeg: REENVIO_ESPERA_SEG,
    maxPorHora: MAX_ENVIOS_POR_HORA,
  });
  if (!r.pode && r.motivo === "espera") {
    return { ...r, mensagem: `Aguarde ${r.esperarSeg}s para pedir um novo código.` };
  }
  return r;
}
