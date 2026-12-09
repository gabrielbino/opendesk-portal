/**
 * Limite de pedidos POR IP nos formulários públicos do portal do cliente (docs/portal-externo.md,
 * "Limite por IP").
 *
 * Os tetos que já existiam são por DESTINO (`envioThrottle`: por CNPJ/e-mail) e seguram o e-mail de
 * uma pessoa, mas não quem VARRE: trocar de CNPJ a cada pedido zera o teto, e cada pedido custa uma
 * consulta ao ERP. Este conta por quem pede.
 *
 * De onde vem o IP — a VM só recebe por dois caminhos, os dois pelo loopback:
 *
 * | Caminho | Conexão chega de | IP real |
 * |---|---|---|
 * | internet → Cloudflare → `cloudflared` → `:3000` | 127.0.0.1 | `CF-Connecting-IP` (a borda da Cloudflare grava e sobrescreve o que o visitante mandar) |
 * | rede interna → nginx `:80` → `:3000` | 127.0.0.1 | `X-Real-IP` (o nginx grava) |
 * | direto na `:3000` | o próprio IP | a conexão; cabeçalho nenhum é confiável |
 *
 * Por isso cabeçalho só vale quando a conexão vem do loopback. A ordem `CF-Connecting-IP` antes de
 * `X-Real-IP` é obrigatória: pela Cloudflare, um `X-Real-IP` inventado pelo visitante chega intacto.
 * Pela rede interna, quem quiser pode inventar um `CF-Connecting-IP` e escapar do limite — o
 * `deploy/nginx-portal-opendesk.conf` o apaga.
 *
 * IPv6 conta pelo prefixo de 64 bits: um único acesso doméstico recebe 2^64 endereços e trocaria de IP
 * a cada pedido.
 *
 * ⚠️ Estado em memória, como o `loginRateLimit`: o portal roda num processo só. Reiniciar zera os
 * contadores, o que é aceitável aqui (quem pede não consegue reiniciar o servidor). Com mais de um
 * processo, migrar para tabela.
 */

import { isIP } from "node:net";
import { TRPCError } from "@trpc/server";

export type LimiteIp = {
  /** Pedidos aceitos dentro da janela. */
  max: number;
  janelaMs: number;
};

/**
 * 20 por hora. Folgado para o uso real — um cliente pede um ou dois códigos —, inclusive o caso de
 * vários clientes atrás da mesma rede (representante cadastrando lojas do escritório, rede de
 * farmácias com saída única). Para varrer, é pouco: 10 mil CNPJs custariam 500 horas por IP.
 */
export const LIMITE_PEDIDO_CODIGO: LimiteIp = { max: 20, janelaMs: 60 * 60_000 };
export const LIMITE_PEDIDO_SENHA: LimiteIp = { max: 20, janelaMs: 60 * 60_000 };
/**
 * Registro de leitura do QR das campanhas (nov/2026). Mais folgado que o do código porque uma
 * rede inteira (escritório, rede de farmácias) pode escanear o mesmo folheto — e cada aparelho já
 * conta uma vez só. O teto é contra quem tenta INFLAR o medidor variando o identificador.
 */
export const LIMITE_LEITURA_CAMPANHA: LimiteIp = { max: 60, janelaMs: 60 * 60_000 };

// ─── IP do pedido ───

const LOOPBACK = new Set(["127.0.0.1", "::1"]);

/** `::ffff:1.2.3.4` → `1.2.3.4`; zona (`%eth0`) fora; o resto como veio. */
function semMapeamento(ip: string): string {
  const semZona = ip.split("%")[0];
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(semZona);
  return m ? m[1] : semZona;
}

/** Primeiro valor de um cabeçalho, se for um IP de verdade. */
function ipDoCabecalho(valor: string | string[] | undefined): string | null {
  const bruto = (Array.isArray(valor) ? valor[0] : valor)?.split(",")[0]?.trim();
  if (!bruto) return null;
  const ip = semMapeamento(bruto);
  return isIP(ip) ? ip : null;
}

export function ipDoPedido(p: {
  /** `req.socket.remoteAddress` */
  remoto: string | undefined;
  cabecalhos: Record<string, string | string[] | undefined>;
}): string {
  const remoto = p.remoto ? semMapeamento(p.remoto) : "";
  if (!LOOPBACK.has(remoto)) return remoto || "desconhecido";
  return (
    ipDoCabecalho(p.cabecalhos["cf-connecting-ip"]) ??
    ipDoCabecalho(p.cabecalhos["x-real-ip"]) ??
    remoto
  );
}

/** Os 8 grupos de um IPv6, expandindo o `::`. */
function gruposIpv6(ip: string): string[] {
  const [esq, dir] = ip.toLowerCase().split("::");
  const a = esq ? esq.split(":") : [];
  const b = dir !== undefined && dir !== "" ? dir.split(":") : [];
  const faltam = dir === undefined ? 0 : 8 - a.length - b.length;
  return [...a, ...Array(faltam).fill("0"), ...b].map((g) => g.replace(/^0+(?=.)/, ""));
}

/** A quem o pedido é contado: o IPv4 inteiro, ou o /64 do IPv6. */
export function chaveDoIp(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  return `${gruposIpv6(ip).slice(0, 4).join(":")}::/64`;
}

// ─── Regra ───

export type ResultadoLimiteIp =
  | { pode: true; registros: number[] }
  | { pode: false; esperarSeg: number };

/**
 * Janela deslizante: guarda os instantes dos pedidos aceitos na janela. Pedido recusado NÃO conta,
 * senão insistir estenderia a espera para sempre.
 */
export function avaliarLimiteIp(registros: number[], agora: number, limite: LimiteIp): ResultadoLimiteIp {
  const vigentes = registros.filter((t) => t > agora - limite.janelaMs);
  if (vigentes.length >= limite.max) {
    const maisAntigo = Math.min(...vigentes);
    return { pode: false, esperarSeg: Math.max(1, Math.ceil((maisAntigo + limite.janelaMs - agora) / 1000)) };
  }
  return { pode: true, registros: [...vigentes, agora] };
}

export function mensagemLimiteIp(esperarSeg: number): string {
  const min = Math.ceil(esperarSeg / 60);
  return `Muitos pedidos a partir da sua rede. Tente novamente em ${min} ${min === 1 ? "minuto" : "minutos"}.`;
}

// ─── Estado ───

/** Teto de endereços guardados: IPv6 rotativo não pode encher a memória. */
export const TETO_CHAVES = 50_000;

const porEscopo = new Map<string, Map<string, number[]>>();
/** Quando cada endereço foi registrado no log pela última vez (`escopo|chave` → instante). */
const avisados = new Map<string, number>();

/** Esquece quem não pediu nada dentro da janela (e, no teto, os mais antigos). */
function podar(mapa: Map<string, number[]>, agora: number, janelaMs: number): void {
  mapa.forEach((r, chave) => {
    if (!r.some((t) => t > agora - janelaMs)) mapa.delete(chave);
  });
  const excesso = mapa.size - TETO_CHAVES + 1;
  if (excesso > 0) Array.from(mapa.keys()).slice(0, excesso).forEach((chave) => mapa.delete(chave));
}

/**
 * Decide e, se aceitar, conta o pedido. `escopo` separa os formulários (código × senha): cada um tem
 * o seu teto, e esgotar um não trava o outro.
 */
export function consumirLimiteIp(escopo: string, ip: string, agora: number, limite: LimiteIp): ResultadoLimiteIp {
  let mapa = porEscopo.get(escopo);
  if (!mapa) porEscopo.set(escopo, (mapa = new Map()));
  const chave = chaveDoIp(ip);
  const resultado = avaliarLimiteIp(mapa.get(chave) ?? [], agora, limite);
  if (resultado.pode) {
    if (!mapa.has(chave) && mapa.size >= TETO_CHAVES) podar(mapa, agora, limite.janelaMs);
    mapa.delete(chave); /* reinsere no fim: a poda do teto tira primeiro quem pediu há mais tempo */
    mapa.set(chave, resultado.registros);
  }
  return resultado;
}

/**
 * A porta usada pelos endpoints: conta o pedido de quem chamou ou recusa com TOO_MANY_REQUESTS.
 * Fica ANTES de qualquer consulta, e por isso a recusa não revela nada sobre o CNPJ/e-mail pedido —
 * vale igual para qualquer um, e pode dizer a verdade em vez da resposta neutra.
 */
export function exigirLimiteIp(
  req: { socket?: { remoteAddress?: string }; headers: Record<string, string | string[] | undefined> },
  escopo: string,
  limite: LimiteIp,
): void {
  const ip = ipDoPedido({ remoto: req.socket?.remoteAddress, cabecalhos: req.headers });
  const r = consumirLimiteIp(escopo, ip, Date.now(), limite);
  if (!r.pode) {
    /* Uma linha por endereço e janela: quem insiste não enche o log. */
    const aviso = `${escopo}|${chaveDoIp(ip)}`;
    const agora = Date.now();
    if ((avisados.get(aviso) ?? 0) < agora - limite.janelaMs) {
      if (avisados.size >= TETO_CHAVES) avisados.clear();
      avisados.set(aviso, agora);
      console.warn(`[Portal do Cliente] Limite por IP (${escopo}) atingido por ${chaveDoIp(ip)}.`);
    }
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: mensagemLimiteIp(r.esperarSeg) });
  }
}

/**
 * Mesma conta da `exigirLimiteIp`, mas sem recusar: devolve se o pedido cabe no teto. Para o que
 * deve ser DESCARTADO em silêncio quando passa do limite (o medidor de campanhas), em vez de virar
 * erro na tela de quem só abriu a página.
 */
export function cabeNoLimiteIp(
  req: { socket?: { remoteAddress?: string }; headers: Record<string, string | string[] | undefined> },
  escopo: string,
  limite: LimiteIp,
): boolean {
  const ip = ipDoPedido({ remoto: req.socket?.remoteAddress, cabecalhos: req.headers });
  return consumirLimiteIp(escopo, ip, Date.now(), limite).pode;
}

/** Só para os testes. */
export function zerarLimitesIp(): void {
  porEscopo.clear();
  avisados.clear();
}
