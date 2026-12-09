/**
 * Limite de ENVIO de e-mail disparado por gente não autenticada — regra pura, compartilhada.
 *
 * Serve o código de cadastro e o link de recuperação de senha. Os dois têm a mesma exposição: o
 * **destinatário é escolhido por quem preenche o formulário**, não por quem recebe. Sem teto, o
 * formulário vira ferramenta de encher a caixa de e-mail de um colega.
 *
 * O contador mora **na linha do banco**, nunca em memória como o `loginRateLimit` — o
 * `docs/operacao-vm.md` já registra que estado de processo não sobrevive a restart nem a mais de
 * um processo. Por isso as funções aqui recebem e devolvem o contador, em vez de guardá-lo.
 */

const UMA_HORA_MS = 60 * 60 * 1000;

/** O que precisa ser lido do banco para decidir. */
export type ContadorEnvio = {
  /** Epoch ms do último envio para este destino. */
  ultimoEnvioEm: number;
  /** Quantos envios já ocorreram na janela corrente. */
  enviosNaJanela: number;
  /** Epoch ms em que a janela corrente de uma hora começou. */
  janelaEnvioEm: number;
};

export type LimitesEnvio = {
  /** Espera mínima entre dois envios, em segundos. */
  esperaSeg: number;
  /** Teto de envios dentro da janela de uma hora. */
  maxPorHora: number;
};

export type ResultadoEnvio =
  | {
      pode: true;
      /** Contador já avançado, pronto para ser gravado junto com o segredo novo. */
      enviosNaJanela: number;
      janelaEnvioEm: number;
    }
  | {
      pode: false;
      motivo: "espera" | "teto";
      mensagem: string;
      /** Segundos até a próxima tentativa válida. */
      esperarSeg: number;
    };

/**
 * Decide se pode emitir (ou reemitir) agora.
 *
 * `null` = não há contador para este destino; é o primeiro pedido e passa.
 */
export function avaliarEnvioCom(
  contador: ContadorEnvio | null,
  agora: number,
  limites: LimitesEnvio,
): ResultadoEnvio {
  if (!contador) return { pode: true, enviosNaJanela: 1, janelaEnvioEm: agora };

  const desdeUltimo = agora - contador.ultimoEnvioEm;
  if (desdeUltimo < limites.esperaSeg * 1000) {
    const esperarSeg = Math.ceil((limites.esperaSeg * 1000 - desdeUltimo) / 1000);
    return {
      pode: false,
      motivo: "espera",
      mensagem: `Aguarde ${esperarSeg}s para pedir um novo.`,
      esperarSeg,
    };
  }

  /* Janela vencida: o contador recomeça, senão o teto viraria permanente e a pessoa ficaria
     trancada para sempre depois de gastar os envios de uma hora — sem erro em log nenhum. */
  const janelaVencida = agora - contador.janelaEnvioEm >= UMA_HORA_MS;
  if (janelaVencida) return { pode: true, enviosNaJanela: 1, janelaEnvioEm: agora };

  if (contador.enviosNaJanela >= limites.maxPorHora) {
    const esperarSeg = Math.ceil((UMA_HORA_MS - (agora - contador.janelaEnvioEm)) / 1000);
    return {
      pode: false,
      motivo: "teto",
      mensagem: "Limite de envios atingido. Tente novamente mais tarde.",
      esperarSeg,
    };
  }

  return {
    pode: true,
    enviosNaJanela: contador.enviosNaJanela + 1,
    janelaEnvioEm: contador.janelaEnvioEm,
  };
}
