/**
 * Camada de WhatsApp do bot, sobre a `@wppconnect-team/wppconnect`.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Por que esta biblioteca: em 24/09/2026 a `whatsapp-web.js` (parada em 1.34.7 desde
 * abril) deixou de entregar. O WhatsApp migrou as contas para **LID** e, medido na VM,
 * endereçar por telefone passou a ser recusado ("No LID for user"), endereçar por LID
 * não chegava sem dar erro, e a listagem de grupos já estava quebrada desde 31/07. A
 * wppconnect lista os grupos e resolve o LID do contato na mesma VM e na mesma conta.
 * A antiga saiu do projeto em 25/09/2026, depois de a nova estar provada em produção.
 *
 * O arquivo continua sendo a ÚNICA porta do bot para o WhatsApp: se um dia a biblioteca
 * precisar ser trocada de novo, a troca acontece aqui e o resto do bot não muda.
 *
 *   iniciar()                      conecta (o QR sai pelo `onQr`)
 *   listarGrupos()                 nomes dos grupos da conta
 *   enviarImagem(destino, arquivo) devolve o ALVO resolvido (para o log)
 *   logout() / destruir()
 *
 * `destino` é `{ tipo: "grupo" | "contato", identificador, nome }`, como vem do portal.
 */

const path = require("path");
const wppconnect = require("@wppconnect-team/wppconnect");

/** Erro de destino inexistente: o bot não deve reprocessar isso (não é falha passageira). */
class DestinoNaoEncontrado extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "DestinoNaoEncontrado";
    this.naoEncontrado = true;
  }
}

/**
 * Monta o cliente de WhatsApp.
 *
 * `eventos` recebe os momentos que o bot precisa conhecer (`onQr`, `onAutenticado`,
 * `onPronto`, `onDesconectado`) — é o bot que decide o que fazer com eles (publicar QR no
 * portal, agendar, reiniciar limpo), não a biblioteca.
 *
 * `sessionDir` é a pasta onde a sessão (perfil do Chrome) é guardada.
 */
function criarClienteWa({ clientId, sessionDir, eventos }) {
  let cliente = null;

  /**
   * ⚠️ **Só há desconexão depois de ter havido conexão.**
   *
   * A partida do wppconnect passa por `Session Unpaired` → `disconnectedMobile` →
   * `notLogged` ANTES de desenhar o QR — é o caminho normal de quem ainda não pareou.
   * Tratar esses status como queda (foi o que fiz na 1ª versão, em 24/09/2026) faz o bot
   * se derrubar sozinho no meio da própria inicialização: ele destrói o navegador antes
   * do QR aparecer, sobra processo segurando o perfil, e a tentativa seguinte morre em
   * "browser is already running". O laço nunca chega ao QR.
   */
  let pronto = false;
  /** Fechamento pedido por nós (`destruir`) não é queda — senão vira laço de reconexão. */
  let encerrando = false;

  const avisarQueda = (motivo) => {
    if (!pronto || encerrando) return;
    eventos.onDesconectado(String(motivo));
  };

  return {
    nome: "wppconnect",

    async iniciar() {
      cliente = await wppconnect.create({
        session: clientId,
        folderNameToken: path.basename(sessionDir),
        mkdirFolderToken: path.dirname(sessionDir),
        headless: true,
        /* ⚠️ Sem isto o padrão é fechar o navegador após 60s sem login — e aqui o QR
           espera uma pessoa escanear pelo portal, que pode demorar o quanto for. */
        autoClose: 0,
        disableWelcome: true,
        puppeteerOptions: {
          args: [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            "--disable-gpu",
          ],
          /* 30s (o padrão) não cobre a primeira chamada logo após conectar, que cai no
             meio da sincronização e volta como "Runtime.callFunctionOn timed out". */
          protocolTimeout: 180000,
          ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
        },
        catchQR: (_base64, asciiQR, _attempt, urlCode) => eventos.onQr(urlCode || asciiQR),
        statusFind: (status) => {
          /* O `create` só resolve depois do login, então "autenticado" e "pronto" são o
             mesmo instante aqui. */
          if (status === "qrReadSuccess" || status === "isLogged") eventos.onAutenticado();
          if (/desconnectedMobile|disconnectedMobile|browserClose|autocloseCalled/.test(status)) {
            avisarQueda(status);
          }
        },
      });

      /* UNPAIRED/CONFLICT: conta desvinculada no celular ou sessão aberta em outro lugar.
         ⚠️ `UNPAIRED` também é estado de PARTIDA (antes do pareamento), por isso passa
         pelo mesmo guarda. */
      cliente.onStateChange((estado) => {
        if (/UNPAIRED|CONFLICT/i.test(String(estado))) avisarQueda(estado);
      });

      pronto = true;
      eventos.onPronto();
    },

    async listarGrupos() {
      const chats = await cliente.listChats({ onlyGroups: true });
      return [...new Set(chats.map((c) => c.name || c.formattedTitle).filter(Boolean))];
    },

    async enviarImagem(destino, caminho) {
      const alvo = await this.resolverAlvo(destino);
      /* `filename` é o nome que aparece no anexo; a legenda vai vazia, como sempre foi. */
      await cliente.sendImage(alvo, caminho, "painel.png", "");
      return alvo;
    },

    /**
     * Descobre o endereço real do destino.
     *
     * ⚠️ **Para contato, o endereço é o LID, nunca o telefone.** Medido em 24/09/2026:
     * mandar para `<numero>@c.us` numa conta migrada devolve "No LID for user" — o
     * WhatsApp recusa. O `checkNumberStatus` faz o de/para e é ele que manda.
     */
    async resolverAlvo(destino) {
      if (destino.tipo === "grupo") {
        const chats = await cliente.listChats({ onlyGroups: true });
        const grupo = chats.find((c) => (c.name || c.formattedTitle) === destino.identificador);
        if (!grupo) throw new DestinoNaoEncontrado(`Grupo "${destino.identificador}" nao encontrado`);
        return grupo.id && grupo.id._serialized ? grupo.id._serialized : String(grupo.id);
      }
      const num = String(destino.identificador).replace(/\D/g, "");
      const perfil = await cliente.checkNumberStatus(`${num}@c.us`);
      if (!perfil || !perfil.numberExists || !perfil.id) {
        throw new DestinoNaoEncontrado(`Numero ${num} nao esta no WhatsApp`);
      }
      return perfil.id._serialized;
    },

    async logout() {
      if (cliente) await cliente.logout();
    },
    async destruir() {
      encerrando = true;
      pronto = false;
      try {
        if (cliente) await cliente.close();
      } finally {
        cliente = null;
      }
    },
  };
}

module.exports = { criarClienteWa };
