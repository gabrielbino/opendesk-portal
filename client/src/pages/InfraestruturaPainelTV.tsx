import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Globe, Mail, Server } from "lucide-react";

import { RankingTVChip } from "@/components/RankingTV";
import {
  BORDA_ALERTA_TV,
  BarraControlesTV,
  PainelIncidentesTV,
  PaginaTV,
  PontoTV,
  StatusGeralTV,
  TEMAS_TV,
  TituloTV,
  fs,
  lerTemaTV,
  type StatusTV,
  type TemaTV,
  type TokensTV,
} from "@/components/tv/tvTema";
import { useAgora } from "@/hooks/useAgora";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { formatarDataHoraBr } from "@shared/datas";
import {
  agruparPorSecao,
  dataHoraCurta,
  duracaoCurta,
  uptimeLegivel,
  type InicioParada,
  type SituacaoInfra,
  type StatusAntena,
  type StatusMonitor,
} from "@shared/infraestrutura";
import { estaFora } from "@shared/infraestruturaAviso";

/**
 * **Administração → Monitoramento — Modo TV** (tela cheia, sem a barra global).
 *
 * Princípio: **calmo por padrão, cor só na exceção** — o padrão de status page / central de
 * monitoramento. Com tudo normal a tela é neutra e repousante (o operador olha o dia inteiro); a
 * única cor quente é o que está fora, então ela não precisa gritar para ser vista. Nada pisca: o
 * movimento é só a micro-animação dos ícones de antena e link (o que funciona "vive"; o que caiu
 * para) e o ponto do incidente, que "respira" devagar.
 *
 * Robustez de painel de parede: dado velho fica evidente (selo âmbar + painel esmaecido — telão
 * congelado em "tudo OK" é o pior caso), deslocamento imperceptível contra marcação de tela, e
 * falha parcial de leitura não derruba o resto.
 *
 * Querystring (o link pode ser fixado no telão): `?visao=tudo|servicos|antenas` · `?rotacao=N`
 * (alterna serviços ⇄ antenas a cada N s) · `?cores=escuro|claro`.
 */

type Visao = "tudo" | "servicos" | "antenas";
const REFRESH_MS = 30_000;
/** Foto mais velha que isto = dado desatualizado (2 leituras perdidas + folga). */
const DESATUALIZADO_MS = 2 * 60_000;

/** Situação do domínio → status do tema do telão (sem leitura = neutro, mas conta como fora). */
const STATUS_TV: Record<SituacaoInfra, StatusTV> = {
  ok: "ok",
  atencao: "atencao",
  falha: "falha",
  sem_dados: "neutro",
};

const ROTULO_SITUACAO: Record<SituacaoInfra, string> = {
  ok: "OK",
  atencao: "Atenção",
  falha: "Falha",
  sem_dados: "Sem leitura",
};

// ─── Utilidades ────────────────────────────────────────────────────────────────────────────────

const ehLink = (m: StatusMonitor) => /link/i.test(m.secao);

function lerParams(search: string): { visao: Visao; rotacao: number; tema: TemaTV } {
  const p = new URLSearchParams(search);
  const v = p.get("visao");
  return {
    visao: v === "servicos" || v === "antenas" ? v : "tudo",
    rotacao: Math.max(0, Number(p.get("rotacao")) || 0),
    tema: lerTemaTV(search),
  };
}

function iconeDo(m: StatusMonitor) {
  if (ehLink(m)) return Globe;
  if (/e-?mail/i.test(m.nome)) return Mail;
  return Server;
}

function textoDaAntena(a: StatusAntena): string {
  if (a.ping == null) return "Sem leitura";
  if (!a.ping) return "Fora do ar";
  return a.snmp === false ? "Sem SNMP" : "Online";
}

const desdeCurto = (i: InicioParada | null) =>
  !i ? null : i.antesDe ? "há muito tempo" : `desde ${dataHoraCurta(i.em)}`;

// ─── Ícones vivos ──────────────────────────────────────────────────────────────────────────────

type Animacao = "antena" | "link" | null;

function IconeAntena({
  vivo,
  className,
  style,
}: {
  vivo: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const arcos = [
    "M8.6 15.4a4.8 4.8 0 0 1 6.8 0",
    "M5.6 12.4a9 9 0 0 1 12.8 0",
    "M2.6 9.4a13.2 13.2 0 0 1 18.8 0",
  ];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      className={className}
      style={style}
      aria-hidden
    >
      {arcos.map((d, i) => (
        <path
          key={d}
          d={d}
          className={vivo ? "tv-sinal" : undefined}
          style={vivo ? { animationDelay: `${i * 0.35}s` } : { opacity: 0.2 }}
        />
      ))}
      <circle cx="12" cy="19" r="1.7" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconeLink({
  vivo,
  className,
  style,
}: {
  vivo: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 32 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className={className}
      style={style}
      aria-hidden
    >
      {vivo ? (
        <>
          <path d="M5 12 H27" opacity="0.35" />
          <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" className="tv-pacote" />
        </>
      ) : (
        <path d="M5 12 H12.5 M19.5 12 H27" opacity="0.6" />
      )}
      <circle cx="5" cy="12" r="3" fill="currentColor" stroke="none" />
      <circle cx="27" cy="12" r="3" fill="currentColor" stroke="none" />
    </svg>
  );
}

// ─── Peças ─────────────────────────────────────────────────────────────────────────────────────

function Card({
  t,
  icone: Icone,
  animacao = null,
  nome,
  sub,
  situacao,
  texto,
}: {
  t: TokensTV;
  icone: typeof Server;
  animacao?: Animacao;
  nome: string;
  sub: string;
  situacao: SituacaoInfra;
  texto: string;
}) {
  const s = t.status[STATUS_TV[situacao]];
  const vivo = situacao === "ok" || situacao === "atencao";
  const tamanho = { width: fs(2.4, 2.8, 14, 44), height: fs(2.4, 2.8, 14, 44) };
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col justify-center gap-[0.7vh] rounded-xl border px-[1.1vw] py-[1.2vh]",
        t.superficie,
        s.card,
        /* Fora do ar: mesma borda grossa piscante da faixa de incidentes (pedido do negócio). */
        estaFora(situacao) && BORDA_ALERTA_TV,
      )}
    >
      <div className="flex min-w-0 items-center gap-[0.7vw]">
        <span className={cn("flex shrink-0 items-center justify-center rounded-full", s.bolha)}>
          {animacao === "antena" ? (
            <IconeAntena vivo={vivo} className={cn("shrink-0", s.icone)} style={tamanho} />
          ) : animacao === "link" ? (
            <IconeLink
              vivo={vivo}
              className={cn("shrink-0", s.icone)}
              style={{ ...tamanho, width: fs(3.2, 3.7, 18, 58) }}
            />
          ) : (
            <Icone
              className={cn("shrink-0", situacao === "ok" ? t.suave : s.icone)}
              style={tamanho}
            />
          )}
        </span>
        <p
          className={cn("min-w-0 flex-1 truncate font-medium leading-tight", t.forte)}
          style={{ fontSize: fs(2, 2.4, 13, 40) }}
          title={nome}
        >
          {nome}
        </p>
        <PontoTV classe={s.ponto} respira={situacao === "falha"} />
      </div>
      <div
        className="flex min-w-0 items-baseline justify-between gap-2"
        style={{ fontSize: fs(1.35, 1.7, 10, 24) }}
      >
        <span className={cn("truncate", t.fraco)} title={sub}>
          {sub}
        </span>
        {situacao !== "ok" && (
          <span className={cn("shrink-0 font-semibold", s.texto)}>{texto}</span>
        )}
      </div>
    </div>
  );
}

function Secao({
  t,
  titulo,
  ok,
  total,
  colunas,
  children,
}: {
  t: TokensTV;
  titulo: string;
  ok: number;
  total: number;
  colunas: number;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-[0.9vh]">
      <div
        className="flex shrink-0 items-baseline justify-between gap-3"
        style={{ fontSize: fs(1.4, 1.8, 11, 26) }}
      >
        <h2 className={cn("font-semibold uppercase tracking-[0.12em]", t.suave)}>{titulo}</h2>
        <span className={cn("tabular-nums", t.fraco)}>
          {ok}/{total} OK
        </span>
      </div>
      <div
        className="grid min-h-0 flex-1 auto-rows-fr gap-[1vh] grid-cols-1 sm:[grid-template-columns:var(--cols)]"
        style={{ ["--cols" as string]: `repeat(${colunas}, minmax(0, 1fr))` }}
      >
        {children}
      </div>
    </section>
  );
}

type Incidente = {
  chave: string;
  nome: string;
  onde: string;
  texto: string;
  inicio: InicioParada | null;
};

/** Lista do que está fora — só existe quando há algo. Mais antigo primeiro: é o mais urgente. */
function PainelIncidentes({ t, itens, agora }: { t: TokensTV; itens: Incidente[]; agora: number }) {
  const linhas = [...itens]
    .sort((a, b) => (a.inicio?.em ?? Infinity) - (b.inicio?.em ?? Infinity))
    .map((i) => ({
      chave: i.chave,
      nome: i.nome,
      detalhe: i.onde,
      texto: i.texto,
      quando: i.inicio
        ? i.inicio.antesDe
          ? `há mais de ${duracaoCurta(agora - i.inicio.em)}`
          : `${desdeCurto(i.inicio)} · ${duracaoCurta(agora - i.inicio.em)}`
        : "—",
    }));
  return (
    <PainelIncidentesTV
      t={t}
      titulo={itens.length === 1 ? "1 incidente em aberto" : `${itens.length} incidentes em aberto`}
      linhas={linhas}
    />
  );
}

// ─── Página ────────────────────────────────────────────────────────────────────────────────────

/**
 * `embedded` = dentro do player do Monitor TV: sem barra de controles (o "Sair" tiraria a TV da
 * playlist) e com a configuração padrão — a URL ali é a do `/monitor`, não a deste painel.
 */
export default function InfraestruturaPainelTV({ embedded = false }: { embedded?: boolean }) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const { visao: visaoUrl, rotacao, tema } = useMemo(
    () => lerParams(embedded ? "" : search),
    [embedded, search],
  );
  const t = TEMAS_TV[tema];
  const agora = useAgora(1000);

  const setParams = (p: Partial<{ visao: Visao; rotacao: number; tema: TemaTV }>) => {
    const v = p.visao ?? visaoUrl;
    const r = p.rotacao ?? rotacao;
    const c = p.tema ?? tema;
    const q = new URLSearchParams();
    if (v !== "tudo") q.set("visao", v);
    if (r > 0) q.set("rotacao", String(r));
    if (c !== "escuro") q.set("cores", c);
    setLocation(`/admin/monitoramento/painel${q.size ? `?${q}` : ""}`);
  };

  /* Rotação: alterna Links e serviços ⇄ Antenas sem mexer na URL (o link fixado no telão não muda). */
  const [fase, setFase] = useState(0);
  useEffect(() => {
    if (!rotacao) return;
    const id = setInterval(() => setFase((f) => f + 1), rotacao * 1000);
    return () => clearInterval(id);
  }, [rotacao]);
  const visao: Visao = rotacao ? (fase % 2 === 0 ? "servicos" : "antenas") : visaoUrl;

  const query = trpc.infraestrutura.monitoramento.useQuery(undefined, {
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
    staleTime: REFRESH_MS,
  });
  const monitores = useMemo(() => query.data?.monitores ?? [], [query.data]);
  const antenas = useMemo(
    () => [...(query.data?.antenas ?? [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [query.data],
  );
  const secoes = useMemo(() => agruparPorSecao(monitores), [monitores]);

  /* "Inativo" é o mesmo "fora" dos avisos por WhatsApp (falha OU sem leitura). */
  const incidentes = useMemo<Incidente[]>(
    () => [
      ...monitores
        .filter((m) => estaFora(m.situacao))
        .map((m) => ({
          chave: m.chave,
          nome: m.nome,
          onde: m.host,
          texto: m.texto ?? ROTULO_SITUACAO[m.situacao],
          inicio: m.inicioParada,
        })),
      ...antenas
        .filter((a) => estaFora(a.situacao))
        .map((a) => ({
          chave: a.chave,
          nome: `Antena ${a.nome}`,
          onde: a.host,
          texto: textoDaAntena(a),
          inicio: a.inicioParada,
        })),
    ],
    [monitores, antenas],
  );
  const total = monitores.length + antenas.length;

  const buscadoEm = query.data?.buscadoEm ?? null;
  const desatualizado = buscadoEm != null && agora - buscadoEm > DESATUALIZADO_MS;

  const mostrarServicos = visao !== "antenas";
  const mostrarAntenas = visao !== "servicos";

  return (
    <PaginaTV t={t}>
      <BarraControlesTV
        embedded={embedded}
        onSair={() => setLocation("/admin/monitoramento")}
        tema={tema}
        onTema={(c) => setParams({ tema: c })}
      >
        <RankingTVChip
          ativo={!rotacao && visaoUrl === "tudo"}
          onClick={() => setParams({ visao: "tudo", rotacao: 0 })}
        >
          Tudo
        </RankingTVChip>
        <RankingTVChip
          ativo={!rotacao && visaoUrl === "servicos"}
          onClick={() => setParams({ visao: "servicos", rotacao: 0 })}
        >
          Links e serviços
        </RankingTVChip>
        <RankingTVChip
          ativo={!rotacao && visaoUrl === "antenas"}
          onClick={() => setParams({ visao: "antenas", rotacao: 0 })}
        >
          Antenas
        </RankingTVChip>
        <span className="mx-1 h-4 w-px bg-slate-700" />
        <RankingTVChip
          ativo={rotacao > 0}
          onClick={() => setParams({ rotacao: rotacao > 0 ? 0 : 30 })}
        >
          {rotacao > 0 ? "Rotação on" : "Rotação off"}
        </RankingTVChip>
      </BarraControlesTV>

      <header
        className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 sm:px-12"
        style={{ paddingTop: "clamp(28px, 4vh, 80px)", paddingBottom: "1.6vh" }}
      >
        <TituloTV
          t={t}
          sobre="Infraestrutura"
          titulo="Monitoramento"
          sub={
            visao === "antenas"
              ? "Antenas Wi-Fi"
              : visao === "servicos"
                ? "Links e serviços"
                : "Links, serviços e antenas"
          }
        />
        <div className="flex flex-wrap items-center gap-x-[1.6vw] gap-y-2">
          {total > 0 && (
            <StatusGeralTV
              t={t}
              incidentes={incidentes.length}
              textoOk="Todos os sistemas operacionais"
              textoIncidente={
                incidentes.length === 1 ? "1 incidente" : `${incidentes.length} incidentes`
              }
              desatualizadoHa={desatualizado ? duracaoCurta(agora - (buscadoEm ?? agora)) : null}
            />
          )}
          <div className={cn("tabular-nums", t.suave)} style={{ fontSize: fs(1.6, 2, 12, 30) }}>
            <span className={cn("font-semibold", t.forte)}>{total - incidentes.length}</span> ativos
            <span className="mx-[0.6vw] opacity-40">·</span>
            <span
              className={cn("font-semibold", incidentes.length ? t.status.falha.texto : t.forte)}
            >
              {incidentes.length}
            </span>{" "}
            inativos
          </div>
          <div className="text-right">
            <p
              className={cn("font-medium tabular-nums leading-none", t.forte)}
              style={{ fontSize: fs(2.8, 3.4, 18, 52) }}
            >
              {formatarDataHoraBr(agora).slice(11, 16)}
            </p>
            {buscadoEm != null && (
              <p className={t.fraco} style={{ fontSize: fs(1.2, 1.5, 10, 20) }}>
                lido às {formatarDataHoraBr(buscadoEm).slice(11)}
              </p>
            )}
          </div>
        </div>
      </header>

      <main
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-[1.8vh] overflow-y-auto px-6 pb-[2.4vh] transition-opacity sm:overflow-hidden sm:px-12",
          desatualizado && "opacity-60",
        )}
      >
        {incidentes.length > 0 && <PainelIncidentes t={t} itens={incidentes} agora={agora} />}
        {query.isError && !query.data && (
          <p
            className={cn("rounded-xl border p-4 text-center", t.superficie, t.suave)}
            style={{ fontSize: fs(2, 3, 14, 36) }}
          >
            {query.error.message}
          </p>
        )}
        {mostrarServicos &&
          secoes.map((s) => (
            <Secao
              key={s.titulo}
              t={t}
              titulo={s.titulo || "Serviços"}
              ok={s.monitores.filter((m) => !estaFora(m.situacao)).length}
              total={s.monitores.length}
              colunas={s.monitores.some(ehLink) ? 4 : 5}
            >
              {s.monitores.map((m) => (
                <Card
                  key={m.id}
                  t={t}
                  icone={iconeDo(m)}
                  animacao={ehLink(m) ? "link" : null}
                  nome={m.nome}
                  sub={desdeCurto(m.inicioParada) ?? m.host}
                  situacao={m.situacao}
                  texto={m.texto ?? ROTULO_SITUACAO[m.situacao]}
                />
              ))}
            </Secao>
          ))}
        {mostrarAntenas && antenas.length > 0 && (
          <Secao
            t={t}
            titulo="Antenas Wi-Fi"
            ok={antenas.filter((a) => !estaFora(a.situacao)).length}
            total={antenas.length}
            colunas={Math.min(antenas.length, 6)}
          >
            {antenas.map((a) => (
              <Card
                key={a.host}
                t={t}
                icone={Server}
                animacao="antena"
                nome={a.nome}
                sub={
                  a.ping
                    ? `${a.latenciaMs?.toLocaleString("pt-BR") ?? "—"} ms · ligada há ${uptimeLegivel(a.uptimeSeg)}`
                    : (desdeCurto(a.inicioParada) ?? a.host)
                }
                situacao={a.situacao}
                texto={textoDaAntena(a)}
              />
            ))}
          </Secao>
        )}
      </main>
    </PaginaTV>
  );
}
