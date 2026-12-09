/**
 * Diagnóstico do WhatsApp — confere grupos e destinos com a sessão do bot.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Refaz, um a um e cada um com try/catch próprio, os passos que o bot dá antes de
 * enviar: listar os grupos e resolver o endereço de cada contato. Usa a MESMA camada
 * (`whatsappCliente.js`) e a MESMA sessão (`.wpp_auth`) do serviço, então o que falhar
 * aqui é o que falha no bot.
 *
 * ⚠️ NÃO envia nada — a menos que você peça com `--enviar=<numero>`, que manda a logo
 *    para AQUELE número pelo mesmo caminho do painel (serve para conferir a entrega sem
 *    disparar o painel para a gerência inteira). Use o SEU número.
 *
 * ⚠️ Roda com o serviço PARADO — o Chrome não abre o mesmo perfil duas vezes:
 *
 *      sudo systemctl stop parcial-bot
 *      sudo -u opendesk -H bash -lc 'cd /home/opendesk/bot-envio-parcial && node scripts/diagnostico-wa.js 5551999990000'
 *      sudo systemctl start parcial-bot
 *
 * Sem número na linha de comando ele testa só a listagem de grupos.
 */

const path = require("path");
const fs = require("fs");

const RAIZ = path.resolve(__dirname, "..");
require("dotenv").config({ path: path.join(RAIZ, ".env") });
const { criarClienteWa } = require("../whatsappCliente");

/* Os mesmos do index.js — a sessão precisa ser a mesma, senão pediria QR novo. */
const CLIENT_ID = "opendesk-painel";
const SESSION_DIR = path.join(RAIZ, ".wpp_auth");

/**
 * ⚠️ Não rode como root. O Chrome que sobrar fica com dono root, e o `pkill` do bot
 * (que roda como o usuário do serviço) não alcança — o bot fica em laço eterno de
 * "browser is already running". Ver a explicação longa em `parear-wa.js`.
 */
if (typeof process.getuid === "function" && process.getuid() === 0 && !process.argv.includes("--root")) {
  console.error("\n❌ Não rode como root. Use o usuário do serviço, por exemplo:");
  console.error("     sudo -u opendesk -H bash -lc 'cd /home/opendesk/bot-envio-parcial && node scripts/diagnostico-wa.js ...'\n");
  process.exit(1);
}

const argumentos = process.argv.slice(2);
const numeros = argumentos
  .filter((a) => !a.startsWith("--"))
  .map((n) => String(n).replace(/\D/g, ""))
  .filter(Boolean);
const numeroDeTeste = (argumentos.find((a) => a.startsWith("--enviar=")) || "")
  .replace("--enviar=", "")
  .replace(/\D/g, "");

function titulo(t) {
  console.log(`\n${"─".repeat(72)}\n${t}\n${"─".repeat(72)}`);
}

let cliente = null;

/**
 * Sai SOLTANDO o perfil. Encerrar o processo com o Chrome vivo deixa um órfão que
 * segura o `userDataDir`, e aí o serviço não sobe mais (`browser is already running`).
 */
async function encerrar(codigo) {
  try {
    if (cliente) await cliente.destruir();
  } catch {}
  await new Promise((r) => setTimeout(r, 5000));
  process.exit(codigo);
}

process.on("SIGINT", () => {
  console.log("\nInterrompido — fechando o navegador antes de sair...");
  encerrar(130);
});

cliente = criarClienteWa({
  clientId: CLIENT_ID,
  sessionDir: SESSION_DIR,
  eventos: {
    onQr: async () => {
      console.log("\n⚠️  A sessão não está pareada (apareceu QR). Saindo sem testar nada.");
      console.log("    Pareie antes com:  node scripts/parear-wa.js");
      await encerrar(2);
    },
    onAutenticado: () => {},
    onPronto: () => {},
    onDesconectado: (motivo) => console.log(`\n⚠️  Desconectado: ${motivo}`),
  },
});

async function diagnosticar() {
  titulo("Ambiente");
  console.log("biblioteca :", cliente.nome, require("@wppconnect-team/wppconnect/package.json").version);

  titulo("Listagem de grupos");
  try {
    const grupos = await cliente.listarGrupos();
    console.log(`OK — ${grupos.length} grupos.`);
    for (const g of grupos.slice(0, 10)) console.log(`   • ${g}`);
  } catch (e) {
    console.log(`ERRO: ${e.message}`);
  }

  for (const num of numeros) {
    titulo(`Contato ${num}`);
    try {
      /* O endereço que o bot usaria. Termina em `@lid` quando a conta já migrou. */
      console.log("alvo:", await cliente.resolverAlvo({ tipo: "contato", identificador: num }));
    } catch (e) {
      console.log(`ERRO: ${e.message}`);
    }
  }

  if (numeroDeTeste) {
    titulo(`Envio REAL de teste para ${numeroDeTeste}`);
    const imagem = path.join(RAIZ, "logo_opendesk.png");
    if (!fs.existsSync(imagem)) {
      console.log(`Pulado — não achei ${imagem}.`);
    } else {
      try {
        const alvo = await cliente.enviarImagem({ tipo: "contato", identificador: numeroDeTeste }, imagem);
        console.log("ENVIADO para", alvo, "— confira no aparelho se chegou de verdade.");
      } catch (e) {
        console.log(`ERRO no envio: ${e.message}`);
      }
    }
  }

  titulo("Fim");
}

console.log("Subindo o cliente com a sessão existente (pode levar ~30s)...");
cliente
  .iniciar()
  .then(diagnosticar)
  .catch((e) => console.error("Falha no diagnóstico:", e && (e.message || e)))
  .finally(async () => {
    console.log("Fechando o navegador (~5s) para liberar o perfil...\n");
    await encerrar(0);
  });
