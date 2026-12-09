import { TRPCError } from "@trpc/server";
import * as db from "../db";

export type NotificationPayload = {
  title: string;
  content: string;
};

const TITLE_MAX_LENGTH = 1200;
const CONTENT_MAX_LENGTH = 20000;

const trimValue = (value: string): string => value.trim();
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const validatePayload = (input: NotificationPayload): NotificationPayload => {
  if (!isNonEmptyString(input.title)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Notification title is required." });
  }
  if (!isNonEmptyString(input.content)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Notification content is required." });
  }
  const title = trimValue(input.title);
  const content = trimValue(input.content);
  if (title.length > TITLE_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification title must be at most ${TITLE_MAX_LENGTH} characters.`,
    });
  }
  if (content.length > CONTENT_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification content must be at most ${CONTENT_MAX_LENGTH} characters.`,
    });
  }
  return { title, content };
};

/** Tipos aceitos pelo sino — lidos do próprio `createNotification` para não haver segunda lista. */
type TipoNotificacao = Parameters<typeof db.createNotification>[0]["type"];

/**
 * **Grava no sino de todos os admins.** É o primitivo — use este quando algo aconteceu e quem
 * precisa agir é a administração (cadastro aguardando aprovação, dado velho, alerta de infra).
 *
 * ⚠️ **Nunca lança.** Toda falha vira aviso no log e `false` no retorno: notificação é efeito
 * colateral, e derrubar o cadastro de um funcionário porque o sino falhou seria trocar um
 * incômodo por um bloqueio.
 *
 * `actionUrl` é o que transforma o aviso em atalho — sem ele o admin lê "alguém aguarda aprovação"
 * e ainda tem de caçar a tela.
 */
export async function notificarAdmins(payload: {
  title: string;
  content: string;
  /** Define ícone e cor no sino. `system` é o balde neutro. */
  type?: TipoNotificacao;
  /** Para onde o clique leva (rota do portal). */
  actionUrl?: string;
}): Promise<boolean> {
  const { title, content } = validatePayload(payload);
  try {
    /* Só admin ATIVO, a mesma régua do `USUARIO_ATIVO`: desabilitar é o gesto do desligamento, e
       quem saiu da empresa não deve acumular aviso que ninguém lerá. */
    const admins = (await db.getUsersByRole("admin")).filter((u) => u.enabled);
    if (admins.length === 0) {
      console.warn("[Notification] Nenhum admin ativo para notificar.");
      return false;
    }
    await Promise.all(
      admins.map((u) =>
        db.createNotification({
          userId: u.id,
          type: payload.type ?? "system",
          title,
          message: content,
          actionUrl: payload.actionUrl,
        }),
      ),
    );
    console.log(`[Notification] Notificação gravada no sino de ${admins.length} admin(s).`);
    return true;
  } catch (error) {
    console.warn("[Notification] Falha ao gravar no sino interno:", error);
    return false;
  }
}

/**
 * Notifica o "dono" do projeto na infra PRÓPRIA (sem Manus). Hoje é `notificarAdmins` com o texto
 * de sistema — o nome sobrevive porque é o que os alertas de infra (freshness, systemRouter) já
 * chamam, e porque "dono" descreve a intenção deles: avisar quem responde pelo ambiente.
 */
export async function notifyOwner(payload: NotificationPayload): Promise<boolean> {
  return notificarAdmins(payload);
}
