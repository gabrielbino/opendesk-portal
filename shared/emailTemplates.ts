/**
 * MODELOS DE E-MAIL — registro único, regras de validação e a MONTAGEM do HTML.
 *
 * Mora em `shared/` por um motivo decisivo: a **prévia da tela e o e-mail enviado saem da mesma
 * função**. Se o servidor montasse o HTML por um caminho e a tela desenhasse por outro, a prévia
 * viraria uma promessa que ninguém verifica — o administrador aprovaria uma coisa e o usuário
 * receberia outra.
 *
 * Modelo novo (recuperação de senha, boas-vindas…) = **uma entrada em `MODELOS_EMAIL`**. A tela,
 * a validação e a persistência vêm de graça, no mesmo espírito do `DIMENSOES_FILTRO` e do
 * `ITEM_COLUNAS`.
 *
 * **E-mail não é página web.** O Outlook renderiza com o motor do **Word**: não há flexbox, grid
 * nem `<style>` externo confiável. Por isso o HTML daqui é feito de **tabelas com CSS inline**, que
 * é o subconjunto que sobrevive em todo cliente. Não "modernize" isto para divs.
 */

import { VALIDADE_MIN } from "./cadastroVerificacao";
import { VALIDADE_MIN as VALIDADE_SENHA_MIN } from "./recuperacaoSenha";

// ─── Variáveis ───────────────────────────────────────────────────────────────

/**
 * O que o texto do administrador pode interpolar. O `exemplo` alimenta a prévia — prévia com
 * `{{codigo}}` cru na tela não deixa ninguém avaliar o resultado.
 */
export const VARIAVEIS_EMAIL = {
  codigo: { rotulo: "Código de verificação", exemplo: "342528" },
  nome: { rotulo: "Primeiro nome de quem recebe", exemplo: "Fulano" },
  validade: { rotulo: "Validade, em minutos", exemplo: String(VALIDADE_MIN) },
  link: { rotulo: "Endereço do botão", exemplo: "https://portal.exemplo.com.br/redefinir-senha?t=…" },
} as const;

export type VariavelEmail = keyof typeof VARIAVEIS_EMAIL;

export type ValoresVariaveis = Partial<Record<VariavelEmail, string>>;

const PADRAO_VARIAVEL = /\{\{\s*([a-zA-Z_]+)\s*\}\}/g;

/**
 * Todas as variáveis citadas num texto, na ordem em que aparecem (sem repetir).
 *
 * `Array.from` nos dois pontos, e não spread: o alvo de compilação do projeto não itera
 * `matchAll` nem `Set` sem `downlevelIteration`.
 */
export function variaveisCitadas(texto: string): string[] {
  const achadas = new Set<string>();
  for (const achado of Array.from(texto.matchAll(PADRAO_VARIAVEL))) achadas.add(achado[1]);
  return Array.from(achadas);
}

/** Troca `{{variavel}}` pelos valores. O que não tiver valor vira string vazia. */
export function aplicarVariaveis(texto: string, valores: ValoresVariaveis): string {
  return texto.replace(PADRAO_VARIAVEL, (_, nome: string) => {
    const v = valores[nome as VariavelEmail];
    return v === undefined ? "" : v;
  });
}

// ─── Configuração editável ───────────────────────────────────────────────────

/**
 * O bloco de destaque do e-mail — o que cada modelo põe no meio da mensagem.
 *
 * Registro, e não um `if` no montador: o e-mail de recuperação precisa de **botão**, o de
 * cadastro de **caixa com o código**, e o de senha alterada de **nada** (é só aviso). Com a escolha
 * declarada no modelo, um modelo novo diz o que quer sem tocar no renderizador.
 */
export type DestaqueEmail = "codigo" | "botao" | "nenhum";

export type ConfigEmail = {
  assunto: string;
  corCabecalho: string;
  mostrarLogo: boolean;
  titulo: string;
  saudacao: string;
  instrucao: string;
  rotuloBotao: string;
  validade: string;
  aviso: string;
  rodape: string;
};

export type CampoEmail = {
  chave: keyof ConfigEmail;
  rotulo: string;
  tipo: "texto" | "paragrafo" | "cor" | "booleano";
  ajuda?: string;
  /** Campo de texto que não pode ficar vazio. */
  obrigatorio?: boolean;
  /** Só aparece (e só é cobrado) nos modelos com este destaque. */
  apenasQuandoDestaque?: DestaqueEmail;
};

/** Os campos que fazem sentido para um modelo — a tela e a validação usam a mesma lista. */
export function camposDoModelo(destaque: DestaqueEmail): readonly CampoEmail[] {
  return CAMPOS_EMAIL.filter(
    (c) => !c.apenasQuandoDestaque || c.apenasQuandoDestaque === destaque,
  );
}

/**
 * Os campos da tela saem daqui — campo novo é **uma linha**, não um bloco de JSX copiado.
 * (Mesma escolha do `CAMPOS_FICHA` do Mapa de Inventário.)
 */
export const CAMPOS_EMAIL: readonly CampoEmail[] = [
  {
    chave: "assunto",
    rotulo: "Assunto",
    tipo: "texto",
    obrigatorio: true,
    ajuda: "Aparece na notificação do celular — o código aqui poupa abrir a mensagem.",
  },
  {
    chave: "corCabecalho",
    rotulo: "Cor do cabeçalho",
    tipo: "cor",
    ajuda: "A assinatura da marca (clara ou escura) é escolhida sozinha pela cor.",
  },
  { chave: "mostrarLogo", rotulo: "Mostrar a marca no cabeçalho", tipo: "booleano" },
  {
    chave: "titulo",
    rotulo: "Título do cabeçalho",
    tipo: "texto",
    obrigatorio: true,
    ajuda: "Usado no lugar da marca quando ela está desligada.",
  },
  { chave: "saudacao", rotulo: "Saudação", tipo: "texto", obrigatorio: true },
  { chave: "instrucao", rotulo: "Texto do corpo", tipo: "paragrafo", obrigatorio: true },
  {
    chave: "rotuloBotao",
    rotulo: "Texto do botão",
    tipo: "texto",
    obrigatorio: true,
    apenasQuandoDestaque: "botao",
    ajuda: "O endereço do botão é montado pelo sistema — não precisa escrever a variável.",
  },
  { chave: "validade", rotulo: "Texto abaixo do destaque", tipo: "paragrafo" },
  { chave: "aviso", rotulo: "Aviso de não solicitado", tipo: "paragrafo" },
  { chave: "rodape", rotulo: "Rodapé", tipo: "texto" },
];

// ─── Registro dos modelos ────────────────────────────────────────────────────

export type ModeloEmail = {
  id: string;
  nome: string;
  descricao: string;
  /** O que vai no bloco do meio da mensagem. */
  destaque: DestaqueEmail;
  /** Variáveis que este modelo sabe preencher. */
  variaveis: readonly VariavelEmail[];
  /**
   * Exemplos que substituem os de `VARIAVEIS_EMAIL` na prévia e no envio de teste.
   *
   * Existe porque o mesmo nome de variável é alimentado por constantes DIFERENTES conforme o
   * modelo: `validade` vem de `cadastroVerificacao` num e de `recuperacaoSenha` no outro. Hoje as
   * duas valem 5 minutos, então o exemplo coincide — mas o dia em que uma mudar sozinha, a prévia
   * acompanha. Sem esta amarração ela mostraria o número do outro fluxo, e **prévia que mente é
   * pior que prévia nenhuma**: o administrador aprova o texto errado achando que conferiu.
   */
  exemplos?: Partial<Record<VariavelEmail, string>>;
  /**
   * Variáveis SEM AS QUAIS a mensagem não cumpre sua função. Salvar sem elas é recusado.
   *
   * `link` e `codigo` NÃO entram aqui mesmo sendo essenciais: eles não são escritos no texto
   * pelo administrador — quem os coloca é o destaque, montado pelo sistema. Cobrá-los no corpo
   * faria a tela recusar um modelo perfeitamente válido.
   */
  obrigatorias: readonly VariavelEmail[];
  padrao: ConfigEmail;
};

export const MODELO_VERIFICACAO_CADASTRO = "verificacao_cadastro";
export const MODELO_RECUPERACAO_SENHA = "recuperacao_senha";
export const MODELO_SENHA_ALTERADA = "senha_alterada";
/*
  Os três do PORTAL DO CLIENTE (out/2026) são modelos próprios, e não os de cima reaproveitados: os
  internos falam com colaborador ("procure o suporte", "Portal OPENDESK"), e quem recebe estes é a
  farmácia — o caminho de ajuda dela é o representante. Separados, o administrador edita um sem
  mexer no texto do outro.
*/
export const MODELO_PRIMEIRO_ACESSO_CLIENTE = "primeiro_acesso_cliente";
export const MODELO_RECUPERACAO_SENHA_CLIENTE = "recuperacao_senha_cliente";
export const MODELO_SENHA_ALTERADA_CLIENTE = "senha_alterada_cliente";

export const MODELOS_EMAIL: readonly ModeloEmail[] = [
  {
    id: MODELO_VERIFICACAO_CADASTRO,
    nome: "Verificação de cadastro",
    descricao:
      "Enviado quando alguém pede uma conta no portal. Leva o código que conclui o cadastro.",
    destaque: "codigo",
    variaveis: ["codigo", "nome", "validade"],
    /* Sem o código a mensagem não serve para nada — ver `validarConfig`. */
    obrigatorias: ["codigo"],
    padrao: {
      assunto: "{{codigo}} é o seu código de cadastro — Portal OPENDESK",
      corCabecalho: "#0b2545",
      mostrarLogo: true,
      titulo: "Portal OPENDESK",
      saudacao: "Olá, {{nome}}.",
      instrucao: "Use o código abaixo para concluir seu cadastro:",
      rotuloBotao: "",
      validade: "O código vale por {{validade}} minutos.",
      aviso: "Se você não solicitou este cadastro, ignore esta mensagem — nenhuma conta foi criada.",
      rodape: "Mensagem automática — não responda este e-mail.",
    },
  },
  {
    id: MODELO_RECUPERACAO_SENHA,
    nome: "Recuperação de senha",
    descricao: "Enviado quando alguém pede para redefinir a senha. Leva o link de redefinição.",
    destaque: "botao",
    variaveis: ["nome", "validade", "link"],
    obrigatorias: [],
    /* A validade DESTE modelo são 15 minutos, não os 5 do código de cadastro. */
    exemplos: { validade: String(VALIDADE_SENHA_MIN) },
    padrao: {
      assunto: "Redefinição de senha — Portal OPENDESK",
      corCabecalho: "#0b2545",
      mostrarLogo: true,
      titulo: "Portal OPENDESK",
      saudacao: "Olá, {{nome}}.",
      instrucao:
        "Recebemos um pedido para redefinir a sua senha de acesso ao portal. Clique no botão abaixo para escolher uma nova:",
      rotuloBotao: "Redefinir minha senha",
      validade: "O link vale por {{validade}} minutos e só pode ser usado uma vez.",
      aviso:
        "Se você não pediu isso, ignore esta mensagem — sua senha continua a mesma e nada foi alterado.",
      rodape: "Mensagem automática — não responda este e-mail.",
    },
  },
  {
    /*
      O aviso depois da troca é o fio-terra do fluxo: quem teve a caixa de e-mail comprometida só
      descobre se alguém contar. Por isso ele sai SEMPRE, inclusive quando a troca foi legítima.
    */
    id: MODELO_SENHA_ALTERADA,
    nome: "Aviso de senha alterada",
    descricao: "Enviado depois de uma redefinição concluída, para a pessoa saber que aconteceu.",
    destaque: "nenhum",
    variaveis: ["nome"],
    obrigatorias: [],
    padrao: {
      assunto: "Sua senha do Portal OPENDESK foi alterada",
      corCabecalho: "#0b2545",
      mostrarLogo: true,
      titulo: "Portal OPENDESK",
      saudacao: "Olá, {{nome}}.",
      instrucao:
        "A senha da sua conta no portal acabou de ser alterada, e as sessões abertas foram encerradas.",
      rotuloBotao: "",
      validade: "",
      aviso:
        "Se não foi você, procure o suporte imediatamente — alguém pode ter acesso ao seu e-mail.",
      rodape: "Mensagem automática — não responda este e-mail.",
    },
  },
  {
    /*
      O destino é o e-mail DO CADASTRO da loja no ERP, nunca o que foi digitado — por isso a
      saudação usa o nome da loja: ainda não se sabe o nome da pessoa.
    */
    id: MODELO_PRIMEIRO_ACESSO_CLIENTE,
    nome: "Portal do Cliente — primeiro acesso",
    descricao:
      "Enviado ao e-mail do cadastro da loja quando alguém pede o primeiro acesso ao portal do cliente. Leva o código.",
    destaque: "codigo",
    variaveis: ["codigo", "nome", "validade"],
    obrigatorias: ["codigo"],
    exemplos: { nome: "Farmácia São José" },
    padrao: {
      assunto: "{{codigo}} é o seu código de acesso — Portal do Cliente OPENDESK",
      corCabecalho: "#0b2545",
      mostrarLogo: true,
      titulo: "Portal do Cliente OPENDESK",
      saudacao: "Olá, {{nome}}.",
      instrucao: "Use o código abaixo para concluir o acesso ao Portal do Cliente:",
      rotuloBotao: "",
      validade: "O código vale por {{validade}} minutos.",
      aviso:
        "Se ninguém da sua loja pediu este acesso, ignore esta mensagem — nada foi liberado. Em caso de dúvida, fale com seu representante.",
      rodape: "Mensagem automática — não responda este e-mail.",
    },
  },
  {
    id: MODELO_RECUPERACAO_SENHA_CLIENTE,
    nome: "Portal do Cliente — recuperação de senha",
    descricao:
      "Enviado quando um cliente pede para criar uma nova senha do portal do cliente. Leva o link.",
    destaque: "botao",
    variaveis: ["nome", "validade", "link"],
    obrigatorias: [],
    exemplos: { validade: String(VALIDADE_SENHA_MIN) },
    padrao: {
      assunto: "Nova senha — Portal do Cliente OPENDESK",
      corCabecalho: "#0b2545",
      mostrarLogo: true,
      titulo: "Portal do Cliente OPENDESK",
      saudacao: "Olá, {{nome}}.",
      instrucao:
        "Recebemos um pedido para criar uma nova senha de acesso ao Portal do Cliente. Clique no botão abaixo para escolher a nova senha:",
      rotuloBotao: "Criar nova senha",
      validade: "O link vale por {{validade}} minutos e só pode ser usado uma vez.",
      aviso:
        "Se você não pediu isso, ignore esta mensagem — sua senha continua a mesma e nada foi alterado.",
      rodape: "Mensagem automática — não responda este e-mail.",
    },
  },
  {
    id: MODELO_SENHA_ALTERADA_CLIENTE,
    nome: "Portal do Cliente — senha alterada",
    descricao:
      "Enviado depois que a senha de uma conta do portal do cliente é trocada, para a pessoa saber que aconteceu.",
    destaque: "nenhum",
    variaveis: ["nome"],
    obrigatorias: [],
    padrao: {
      assunto: "Sua senha do Portal do Cliente OPENDESK foi alterada",
      corCabecalho: "#0b2545",
      mostrarLogo: true,
      titulo: "Portal do Cliente OPENDESK",
      saudacao: "Olá, {{nome}}.",
      instrucao:
        "A senha da sua conta no Portal do Cliente acabou de ser alterada, e as sessões abertas em outros aparelhos foram encerradas.",
      rotuloBotao: "",
      validade: "",
      aviso:
        "Se não foi você, fale com seu representante imediatamente — alguém pode ter acesso ao seu e-mail.",
      rodape: "Mensagem automática — não responda este e-mail.",
    },
  },
];

export function acharModelo(id: string): ModeloEmail | undefined {
  return MODELOS_EMAIL.find((m) => m.id === id);
}

/** Valores de exemplo para a prévia — o do modelo vence o genérico. */
export function exemplosDe(modelo: ModeloEmail): ValoresVariaveis {
  return Object.fromEntries(
    modelo.variaveis.map((v) => [v, modelo.exemplos?.[v] ?? VARIAVEIS_EMAIL[v].exemplo]),
  ) as ValoresVariaveis;
}

// ─── Validação ───────────────────────────────────────────────────────────────

export type ErroConfig = { campo: keyof ConfigEmail | "geral"; mensagem: string };

const COR_HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Valida a configuração antes de salvar.
 *
 * As duas primeiras regras existem porque o modo de falhar aqui é **silencioso**:
 *
 * 1. **Variável obrigatória ausente** — um corpo sem `{{codigo}}` produz um e-mail perfeitamente
 * formatado e **inútil**: a pessoa recebe a mensagem, não tem o que digitar, e não há erro em
 * log nenhum. O cadastro simplesmente para de funcionar para todo mundo.
 * 2. **Variável desconhecida** — `{{codgo}}` não quebra nada e é pior do que parece: `aplicarVariaveis`
 * troca QUALQUER `{{…}}` pelo valor, e o valor de uma variável inexistente é vazio. O marcador
 * não sai escrito no e-mail — ele simplesmente **some**, deixando um buraco na frase ("Seu
 * código é ."). Um erro de digitação vira texto mutilado, e ninguém é avisado.
 */
export function validarConfig(modelo: ModeloEmail, cfg: ConfigEmail): ErroConfig[] {
  const erros: ErroConfig[] = [];

  /* Só os campos que este modelo usa: cobrar "texto do botão" de um modelo sem botão recusaria
     uma configuração perfeitamente válida. */
  const campos = camposDoModelo(modelo.destaque);

  for (const campo of campos) {
    const valor = cfg[campo.chave];
    if (campo.obrigatorio && typeof valor === "string" && valor.trim() === "") {
      erros.push({ campo: campo.chave, mensagem: `${campo.rotulo} não pode ficar em branco.` });
    }
    if (campo.tipo === "cor" && typeof valor === "string" && !COR_HEX.test(valor)) {
      erros.push({ campo: campo.chave, mensagem: "Informe uma cor no formato #RRGGBB." });
    }
  }

  const textoInteiro = textosDe(cfg, campos).join("\n");
  const citadas = variaveisCitadas(textoInteiro);

  for (const nome of citadas) {
    if (!(modelo.variaveis as readonly string[]).includes(nome)) {
      erros.push({
        campo: "geral",
        mensagem: `A variável {{${nome}}} não existe neste modelo e sairia escrita no e-mail.`,
      });
    }
  }

  for (const obrigatoria of modelo.obrigatorias) {
    if (!citadas.includes(obrigatoria)) {
      erros.push({
        campo: "geral",
        mensagem: `A variável {{${obrigatoria}}} é obrigatória: sem ela o e-mail sai sem a informação que justifica o envio.`,
      });
    }
  }

  return erros;
}

/** Só os campos de TEXTO (onde variável faz sentido) — cor e booleano ficam de fora. */
function textosDe(cfg: ConfigEmail, campos: readonly CampoEmail[]): string[] {
  return campos
    .filter((c) => c.tipo === "texto" || c.tipo === "paragrafo")
    .map((c) => String(cfg[c.chave] ?? ""));
}

// ─── Cores ───────────────────────────────────────────────────────────────────

/**
 * Luminância relativa (WCAG) da cor. Serve para decidir a assinatura e a cor do texto sobre o
 * cabeçalho — decisão do SISTEMA, não do administrador: marca invisível sobre fundo da mesma cor é
 * defeito que só aparece quando um usuário reclama.
 */
export function luminancia(hex: string): number {
  const m = COR_HEX.test(hex) ? hex.slice(1) : "000000";
  const canal = (i: number) => {
    const c = parseInt(m.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(0) + 0.7152 * canal(2) + 0.0722 * canal(4);
}

export function ehFundoEscuro(hex: string): boolean {
  return luminancia(hex) < 0.5;
}

// ─── Montagem da mensagem ────────────────────────────────────────────────────

export function escaparHtml(texto: string): string {
  return texto.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]!,
  );
}

/**
 * Escapa o TEXTO e depois interpola os valores **já escapados**.
 *
 * A ordem é o que fecha a injeção: `escaparHtml` não toca em `{{` nem `}}`, então o marcador
 * sobrevive ao escape do gabarito e o valor entra escapado por conta própria. Inverter (interpolar
 * e depois escapar tudo) também funcionaria, mas escapar só o gabarito — que é o descuido natural —
 * deixaria passar o **nome digitado por quem se cadastra**, que é entrada de terceiro.
 */
function texto(cfg: string, valores: ValoresVariaveis): string {
  return aplicarVariaveis(
    escaparHtml(cfg),
    Object.fromEntries(
      Object.entries(valores).map(([k, v]) => [k, escaparHtml(String(v))]),
    ) as ValoresVariaveis,
  );
}

export type OpcoesRender = {
  /**
   * De onde a marca é carregada. O servidor passa `cid:...` (imagem embutida na mensagem, que o
   * Outlook mostra sem pedir "baixar imagens"); a tela passa o caminho público do SVG, que o
   * navegador renderiza bem. É a única diferença entre prévia e envio.
   */
  logoSrc?: string;
};

export type MensagemMontada = { assunto: string; texto: string; html: string };

/** Largura da marca no e-mail, em pixels CSS. */
export const LARGURA_LOGO = 190;

/** Altura do botão, em px. Fixa porque o VML do Outlook não sabe crescer com o conteúdo. */
const ALTURA_BOTAO = 50;

/**
 * Largura ESTIMADA do botão a partir do rótulo.
 *
 * Estimativa, e não há alternativa: o `v:roundrect` do Outlook exige largura em pixel e **não
 * acompanha o texto**. Como o rótulo é editável pelo administrador, o número sai de uma conta —
 * ~9,2px por caractere em Arial bold 16px, mais 72px de respiro — com piso e teto para o botão não
 * ficar nem apertado nem absurdo. Erra para mais de propósito: sobra folga é feio, falta corta
 * a palavra.
 *
 * Vale só para o Outlook. Nos demais clientes o botão é a célula com padding, que cresce sozinha.
 */
export function larguraBotao(rotulo: string): number {
  return Math.round(Math.min(420, Math.max(200, rotulo.trim().length * 9.2 + 72)));
}

/**
 * O botão, em duas versões mutuamente exclusivas por comentário condicional.
 *
 * **Por que VML.** O Outlook desktop renderiza com o motor do Word, que ignora `border-radius` —
 * o botão saía quadrado enquanto a prévia mostrava cantos arredondados. A única forma de ter canto
 * redondo lá é desenhar um `v:roundrect`, que é a linguagem de vetor do Office.
 *
 * O `<!--[if !mso]><!-->` é proposital e parece errado: ele ABRE um comentário que só o Outlook
 * enxerga como comentário. Todo o resto do mundo (e a prévia no navegador) lê o conteúdo
 * normalmente e ignora o VML, que para eles é um comentário comum. É assim que as duas versões
 * convivem sem uma aparecer duas vezes.
 */
function botaoHtml(href: string, rotulo: string, cor: string): string {
  const largura = larguraBotao(rotulo);
  const fonte = "font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;";

  return `<!--[if mso]>
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:${ALTURA_BOTAO}px;v-text-anchor:middle;width:${largura}px;" arcsize="16%" stroke="f" fillcolor="${cor}">
<w:anchorlock/>
<center style="color:#ffffff;${fonte}">${rotulo}</center>
</v:roundrect>
<![endif]-->
<!--[if !mso]><!-->
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
<tr><td align="center" bgcolor="${cor}" style="border-radius:8px;padding:15px 36px;mso-padding-alt:15px 36px;">
<a href="${href}" style="display:inline-block;${fonte}line-height:20px;color:#ffffff;text-decoration:none;white-space:nowrap;">${rotulo}</a>
</td></tr>
</table>
<!--<![endif]-->`;
}

/**
 * Monta assunto, corpo em texto puro e corpo em HTML.
 *
 * O texto puro **vai sempre**: cliente que bloqueia HTML, leitor de tela e pré-visualização de
 * notificação leem dele. Um e-mail de código só-HTML é ilegível justamente para quem mais precisa.
 */
export function montarMensagem(
  cfg: ConfigEmail,
  valores: ValoresVariaveis,
  destaque: DestaqueEmail,
  opcoes: OpcoesRender = {},
): MensagemMontada {
  const puro = (s: string) => aplicarVariaveis(s, valores);

  /*
     Só http(s) vira botão. O endereço hoje é montado pelo servidor a partir do `PUBLIC_BASE_URL`,
    então não há entrada de terceiro aqui — mas um `href` aceita `javascript:` e `data:`, e a
    garantia tem de morar em quem escreve o atributo, não na suposição sobre quem passou o valor.
  */
  const link = valores.link ?? "";
  const linkSeguro = /^https?:\/\//i.test(link) ? link : "";

  /* No texto puro não há botão: o endereço vai escrito, senão a versão sem HTML fica sem saída. */
  const destaqueTexto =
    destaque === "codigo" ? (valores.codigo ?? "") : destaque === "botao" ? linkSeguro : "";

  const corpoTexto = [
    puro(cfg.saudacao),
    "",
    puro(cfg.instrucao),
    "",
    destaqueTexto,
    "",
    puro(cfg.validade),
    "",
    puro(cfg.aviso),
    "",
    `— ${puro(cfg.titulo)}`,
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const escuro = ehFundoEscuro(cfg.corCabecalho);
  const corTexto = escuro ? "#ffffff" : "#0f172a";
  const alturaLogo = Math.round(LARGURA_LOGO / 4.369);

  const cabecalho =
    cfg.mostrarLogo && opcoes.logoSrc
      ? `<img src="${escaparHtml(opcoes.logoSrc)}" width="${LARGURA_LOGO}" height="${alturaLogo}" alt="${escaparHtml(cfg.titulo)}" style="display:block;border:0;outline:none;text-decoration:none;width:${LARGURA_LOGO}px;height:${alturaLogo}px;" />`
      : `<span style="color:${corTexto};font-size:17px;font-weight:bold;letter-spacing:.5px;">${escaparHtml(cfg.titulo)}</span>`;

  const linha = (conteudo: string, estilo = "") =>
    `<tr><td style="padding:0 24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#0f172a;${estilo}">${conteudo}</td></tr>`;

  /*
    O bloco do meio, escolhido pelo modelo. O botão é uma TABELA com `bgcolor`, não um `<a>` com
    `background` no CSS: o Outlook ignora fundo em link e desenharia texto azul sublinhado solto.
  */
  const blocoDestaque =
    destaque === "codigo"
      ? `<tr><td style="padding:0 24px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
<tr><td align="center" style="padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:32px;font-weight:bold;letter-spacing:8px;color:${cfg.corCabecalho};">${escaparHtml(valores.codigo ?? "")}</td></tr>
</table>
</td></tr>`
      : destaque === "botao" && linkSeguro
        ? `<tr><td align="center" style="padding:8px 24px 24px;">
${botaoHtml(escaparHtml(linkSeguro), escaparHtml(puro(cfg.rotuloBotao)), cfg.corCabecalho)}
</td></tr>
${linha(`<span style="font-size:12px;color:#64748b;">Se o botão não funcionar, copie e cole este endereço no navegador:<br /><span style="word-break:break-all;">${escaparHtml(linkSeguro)}</span></span>`)}`
        : "";

  /*
    Tabelas + CSS inline: é o que o motor do Word (Outlook) entende. Ver o aviso no topo.

     **O CARD fica com canto reto no Outlook, e é de propósito** (testado e revertido em
    set/2026). Arredondá-lo exigiria um `v:roundrect` branco em volta de tudo — e a faixa colorida
    do cabeçalho, encostada na borda, desenharia os próprios cantos quadrados por cima dele. A
    única saída seria AFASTAR a faixa da borda, mudando o desenho em todos os clientes para ganhar
    um raio em um só. O botão é caso diferente e foi feito: é uma forma única e autocontida.
  */
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escaparHtml(texto(cfg.assunto, valores))}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f5f9;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0" style="width:480px;max-width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
<tr><td style="background:${cfg.corCabecalho};padding:20px 24px;">${cabecalho}</td></tr>
<tr><td style="height:24px;line-height:24px;font-size:0;">&nbsp;</td></tr>
${linha(texto(cfg.saudacao, valores))}
${linha(texto(cfg.instrucao, valores))}
${blocoDestaque}
${cfg.validade.trim() ? linha(texto(cfg.validade, valores), "font-size:13px;color:#475569;") : ""}
${cfg.aviso.trim() ? linha(texto(cfg.aviso, valores), "font-size:13px;color:#475569;") : ""}
${
  cfg.rodape.trim()
    ? `<tr><td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#64748b;">${texto(cfg.rodape, valores)}</td></tr>`
    : ""
}
</table>
</td></tr>
</table>
</body>
</html>`;

  /* O assunto é cabeçalho de texto puro: escapar HTML ali produziria "&amp;" visível na caixa. */
  return { assunto: puro(cfg.assunto).trim(), texto: corpoTexto, html };
}
