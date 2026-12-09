/**
 * Repareamento de emergência — pareia a conta SEM depender do portal.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Por que existe: quando o bot perde a sessão, o QR normalmente aparece no portal.
 * Se ele não aparece, ficam duas perguntas misturadas numa só — "o bot não gera o
 * QR" ou "o QR não chega ao portal?" — e não dá para responder pela tela. Este
 * script sobe o cliente com a MESMA sessão do serviço e desenha o QR no terminal:
 * se ele aparece aqui, o problema é da ponte com o portal; se não aparece, é do
 * WhatsApp Web.
 *
 * Usa a MESMA camada do bot (`whatsappCliente.js`) e a mesma pasta de sessão
 * (`.wpp_auth`), então o pareamento feito aqui VALE para o serviço — basta subi-lo de
 * novo no fim.
 *
 * ⚠️ Roda com o serviço PARADO (o Chrome não abre o mesmo perfil duas vezes):
 *
 *   sudo systemctl stop parcial-bot
 *   sudo -u opendesk -H bash -lc 'cd /home/opendesk/bot-envio-parcial && node scripts/parear-wa.js'
 *   sudo systemctl start parcial-bot
 */

const path = require("path");
const fs = require("fs");

/* A pasta do bot, não o diretório atual: a sessão tem de ser a do serviço. */
const RAIZ = path.resolve(__dirname, "..");
require("dotenv").config({ path: path.join(RAIZ, ".env") });
const qrcodeTerminal = require("qrcode-terminal");
const { criarClienteWa } = require("../whatsappCliente");

/* Os mesmos do index.js — a sessão precisa ser a mesma, senão o serviço não herda
   o pareamento feito aqui. */
const CLIENT_ID = "opendesk-painel";
const SESSION_DIR = path.join(RAIZ, ".wpp_auth");

/**
 * ⚠️ Não rode como root — e esta guarda existe porque o estrago não parece ter a ver
 * com permissão nenhuma.
 *
 * O serviço sobe com o usuário do systemd (`User=` no parcial-bot.service; confira com
 * `systemctl show parcial-bot -p User`). Pareando como root, duas coisas quebram:
 *
 *   1. a pasta de sessão nasce com dono **root**, e o serviço não consegue gravar a
 *      sessão — o WhatsApp volta a pedir QR como se nunca tivesse pareado;
 *   2. o Chrome que sobrar fica de root, e o `pkill` do bot (que roda como o usuário do
 *      serviço) **não alcança** — o bot entra em laço eterno de "browser is already
 *      running", que é o sintoma que aparece, escondendo a causa real.
 *
 * Aconteceu em 24/09/2026 e custou horas.
 */
if (typeof process.getuid === "function" && process.getuid() === 0 && !process.argv.includes("--root")) {
  console.error("\n❌ Não rode como root: a sessão ficaria com dono errado e o serviço não a usaria.");
  console.error("   Rode com o usuário do serviço, por exemplo:");
  console.error("     sudo -u opendesk -H bash -lc 'cd /home/opendesk/bot-envio-parcial && node scripts/parear-wa.js --limpar'");
  console.error("   (--root força, se for corrigir o dono depois com chown.)\n");
  process.exit(1);
}

/**
 * `--limpar` apaga a sessão antes de subir.
 *
 * Serve para o caso em que a sessão no disco está **morta** (o WhatsApp a invalidou):
 * aí ela não é um ativo a preservar, é o que impede o pareamento. Sem sessão no disco,
 * o cliente nasce direto na tela de QR.
 */
if (process.argv.includes("--limpar")) {
  try {
    fs.rmSync(SESSION_DIR, { recursive: true, force: true });
    console.log(`Sessão anterior apagada (${SESSION_DIR}).`);
  } catch (e) {
    console.error(`Não consegui apagar ${SESSION_DIR}: ${e.message}`);
    console.error("Provavelmente ainda há Chrome vivo segurando o perfil. Mate e tente de novo.");
    process.exit(1);
  }
}

let cliente = null;

/**
 * Encerra SOLTANDO o perfil antes de sair.
 *
 * ⚠️ Isto não é zelo: em 24/09/2026 o script saiu com o Chrome ainda vivo, o serviço
 * subiu, bateu em `browser is already running` e, quando o órfão enfim caiu, o perfil
 * ficou pela metade — **o WhatsApp pediu QR de novo e o pareamento recém-feito foi
 * perdido**. Sair rápido aqui custa refazer tudo.
 */
async function encerrar(codigo) {
  try {
    if (cliente) await cliente.destruir();
  } catch {}
  /* O fechamento é pedido, mas quem escreve a sessão em disco é o Chrome, e ele leva
     um instante para terminar. Sair antes disso é o que corrompe o perfil. */
  await new Promise((r) => setTimeout(r, 5000));
  console.log("Perfil liberado. Confira que não sobrou Chrome antes de subir o serviço:");
  console.log(`  pgrep -af "user-data-dir=${RAIZ}"`);
  console.log("  sudo systemctl start parcial-bot\n");
  process.exit(codigo);
}

/* Ctrl+C também passa pelo encerramento limpo — abandonar o Chrome aqui deixaria o
   mesmo órfão que derrubou o bot. */
process.on("SIGINT", () => {
  console.log("\nInterrompido — fechando o navegador antes de sair...");
  encerrar(130);
});

cliente = criarClienteWa({
  clientId: CLIENT_ID,
  sessionDir: SESSION_DIR,
  eventos: {
    onQr: (qr) => {
      console.log("\n📱 QR gerado pelo WhatsApp Web — escaneie pelo celular:\n");
      qrcodeTerminal.generate(qr, { small: true });
      console.log("\n(se o terminal cortar o desenho, aumente a janela e espere o próximo QR)");
    },
    onAutenticado: () => console.log(`\n✅ Autenticado — sessão gravada em ${SESSION_DIR}`),
    onPronto: () => {},
    onDesconectado: (motivo) => console.log(`\n⚠️  Desconectado: ${motivo}`),
  },
});

console.log("Subindo o cliente para gerar o QR (pode levar ~30s)...");
cliente
  .iniciar()
  .then(async () => {
    console.log("\n✅ Conectado!");
    console.log("\nEncerrando o navegador com calma (~5s) para a sessão ser gravada...\n");
    await encerrar(0);
  })
  .catch((e) => {
    console.error("\n❌ Não consegui iniciar:", e && (e.message || e));
    console.error("   Se falar em 'browser is already running' ou SingletonLock, sobrou Chrome de uma");
    console.error("   execução anterior. Mate SÓ o do bot — pelo perfil, nunca um `pkill -f chrome`");
    console.error("   seco, que levaria junto o Chrome do wa-gateway (alertas do Monitor):");
    console.error(`   pkill -f 'user-data-dir=${RAIZ}'`);
    process.exit(1);
  });
