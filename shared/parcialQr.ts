/**
 * Regras do QR de pareamento do bot de Parcial.
 *
 * O bot publica o QR no portal (`parcial_qr`) e o apaga quando autentica. Só que o
 * apagar depende de um evento que pode nunca chegar — se o pareamento acontecer fora
 * do portal (pelo terminal da VM, que é o caminho de recuperação quando o bot está em
 * laço), ninguém limpa o registro e o QR velho fica lá para sempre.
 *
 * ⚠️ Isso não é cosmético: a tela decide o estado a partir da PRESENÇA do QR
 * ("havendo QR, está aguardando pareamento"), então um QR vencido faz o portal anunciar
 * "Aguardando pareamento" com o bot conectado e enviando. Foi o que aconteceu em
 * 24/09/2026, no meio de um incidente — a tela contradizia o log e mandou a operação
 * escanear um código morto.
 */

/**
 * Quanto tempo um QR publicado ainda vale.
 *
 * O QR do WhatsApp gira a cada ~20s; dois minutos é folga larga para o intervalo do
 * heartbeat e para a diferença de relógio entre a VM do bot e a do portal. Não adianta
 * esticar: QR que a pessoa não conseguiu escanear a tempo não vira válido por ficar
 * mais tempo na tela — vira só um convite a escanear o que não funciona.
 */
export const QR_VALIDADE_MS = 2 * 60 * 1000;

/**
 * `true` enquanto o QR ainda pode ser escaneado.
 *
 * Sem carimbo, responde `false`: registro antigo, gravado antes de existir o `ts`, é
 * exatamente o caso que se quer descartar — e tratar ausência como "vale" traria de
 * volta o QR eterno que motivou esta regra.
 */
export function qrAindaVale(
  ts: Date | string | null | undefined,
  agora: Date = new Date(),
): boolean {
  if (!ts) return false;
  const instante = ts instanceof Date ? ts.getTime() : Date.parse(String(ts));
  if (!Number.isFinite(instante)) return false;
  /* Carimbo no futuro (relógio da VM adiantado) conta como recém-gerado: a idade sai
     negativa e passa. O risco oposto — descartar um QR bom por causa de segundos de
     diferença entre as máquinas — é o que deixaria o pareamento impossível pela tela. */
  return agora.getTime() - instante <= QR_VALIDADE_MS;
}
