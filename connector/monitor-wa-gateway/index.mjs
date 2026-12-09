/**
 * WA Gateway — submódulo "Monitor de Integrações" (Indicadores) do portal OpenDesk.
 * ═══════════════════════════════════════════════════════════════════════════════════
 * Agente na VM que ENVIA os alertas pelo WhatsApp. Genérico e MULTI-CONTA: roda um cliente
 * `@wppconnect-team/wppconnect` por conta (`monarq_wa_conta`), cada um com sua sessão (subpasta
 * `<SESSAO_DIR>/<conta>`). Fala com o portal por HTTPS + Bearer <MONITOR_AGENTE_TOKEN>:
 *   POST /api/monitor-arquivos/wa/heartbeat  → reporta status por conta + recebe contas a rodar/flags
 *   POST /api/monitor-arquivos/wa/qr         → publica/limpa o QR de uma conta (pareamento pelo portal)
 *   POST /api/monitor-arquivos/wa/grupos     → publica a lista de grupos da conta
 *   POST /api/monitor-arquivos/wa/pull       → puxa mensagens pendentes da conta (fila do cérebro)
 *   POST /api/monitor-arquivos/wa/report     → reporta o envio (ok|erro) de cada mensagem
 *
 * O QUE enviar/quando é decidido no PORTAL (o cérebro enfileira em monarq_wa_outbox). Este agente
 * é "burro": pareia, puxa a fila, envia, reporta.
 *
 * Por que wppconnect (25/09/2026): a `whatsapp-web.js` parou de entregar quando o WhatsApp migrou
 * as contas para LID (medido no bot de Parcial, na mesma VM — ver docs/envio-parcial-handoff.md) e
 * já não listava grupos desde 31/07. A troca repete a camada do bot (`bot-envio-parcial/
 * whatsappCliente.js`), com as mesmas lições; os dois são implantados em pastas separadas, por isso
 * a lógica vive aqui em vez de ser importada de lá.
 *
 * Runtime: Node 18+ (fetch nativo) + Chromium/Puppeteer. systemd.
 */

import "dotenv/config";
import wppconnect from "@wppconnect-team/wppconnect";
import qrcode from "qrcode";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "wa-gateway-2.4.3"; // 2.4.3: alerta do Monitoramento de infraestrutura no formato story 1080×1920; 2.4.2: imagem do card recebido (Layouts Integração) no formato story 1080×1920 + recebimento dos Pedidos por Layout com o valor em destaque; 2.4.1: resumo do dia com o VALOR em destaque (pedidos menor); 2.4.0: resumo do dia dos avisos (resumo_layouts); 2.3.0: imagem do aviso de recebimento + legenda quando não sabe desenhar; 2.2.0: card_infra; 2.1.0: card_layout

const __dirname = dirname(fileURLToPath(import.meta.url));
// Interpretador Python para renderizar a imagem do RESUMO (Pillow) — mesma técnica do bot de Parcial.
const PYTHON_BIN = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");
/** Categorias que viram IMAGEM (payload JSON no campo `mensagem` → Pillow → PNG); as demais são texto. */
const RENDERERS = {
  resumo: { script: join(__dirname, "gerar_imagem_monitor.py"), arquivo: "resumo.png" },
  card_layout: { script: join(__dirname, "gerar_imagem_card_layout.py"), arquivo: "card.png" },
  card_infra: { script: join(__dirname, "gerar_imagem_card_infra.py"), arquivo: "alerta.png" },
  // Aviso de recebimento de pedidos por layout (Pedidos por Layout) — formato story, 1080×1920.
  recebimento: { script: join(__dirname, "gerar_imagem_recebimento.py"), arquivo: "recebimento.png" },
  // Resumo do dia dos avisos de recebimento (modelo B: uma linha por layout) — story, 1080×1920.
  resumo_layouts: { script: join(__dirname, "gerar_imagem_resumo_layouts.py"), arquivo: "resumo-dia.png" },
};

// ── Configuração via .env ─────────────────────────────────────────────────────
const PORTAL_URL = (process.env.PORTAL_URL || "http://localhost:3000").replace(/\/+$/, "");
const AGENTE_TOKEN = process.env.MONITOR_AGENTE_TOKEN || "";
const HEARTBEAT_SEG = Math.max(10, Number(process.env.HEARTBEAT_SEG || 30));
const POLL_SEG = Math.max(3, Number(process.env.POLL_SEG || 8));
const HTTP_TIMEOUT_SEG = Math.max(5, Number(process.env.HTTP_TIMEOUT_SEG || 20));
const PULL_LIMIT = Math.max(1, Number(process.env.PULL_LIMIT || 10));
// Pausa entre envios (ms) para não ser marcado como spam.
const ENVIO_DELAY_MS = Math.max(0, Number(process.env.ENVIO_DELAY_MS || 1500));
const SESSAO_DIR = resolve(__dirname, process.env.SESSAO_DIR || "./.wpp_auth");

// ── Estado em memória ─────────────────────────────────────────────────────────
/** contaId → { client, status, ready, enviando, encerrando } */
const contas = new Map();
let parando = false;

// ── Log ────────────────────────────────────────────────────────────────────
function log(nivel, ...a) {
  const ts = new Date().toISOString();
  const fn = nivel === "erro" ? console.error : nivel === "warn" ? console.warn : console.log;
  fn(`[${ts}] [${nivel.toUpperCase()}]`, ...a);
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Cliente HTTP da ponte (com timeout) ─────────────────────────────────────
async function api(endpoint, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), HTTP_TIMEOUT_SEG * 1000);
  try {
    const res = await fetch(`${PORTAL_URL}/api/monitor-arquivos/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${AGENTE_TOKEN}` },
      body: JSON.stringify(body ?? {}),
      signal: ctrl.signal,
    });
    const txt = await res.text().catch(() => "");
    let json = null;
    try {
      json = txt ? JSON.parse(txt) : null;
    } catch {
      /* resposta não-JSON */
    }
    if (!res.ok || (json && json.success === false)) {
      const msg = (json && json.message) || txt.slice(0, 200) || res.statusText;
      throw new Error(`HTTP ${res.status} em /${endpoint}: ${msg}`);
    }
    return json?.data ?? {};
  } catch (e) {
    if (e?.name === "AbortError") throw new Error(`timeout (${HTTP_TIMEOUT_SEG}s) em /${endpoint}`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ── Cliente wppconnect por conta ────────────────────────────────────────────

/** Fecha o navegador da conta sem que o fechamento seja lido como queda. */
async function fecharConta(contaId) {
  const estado = contas.get(contaId);
  contas.delete(contaId);
  if (!estado) return;
  estado.encerrando = true;
  estado.ready = false;
  try {
    await estado.client?.close();
  } catch {
    /* ignora */
  }
}

/**
 * Sessão invalidada pelo WhatsApp (desvinculada no celular ou aberta em outro lugar): o perfil no
 * disco não serve mais e, mantido, o cliente sobe e cai de novo. Apagá-lo faz a conta nascer direto
 * na tela de QR, que o portal mostra.
 */
function apagarSessao(contaId) {
  try {
    rmSync(join(SESSAO_DIR, contaId), { recursive: true, force: true });
  } catch (e) {
    log("warn", `[${contaId}] não consegui apagar a sessão: ${e.message}`);
  }
}

/** Queda de uma conta já conectada: fecha, e recria (limpando a sessão se ela morreu). */
async function aoCair(contaId, motivo) {
  const estado = contas.get(contaId);
  if (!estado || !estado.ready || estado.encerrando || parando) return;
  log("warn", `[${contaId}] desconectado: ${motivo}`);
  await fecharConta(contaId);
  if (/UNPAIRED|CONFLICT|LOGOUT|desconnectedMobile|disconnectedMobile/i.test(String(motivo))) {
    await esperar(3000); // deixa o Chrome soltar o perfil
    apagarSessao(contaId);
  }
  await esperar(3000);
  if (!parando && !contas.has(contaId)) criarCliente(contaId); // o heartbeat também garante
}

function criarCliente(contaId) {
  /**
   * ⚠️ `ready` só vira true DEPOIS do login, e é ele que guarda o `aoCair`: a partida do
   * wppconnect passa por `Session Unpaired` → `disconnectedMobile` → `notLogged` ANTES de desenhar
   * o QR. Tratar isso como queda derrubaria a conta no meio da própria inicialização — foi o erro da
   * 1ª versão do bot (24/09/2026).
   */
  const estado = { client: null, status: "aguardando_qr", ready: false, enviando: false, encerrando: false };
  contas.set(contaId, estado);

  wppconnect
    .create({
      session: contaId,
      folderNameToken: basename(SESSAO_DIR),
      mkdirFolderToken: dirname(SESSAO_DIR),
      headless: true,
      /* Sem isto o padrão é fechar o navegador após 60s sem login — e aqui o QR espera uma pessoa
         escanear pelo portal, que pode demorar o quanto for. */
      autoClose: 0,
      /* Desde a wppconnect 2.4.x há um 2º prazo, DEPOIS de ler o QR: 3 min para o celular sincronizar,
         e estourado ela fecha o navegador ("Auto close remain" no log, 27/11/2026). Conta com muitas
         conversas passa disso; 0 = espera o quanto precisar, como o autoClose acima. */
      deviceSyncTimeout: 0,
      disableWelcome: true,
      puppeteerOptions: {
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
        /* 30s (o padrão) não cobre a primeira chamada logo após conectar, que cai no meio da
           sincronização e volta como "Runtime.callFunctionOn timed out". */
        protocolTimeout: 180000,
        ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
      },
      catchQR: async (base64, asciiQR, _tentativa, urlCode) => {
        if (estado.encerrando) return;
        estado.status = "aguardando_qr";
        try {
          /* A IMAGEM ORIGINAL do QR (a que o WhatsApp Web pinta) vem primeiro. Desde a wppconnect
             2.4.x o `urlCode` chega com o prefixo "https://wa.me/settings/linked_devices#", e
             redesenhá-lo dava um QR que o celular não lia (27/11/2026). O redesenho fica de reserva. */
          const imagem = typeof base64 === "string" && base64.length > 100 ? base64 : null;
          const dataUrl = imagem
            ? imagem.startsWith("data:") ? imagem : `data:image/png;base64,${imagem}`
            : await qrcode.toDataURL(urlCode || asciiQR);
          await api("wa/qr", { conta: contaId, dataUrl });
          log("info", `[${contaId}] QR publicado — pareie pelo portal.`);
        } catch (e) {
          log("warn", `[${contaId}] falha ao publicar QR: ${e.message}`);
        }
      },
      statusFind: (status) => {
        if (/desconnectedMobile|disconnectedMobile|browserClose|autocloseCalled/.test(status)) {
          aoCair(contaId, status);
        }
      },
    })
    .then(async (client) => {
      if (estado.encerrando) {
        await client.close().catch(() => {});
        return;
      }
      estado.client = client;
      /* UNPAIRED/CONFLICT: conta desvinculada no celular ou sessão aberta em outro lugar. */
      client.onStateChange((s) => {
        if (/UNPAIRED|CONFLICT/i.test(String(s))) aoCair(contaId, s);
      });
      estado.status = "conectado";
      estado.ready = true;
      log("info", `[${contaId}] conectado.`);
      try {
        await api("wa/qr", { conta: contaId, dataUrl: null }); // limpa o QR
      } catch (e) {
        log("warn", `[${contaId}] falha ao limpar QR: ${e.message}`);
      }
      await publicarGrupos(contaId);
    })
    .catch((e) => {
      /* Some do mapa: o próximo heartbeat recria a conta, em vez de ela ficar "erro" para sempre. */
      if (contas.get(contaId) === estado) contas.delete(contaId);
      log("erro", `[${contaId}] não consegui iniciar: ${e?.message ?? e} — nova tentativa no próximo heartbeat.`);
    });

  log("info", `[${contaId}] cliente criado (inicializando).`);
}

/** Nome exibido do grupo (a lib preenche um ou outro, conforme a conversa). */
const nomeDoGrupo = (c) => c.name || c.formattedTitle;

/** Publica a lista de grupos da conta (best-effort). */
async function publicarGrupos(contaId) {
  const estado = contas.get(contaId);
  if (!estado?.ready) return;
  try {
    const chats = await estado.client.listChats({ onlyGroups: true });
    const grupos = [...new Set(chats.map(nomeDoGrupo).filter(Boolean))];
    await api("wa/grupos", { conta: contaId, grupos });
    log("info", `[${contaId}] ${grupos.length} grupo(s) publicado(s).`);
  } catch (e) {
    log("warn", `[${contaId}] não consegui listar grupos: ${e.message}`);
  }
}

// ── Envio de uma mensagem ────────────────────────────────────────────────────

/**
 * Resolve o endereço do destino: contato (E.164), grupo por id `@g.us`, ou grupo por nome.
 *
 * ⚠️ **Para contato, o endereço é o LID, nunca o telefone.** Medido em 24/09/2026 no bot: mandar
 * para `<numero>@c.us` numa conta migrada devolve "No LID for user". O `checkNumberStatus` faz o
 * de/para e é o id dele que vai no envio.
 */
async function resolverChatId(client, msg) {
  if (msg.tipo === "contato") {
    const num = String(msg.identificador).replace(/\D/g, "");
    const perfil = await client.checkNumberStatus(`${num}@c.us`);
    if (!perfil || !perfil.numberExists || !perfil.id) {
      throw new Error(`número ${msg.identificador} não existe no WhatsApp`);
    }
    return perfil.id._serialized;
  }
  if (/@g\.us$/i.test(msg.identificador)) return msg.identificador;
  const chats = await client.listChats({ onlyGroups: true });
  const grupo = chats.find((c) => nomeDoGrupo(c) === msg.identificador);
  if (!grupo) throw new Error(`grupo "${msg.identificador}" não encontrado`);
  return grupo.id?._serialized ?? String(grupo.id);
}

/**
 * Renderiza a IMAGEM de uma categoria de `RENDERERS` a partir do payload JSON (campo `mensagem`).
 * Escreve o payload num temporário, chama o renderer Python (Pillow) e devolve o caminho do PNG +
 * legenda + uma função de limpeza. Mesma técnica do bot de Parcial (JSON → PNG).
 */
function prepararImagem(msg, renderer) {
  let payload;
  try {
    payload = JSON.parse(msg.mensagem);
  } catch {
    throw new Error(`payload de ${msg.categoria} inválido (JSON)`);
  }
  if (!existsSync(renderer.script)) throw new Error(`renderer não encontrado: ${renderer.script}`);
  const dir = mkdtempSync(join(tmpdir(), `monarq-${msg.categoria}-`));
  const jsonPath = join(dir, "payload.json");
  const pngPath = join(dir, renderer.arquivo);
  const cleanup = () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignora */
    }
  };
  try {
    writeFileSync(jsonPath, JSON.stringify(payload), "utf8");
    execFileSync(PYTHON_BIN, [renderer.script, jsonPath, pngPath], { timeout: 30000, stdio: "pipe" });
    if (!existsSync(pngPath)) throw new Error("renderer não gerou a imagem");
    return { pngPath, caption: typeof payload.caption === "string" ? payload.caption : "", cleanup };
  } catch (e) {
    cleanup();
    throw e instanceof Error ? e : new Error(String(e));
  }
}

async function enviarMensagem(contaId, msg) {
  const estado = contas.get(contaId);
  if (!estado?.ready) throw new Error("conta não conectada");
  const client = estado.client;
  const chatId = await resolverChatId(client, msg);

  // Categorias de imagem (resumo diário, card do layout) = PNG (Pillow) + legenda; demais = texto puro.
  const renderer = RENDERERS[msg.categoria];
  if (renderer) {
    const { pngPath, caption, cleanup } = prepararImagem(msg, renderer);
    try {
      await client.sendImage(chatId, pngPath, renderer.arquivo, caption);
    } finally {
      cleanup();
    }
    return;
  }

  await client.sendText(chatId, textoDaMensagem(msg));
}

/**
 * O texto a mandar quando a categoria não tem desenho. Mensagem comum é o próprio texto. Mas se o
 * portal mandou o conteúdo de uma IMAGEM (JSON com `caption`) para uma categoria que este gateway
 * ainda não conhece — portal atualizado antes do gateway —, manda só a legenda: o destinatário lê o
 * aviso em vez de receber o JSON cru (foi o que aconteceu no 1º teste do aviso de recebimento).
 */
function textoDaMensagem(msg) {
  const texto = String(msg.mensagem ?? "");
  if (!texto.trimStart().startsWith("{")) return texto;
  try {
    const payload = JSON.parse(texto);
    if (payload && typeof payload.caption === "string" && payload.caption.trim()) {
      log("warn", `categoria "${msg.categoria}" sem desenho neste gateway (${VERSION}) — enviada só a legenda. Atualize o gateway.`);
      return payload.caption;
    }
  } catch {
    /* não é JSON: segue como texto */
  }
  return texto;
}

/** Drena a fila de UMA conta conectada: pull → envia → report. */
async function drenarConta(contaId) {
  const estado = contas.get(contaId);
  if (!estado?.ready || estado.enviando) return;
  estado.enviando = true;
  try {
    const { mensagens } = await api("wa/pull", { waContaId: contaId, limit: PULL_LIMIT });
    if (!Array.isArray(mensagens) || mensagens.length === 0) return;
    log("info", `[${contaId}] ${mensagens.length} mensagem(ns) na fila.`);
    for (const msg of mensagens) {
      if (parando) break;
      try {
        await enviarMensagem(contaId, msg);
        await api("wa/report", { id: msg.id, ok: true });
        log("info", `[${contaId}] enviado #${msg.id} → ${msg.tipo} ${msg.identificador}`);
      } catch (e) {
        await api("wa/report", { id: msg.id, ok: false, erro: String(e.message).slice(0, 512) }).catch(() => {});
        log("warn", `[${contaId}] falha no #${msg.id}: ${e.message}`);
      }
      await esperar(ENVIO_DELAY_MS);
    }
  } catch (e) {
    log("warn", `[${contaId}] pull falhou: ${e.message}`);
  } finally {
    estado.enviando = false;
  }
}

// ── Heartbeat: reporta status e reconcilia as contas a rodar ─────────────────
async function heartbeat() {
  const payload = Array.from(contas.entries()).map(([id, e]) => ({
    id,
    status: e.status,
    online: true,
  }));
  let data;
  try {
    data = await api("wa/heartbeat", { versao: VERSION, contas: payload });
  } catch (e) {
    log("warn", `heartbeat falhou: ${e.message}`);
    return;
  }
  const desejadas = Array.isArray(data.contas) ? data.contas : [];
  for (const c of desejadas) {
    const estado = contas.get(c.id);
    /* Sem `client` a conta ainda está na tela de QR — o `create` só devolve o cliente depois do
       login —, então re-parear não tem o que desfazer: o QR já está no portal. */
    if (c.logoutSolicitado && estado?.client) {
      log("info", `[${c.id}] re-pareamento solicitado — deslogando.`);
      estado.encerrando = true;
      try {
        await estado.client?.logout();
      } catch {
        /* ignora */
      }
      await fecharConta(c.id);
      await esperar(3000); // deixa o Chrome soltar o perfil
      apagarSessao(c.id);
    }
    if (!contas.has(c.id)) criarCliente(c.id);
  }
}

// ── Laços ─────────────────────────────────────────────────────────────────────
async function loopHeartbeat() {
  while (!parando) {
    await heartbeat();
    await esperar(HEARTBEAT_SEG * 1000);
  }
}
async function loopPoll() {
  while (!parando) {
    for (const id of Array.from(contas.keys())) {
      if (parando) break;
      await drenarConta(id);
    }
    await esperar(POLL_SEG * 1000);
  }
}

// ── Boot ─────────────────────────────────────────────────────────────────────
async function encerrar(sinal) {
  log("info", `recebido ${sinal} — encerrando…`);
  parando = true;
  for (const id of Array.from(contas.keys())) await fecharConta(id);
  /* Folga para o Chrome gravar o perfil: sair com ele vivo deixa órfão segurando a pasta da
     sessão, e a próxima subida bate em "browser is already running". */
  setTimeout(() => process.exit(0), 3000);
}
process.on("SIGINT", () => encerrar("SIGINT"));
process.on("SIGTERM", () => encerrar("SIGTERM"));

log("info", `WA Gateway — ${VERSION}`);
log("info", `Portal: ${PORTAL_URL} · heartbeat ${HEARTBEAT_SEG}s · poll ${POLL_SEG}s · sessões em ${SESSAO_DIR}`);
if (!AGENTE_TOKEN.trim()) log("warn", "MONITOR_AGENTE_TOKEN vazio — o portal responderá 401/503.");

await heartbeat(); // 1º heartbeat popula as contas
loopHeartbeat();
loopPoll();
