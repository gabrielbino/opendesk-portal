/**
 * Contato do PORTAL DO CLIENTE pelo WhatsApp da OpenDesk (nov/2026).
 *
 * Onde a tela mandava o cliente procurar alguém ("Fale com seu representante", "Fale com o
 * financeiro"), ela oferece um link `wa.me` que abre a conversa com uma mensagem PRONTA, dizendo o
 * contexto (qual tela, qual CNPJ, qual título). O cliente pode editar antes de enviar.
 *
 * Regras que não podem voltar atrás (travas em server/portalClienteContato.test.ts):
 *
 * - **Um número só**, em Administração → Parâmetros (`PORTAL_CLIENTE_WHATSAPP`). Vazio ou inválido,
 *   a tela volta ao texto de antes (`semLink`) — nunca um link quebrado.
 * - **A mensagem só leva o que o cliente digitou ou está vendo.** Nunca o e-mail (nem o digitado,
 *   nem o do cadastro) e nada que o servidor saiba e não tenha mostrado: a tela de código responde de
 *   forma NEUTRA de propósito (não revela quem é cliente), e a mensagem não pode desfazer isso. Por
 *   isso o contexto não tem campo de e-mail — o CNPJ basta para quem atende achar o cadastro.
 *
 * Entra no bundle do cliente: só regra pura aqui.
 */

import { formatarCnpj } from "./cnpj";
import { formatarDataBr, type DiaIso } from "./datas";

/** Chave em `sys_parametros` (módulo "portal_cliente"). Vazio = sem link, volta ao texto. */
export const CHAVE_WHATSAPP_CLIENTE = "PORTAL_CLIENTE_WHATSAPP";

/** Texto do link, igual em toda tela. */
export const ROTULO_LINK_WHATSAPP = "Fale com a gente pelo WhatsApp";

/**
 * O número do parâmetro no formato do `wa.me` (`55` + DDD + número, só dígitos), ou `null` se não
 * for um telefone brasileiro. Aceita como o admin digitar: `(48) 99999-9999`, `+55 48 9999-9999`,
 * `048…`. Fixo (8 dígitos) vale — WhatsApp Business pode estar num fixo; celular tem 9 dígitos
 * começando por 9.
 */
export function numeroWhatsApp(valor: string | null | undefined): string | null {
  const d = (valor ?? "").replace(/\D/g, "").replace(/^0+/, "");
  /*
    Só tira o 55 quando sobra um número nacional inteiro: o DDD 55 (RS) existe, e "55 9…" com 11
    dígitos é celular de Santa Maria, não código do país.
  */
  const nacional = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
  if (!/^[1-9][1-9]\d{8,9}$/.test(nacional)) return null;
  if (nacional.length === 11 && nacional[2] !== "9") return null;
  return `55${nacional}`;
}

// ─── Motivos de contato ──────────────────────────────────────────────────────

export type MotivoContato =
  | "codigo-nao-recebido"
  | "cliente-inativo"
  | "nao-e-pagador"
  | "boleto-indisponivel"
  | "nota-antiga";

/**
 * O que a tela sabe na hora do clique. ⚠️ **Sem e-mail, de propósito** (ver o cabeçalho): campo
 * novo aqui é dado que vai para fora do portal, então só entra o que o cliente já está vendo.
 */
export type ContextoContato = {
  /** CNPJ digitado (primeiro acesso) ou da loja em foco. */
  cnpj?: string | null;
  loja?: string | null;
  titulo?: string | null;
  notaFiscal?: string | null;
  vencimento?: DiaIso | null;
};

type DefinicaoContato = {
  /** Abertura da mensagem pronta. */
  mensagem: string;
  /** O que a tela diz quando não há número configurado — a orientação de antes. */
  semLink: string;
};

/** Registro único: motivo novo = 1 entrada aqui + o `<ContatoWhatsApp motivo=…>` na tela. */
export const CONTATO_CLIENTE: Record<MotivoContato, DefinicaoContato> = {
  "codigo-nao-recebido": {
    mensagem: "Olá! Estou fazendo o primeiro acesso ao Portal do Cliente e não recebi o código no e-mail.",
    semLink: "Fale com seu representante.",
  },
  "cliente-inativo": {
    mensagem: "Olá! O Portal do Cliente diz que este cliente não aparece mais como ativo no cadastro.",
    semLink: "Fale com seu representante.",
  },
  "nao-e-pagador": {
    mensagem: "Olá! O Portal do Cliente diz que este CNPJ não é mais o cliente pagador das lojas.",
    semLink: "Fale com seu representante.",
  },
  "boleto-indisponivel": {
    mensagem: "Olá! No Portal do Cliente, o boleto deste título ainda não está disponível. Como faço para pagar?",
    semLink: "Fale com o financeiro para saber como pagar.",
  },
  "nota-antiga": {
    mensagem: "Olá! Preciso de uma nota fiscal mais antiga, que não aparece no Portal do Cliente.",
    semLink: "Fale com o financeiro.",
  },
};

/**
 * A mensagem pronta: a abertura do motivo + uma linha por dado do contexto que existir. Lê só os
 * campos conhecidos — qualquer outra propriedade que chegue no objeto é ignorada.
 */
export function mensagemDeContato(motivo: MotivoContato, contexto: ContextoContato = {}): string {
  const linhas = [CONTATO_CLIENTE[motivo].mensagem, ""];
  const cnpj = (contexto.cnpj ?? "").replace(/\D/g, "");
  const loja = (contexto.loja ?? "").trim();
  if (loja) linhas.push(`Loja: ${loja}`);
  if (cnpj.length === 14) {
    const rotulo = motivo === "codigo-nao-recebido" ? "CNPJ do cliente pagador" : "CNPJ";
    linhas.push(`${rotulo}: ${formatarCnpj(cnpj)}`);
  }
  if (contexto.titulo?.trim()) linhas.push(`Título: ${contexto.titulo.trim()}`);
  if (contexto.notaFiscal?.trim()) linhas.push(`Nota fiscal: ${contexto.notaFiscal.trim()}`);
  if (contexto.vencimento) linhas.push(`Vencimento: ${formatarDataBr(contexto.vencimento)}`);
  /* Sem nenhum dado, a linha em branco sobraria no fim. */
  if (linhas.length === 2) linhas.pop();
  return linhas.join("\n");
}

/** Link oficial do WhatsApp: abre o app no celular e o WhatsApp Web no computador. */
export function linkWhatsApp(numero: string, texto: string): string {
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}
