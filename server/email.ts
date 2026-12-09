/**
 * TRANSPORTE de e-mail — camada compartilhada, no mesmo espírito do `server/erpApi.ts`.
 *
 * Só este arquivo sabe o que é SMTP e nodemailer. Quem precisa mandar e-mail chama `enviarEmail`;
 * o conteúdo das mensagens fica em `server/emailMensagens.ts`. A separação não é cerimônia: a
 * recuperação de senha é o próximo consumidor óbvio, e se a conexão nascer embutida no cadastro,
 * a segunda funcionalidade copia host, porta e credencial para outro arquivo.
 *
 * **`enviarEmail` LANÇA quando falha.** É o oposto do `notificarAdmins`, que engole o erro de
 * propósito porque notificação é efeito colateral. Aqui não: se o código de verificação não saiu,
 * o cadastro não pode responder "enviamos um código" e deixar a pessoa esperando por algo que
 * nunca vem. Quem chama decide o que dizer na tela — mas fica sabendo.
 */

import nodemailer, { type Transporter } from "nodemailer";
import { ENV } from "./_core/env";

/**
 * Imagem que viaja DENTRO da mensagem e é referenciada por `src="cid:<cid>"`.
 *
 * É o único jeito confiável de mostrar a marca: o Outlook **bloqueia imagem externa por padrão**
 * (foi o que aconteceu com o pixel de rastreamento do provedor de e-mail, que virou um quadradinho quebrado).
 * Imagem embutida ele renderiza sem pedir permissão.
 */
export type ImagemEmbutida = {
  /** Identificador citado no HTML como `cid:este-valor`. */
  cid: string;
  base64: string;
  tipo: string;
  nomeArquivo: string;
};

export type Email = {
  para: string;
  assunto: string;
  /** Versão em texto puro. Vai sempre: cliente que bloqueia HTML ainda precisa ler o código. */
  texto: string;
  html?: string;
  imagens?: readonly ImagemEmbutida[];
};

/** Há SMTP configurado? Sem host não adianta tentar. */
export function emailConfigurado(): boolean {
  return Boolean(ENV.smtpHost && ENV.smtpFrom);
}

let transporte: Transporter | null = null;

/**
 * O transporte é criado uma vez e reaproveitado — o nodemailer mantém um pool de conexões, e
 * montar um a cada envio pagaria handshake TLS por mensagem.
 */
function obterTransporte(): Transporter {
  if (transporte) return transporte;

  const seguro = ENV.smtpPort === 465;
  transporte = nodemailer.createTransport({
    host: ENV.smtpHost,
    port: ENV.smtpPort,
    /* 465 abre já cifrado; 587 sobe para TLS com STARTTLS. */
    secure: seguro,
    /*
     * Em porta não-implícita, exigir STARTTLS: sem isto, um servidor que não ofereça a extensão
     * receberia a senha da caixa em texto claro, e o envio "funcionaria" — falha silenciosa do
     * pior tipo, porque o sintoma aparece meses depois.
     */
    requireTLS: !seguro,
    auth: ENV.smtpUser ? { user: ENV.smtpUser, pass: ENV.smtpPass } : undefined,
    /* Um SMTP fora do ar não pode segurar a requisição de cadastro até o timeout do proxy. */
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transporte;
}

/**
 * Envia um e-mail. Lança `Error` se o SMTP não estiver configurado ou recusar a mensagem.
 */
export async function enviarEmail(email: Email): Promise<void> {
  if (!emailConfigurado()) {
    throw new Error(
      "SMTP não configurado (defina SMTP_HOST e SMTP_FROM).",
    );
  }

  await obterTransporte().sendMail({
    from: { name: ENV.smtpFromNome, address: ENV.smtpFrom },
    to: email.para,
    subject: email.assunto,
    /* `cid` + `contentDisposition: inline` = a imagem aparece no corpo, não como anexo na lista. */
    attachments: email.imagens?.map((img) => ({
      cid: img.cid,
      filename: img.nomeArquivo,
      content: Buffer.from(img.base64, "base64"),
      contentType: img.tipo,
      contentDisposition: "inline" as const,
    })),
    text: email.texto,
    html: email.html,
  });
}
