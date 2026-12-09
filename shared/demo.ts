/**
 * Modo DEMONSTRAÇÃO (`DEMO_MODE=true`): a instância pública do portfólio.
 *
 * As contas abaixo vêm do seed (`scripts/bootstrap/demo.sql` e `services/demo-erp/modulos/
 * portal_cliente.portal.sql`) e são mostradas na tela de login para quem visita a demo. Como a senha
 * é pública, o servidor impede essas contas de mudar senha, nome ou foto — senão o primeiro visitante
 * trancaria os seguintes até o reset diário da base.
 */
export interface ContaDemo {
  rotulo: string;
  email: string;
  senha: string;
}

export const CONTA_DEMO_PORTAL: ContaDemo = {
  rotulo: "Visitante (somente leitura)",
  email: "demo@opendesk.local",
  senha: "demo123",
};

export const CONTA_DEMO_CLIENTE: ContaDemo = {
  rotulo: "Farmácia cliente",
  email: "cliente@opendesk.local",
  senha: "cliente123",
};

const EMAILS_DEMO = new Set([CONTA_DEMO_PORTAL.email, CONTA_DEMO_CLIENTE.email]);

/** A conta é uma das contas públicas da demonstração? (compara sem caixa e sem espaços). */
export function ehContaDemo(email: string | null | undefined): boolean {
  return !!email && EMAILS_DEMO.has(email.trim().toLowerCase());
}

export const MENSAGEM_CONTA_DEMO =
  "Esta é a conta pública de demonstração: senha, nome e foto não podem ser alterados.";
