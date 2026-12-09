/**
 * Monta as mensagens de e-mail a partir da personalização salva em Administração.
 *
 * Divisão de trabalho: o HTML é montado por `montarMensagem` em `shared/emailTemplates.ts` — a
 * MESMA função que desenha a prévia na tela —, e aqui só se resolve o que é do servidor: ler a
 * configuração do banco e embutir a marca como anexo `cid:`.
 */

import {
  LOGO_EMAIL_BRANCO,
  LOGO_EMAIL_COLORIDO,
} from "./assets/logosEmail";
import type { Email, ImagemEmbutida } from "./email";
import { getPersonalizacaoEmail } from "./db/emailTemplate";
import {
  MODELO_PRIMEIRO_ACESSO_CLIENTE,
  MODELO_RECUPERACAO_SENHA,
  MODELO_RECUPERACAO_SENHA_CLIENTE,
  MODELO_SENHA_ALTERADA,
  MODELO_SENHA_ALTERADA_CLIENTE,
  MODELO_VERIFICACAO_CADASTRO,
  type ConfigEmail,
  type ModeloEmail,
  type ValoresVariaveis,
  acharModelo,
  ehFundoEscuro,
  montarMensagem,
} from "../shared/emailTemplates";
import { VALIDADE_MIN } from "../shared/cadastroVerificacao";
import { VALIDADE_MIN as VALIDADE_SENHA_MIN } from "../shared/recuperacaoSenha";

/** Identificador da marca dentro da mensagem. */
const CID_LOGO = "marca-opendesk";

/**
 * Escolhe a assinatura pela luminância do cabeçalho — decisão do sistema, não do administrador.
 * A colorida some num fundo escuro e a branca some num claro; deixar essa escolha para a pessoa
 * seria oferecer uma forma silenciosa de apagar a marca do e-mail.
 */
function marcaPara(cfg: ConfigEmail, logoPersonalizado: string | null): ImagemEmbutida | null {
  if (!cfg.mostrarLogo) return null;

  if (logoPersonalizado) {
    /* `[\s\S]` no lugar da flag `s`, que o alvo de compilação do projeto não aceita. */
    const m = logoPersonalizado.match(/^data:([^;]+);base64,([\s\S]+)$/);
    if (!m) return null;
    const extensao = m[1].split("/")[1]?.replace("+xml", "") ?? "png";
    return { cid: CID_LOGO, base64: m[2], tipo: m[1], nomeArquivo: `marca.${extensao}` };
  }

  return {
    cid: CID_LOGO,
    base64: ehFundoEscuro(cfg.corCabecalho) ? LOGO_EMAIL_BRANCO : LOGO_EMAIL_COLORIDO,
    tipo: "image/png",
    nomeArquivo: "marca.png",
  };
}

/**
 * Monta a partir de uma configuração JÁ EM MÃOS — não toca no banco.
 *
 * É o que permite ao "enviar teste" da tela experimentar o que está sendo editado **sem salvar**.
 * Botão de teste que grava para poder testar tira do administrador justamente a chance de decidir
 * se vale a pena guardar.
 */
export function montarComConfig(
  modelo: ModeloEmail,
  config: ConfigEmail,
  logoDataUri: string | null,
  para: string,
  valores: ValoresVariaveis,
): Email {
  const marca = marcaPara(config, logoDataUri);
  const { assunto, texto, html } = montarMensagem(config, valores, modelo.destaque, {
    logoSrc: marca ? `cid:${marca.cid}` : undefined,
  });
  return { para, assunto, texto, html, imagens: marca ? [marca] : undefined };
}

/** Monta um e-mail de um modelo, lendo a personalização salva. */
async function montarDoModelo(
  modeloId: string,
  para: string,
  valores: ValoresVariaveis,
): Promise<Email> {
  const modelo = acharModelo(modeloId);
  if (!modelo) throw new Error(`Modelo de e-mail desconhecido: ${modeloId}`);
  const { config, logoDataUri } = await getPersonalizacaoEmail(modeloId);
  return montarComConfig(modelo, config, logoDataUri, para, valores);
}

/**
 * Código de verificação do cadastro.
 *
 * O código vai no **assunto** além do corpo (é o padrão de fábrica, e o administrador pode
 * mudar): em celular a notificação mostra o assunto, e isso poupa abrir o e-mail para copiar seis
 * dígitos.
 *
 * A mensagem diz o que fazer se a pessoa **não** pediu o cadastro. O endereço de destino é
 * escolhido por quem preenche o formulário, então um e-mail destes pode chegar a quem não pediu
 * nada — silenciar sobre isso é que seria estranho.
 */
export async function mensagemCodigoVerificacao(dados: {
  para: string;
  nome: string;
  codigo: string;
}): Promise<Email> {
  return montarDoModelo(MODELO_VERIFICACAO_CADASTRO, dados.para, {
    codigo: dados.codigo,
    nome: primeiroNome(dados.nome),
    validade: String(VALIDADE_MIN),
  });
}

/** Link de redefinição de senha. */
export async function mensagemRecuperacaoSenha(dados: {
  para: string;
  nome: string;
  link: string;
}): Promise<Email> {
  return montarDoModelo(MODELO_RECUPERACAO_SENHA, dados.para, {
    nome: primeiroNome(dados.nome),
    validade: String(VALIDADE_SENHA_MIN),
    link: dados.link,
  });
}

/**
 * Aviso de que a senha foi trocada.
 *
 * Sai SEMPRE, inclusive quando a troca foi legítima e esperada. É o fio-terra do fluxo: quem
 * teve a caixa de e-mail comprometida só descobre se alguém contar, e um aviso que só chegasse em
 * caso suspeito exigiria que o sistema soubesse distinguir — o que ele não sabe.
 */
export async function mensagemSenhaAlterada(dados: {
  para: string;
  nome: string;
}): Promise<Email> {
  return montarDoModelo(MODELO_SENHA_ALTERADA, dados.para, { nome: primeiroNome(dados.nome) });
}

/* ─── Portal do Cliente ──────────────────────────────────────────────────── */

/**
 * Código do primeiro acesso, para o e-mail DO CADASTRO da loja. A saudação leva o nome da loja
 * inteiro (não `primeiroNome`, que transformaria "Farmácia São José" em "Farmácia"): ainda não se
 * sabe o nome da pessoa.
 */
export async function mensagemPrimeiroAcessoCliente(dados: {
  para: string;
  loja: string;
  codigo: string;
}): Promise<Email> {
  return montarDoModelo(MODELO_PRIMEIRO_ACESSO_CLIENTE, dados.para, {
    codigo: dados.codigo,
    nome: dados.loja,
    validade: String(VALIDADE_MIN),
  });
}

export async function mensagemRecuperacaoSenhaCliente(dados: {
  para: string;
  nome: string;
  link: string;
}): Promise<Email> {
  return montarDoModelo(MODELO_RECUPERACAO_SENHA_CLIENTE, dados.para, {
    nome: primeiroNome(dados.nome),
    validade: String(VALIDADE_SENHA_MIN),
    link: dados.link,
  });
}

export async function mensagemSenhaAlteradaCliente(dados: {
  para: string;
  nome: string;
}): Promise<Email> {
  return montarDoModelo(MODELO_SENHA_ALTERADA_CLIENTE, dados.para, { nome: primeiroNome(dados.nome) });
}

function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] || "olá";
}

