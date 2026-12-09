import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * **Ações flutuantes do portal** — um único botão no canto, com as ações empilhadas na vertical.
 *
 * ## Por que um registro, e não uma lista fixa
 *
 * Cada funcionalidade ia pendurando o seu próprio botão no mesmo canto da tela: o chat de suporte
 * em `bottom-6 right-6`, o painel de atendimento em `right-24`, e o assistente do Superestocados
 * outra vez em `bottom-6 right-6` — **um por cima do outro**. Com uma lista fixa aqui, toda ação
 * nova exigiria editar este arquivo E saber de antemão quais telas a mostram.
 *
 * Aqui a tela **declara** a ação enquanto estiver montada (`useAcaoFlutuante`) e o canto se
 * organiza sozinho: uma ação vira um botão direto, duas ou mais viram a pilha. Ação nova = uma
 * chamada do hook na tela que a oferece; nada muda neste componente.
 *
 * ## Sem fundo, de propósito
 *
 * A pilha abre **sem overlay**: escurecer a tela inteira para escolher entre três ícones trata uma
 * escolha pequena como interrupção, e ainda bloquearia o painel que a pessoa está lendo. Fecha ao
 * escolher, no próprio botão ou com Esc.
 */
export interface AcaoFlutuante {
  /** Identidade estável — é a chave do registro. */
  id: string;
  rotulo: string;
  icone: ReactNode;
  /** Classes de cor do botão (fundo + hover). Cai no primário quando ausente. */
  classe?: string;
  /** Posição na pilha; menor aparece mais perto do botão principal. */
  ordem?: number;
  onClick?: () => void;
  /** Texto do motivo = ação **indisponível** (esmaecida, não clicável, motivo no hover). */
  desabilitadaPorque?: string;
  /** Contador (ex.: mensagens não lidas). Zero/ausente = sem selo. */
  badge?: number;
}

type Provedor = (id: string, ler: () => AcaoFlutuante) => () => void;

const Contexto = createContext<{ registrar: Provedor } | null>(null);

/**
 * Declara uma ação flutuante enquanto o componente estiver montado.
 *
 * Passe `null` para NÃO oferecer a ação (sem permissão, contexto errado) — é diferente de passar a
 * ação desabilitada, que aparece esmaecida dizendo por quê.
 */
export function useAcaoFlutuante(acao: AcaoFlutuante | null): void {
  const ctx = useContext(Contexto);
  /* O `onClick` e o ícone são lidos no momento do clique, não no registro: assim a ação pode
     fechar sobre estado que muda (o `setState` da tela) sem reescrever o registro a cada render. */
  const atual = useRef(acao);
  atual.current = acao;

  /* Só o que MUDA A APARÊNCIA entra na dependência. Usar o objeto inteiro registraria de novo a
     cada render da tela — e cada registro é um `setState` aqui, ou seja, laço infinito. */
  const assinatura = acao
    ? [acao.id, acao.rotulo, acao.desabilitadaPorque ?? "", acao.badge ?? 0, acao.ordem ?? 0].join("|")
    : "";

  useEffect(() => {
    if (!ctx || !assinatura) return;
    return ctx.registrar(atual.current!.id, () => atual.current!);
  }, [ctx, assinatura]);
}

export function AcoesFlutuantesProvider({ children }: { children: ReactNode }) {
  const [registro, setRegistro] = useState<Map<string, () => AcaoFlutuante>>(new Map());

  const registrar = useCallback<Provedor>((id, ler) => {
    setRegistro((atual) => new Map(atual).set(id, ler));
    return () => {
      setRegistro((atual) => {
        if (!atual.has(id)) return atual;
        const proximo = new Map(atual);
        proximo.delete(id);
        return proximo;
      });
    };
  }, []);

  const valor = useMemo(() => ({ registrar }), [registrar]);
  const acoes = useMemo(
    () =>
      Array.from(registro.values())
        .map((ler) => ler())
        .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.rotulo.localeCompare(b.rotulo)),
    [registro],
  );

  return (
    <Contexto.Provider value={valor}>
      {children}
      <PilhaDeAcoes acoes={acoes} />
    </Contexto.Provider>
  );
}

/* `bottom-20` no celular tira o botão do caminho da barra de gestos do sistema. */
const CANTO = "fixed bottom-20 right-4 z-40 sm:bottom-6 sm:right-6";
const BOTAO = "flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-all hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100";

function PilhaDeAcoes({ acoes }: { acoes: AcaoFlutuante[] }) {
  const [aberta, setAberta] = useState(false);

  /* Esc fecha — sem overlay para clicar fora, é o caminho de saída pelo teclado. */
  useEffect(() => {
    if (!aberta) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAberta(false);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aberta]);

  if (acoes.length === 0) return null;

  /* Uma ação só não merece um menu: vira o botão direto, sem clique a mais. */
  if (acoes.length === 1) {
    return (
      <div className={CANTO}>
        <BotaoDaAcao acao={acoes[0]!} />
      </div>
    );
  }

  const pendentes = acoes.reduce((total, a) => total + (a.badge ?? 0), 0);

  /*
    TODAS desabilitadas = o menu não tem o que oferecer, e abrir vira gesto perdido: a pessoa clica,
    vê três ícones apagados e fecha. O gatilho assume o motivo — quando uma trava de release cobre o
    canto inteiro, o motivo é o mesmo para todas, e dizê-lo no hover do botão que ela realmente vê
    poupa o clique. Derivado das ações, não um estado à parte: não há como o gatilho discordar delas.
  */
  const motivoGeral = acoes.every((a) => a.desabilitadaPorque)
    ? acoes[0]!.desabilitadaPorque!
    : null;

  return (
    <div className={cn(CANTO, "flex flex-col items-end gap-3")}>
      {aberta &&
        acoes.map((acao) => (
          <div key={acao.id} className="flex items-center gap-2">
            {/* Rótulo à ESQUERDA do ícone: é para onde o canto direito cresce sem sair da tela. */}
            <span className="max-w-[45vw] truncate rounded-md bg-slate-900/90 px-2 py-1 text-xs font-medium text-white shadow sm:max-w-none">
              {acao.desabilitadaPorque ? `${acao.rotulo} — ${acao.desabilitadaPorque}` : acao.rotulo}
            </span>
            <BotaoDaAcao acao={acao} onEscolher={() => setAberta(false)} />
          </div>
        ))}

      <button
        type="button"
        disabled={Boolean(motivoGeral)}
        onClick={() => setAberta((a) => !a)}
        title={motivoGeral ? `Ações — ${motivoGeral}` : aberta ? "Fechar" : "Ações"}
        aria-label={motivoGeral ? `Ações — ${motivoGeral}` : aberta ? "Fechar ações" : "Abrir ações"}
        aria-expanded={aberta}
        className={cn(BOTAO, "relative bg-primary text-primary-foreground hover:opacity-90")}
      >
        {aberta ? <X size={20} /> : <Plus size={20} />}
        {/* Selo só quando há o que abrir: contador em botão travado cobra uma ação impossível. */}
        {!aberta && !motivoGeral && pendentes > 0 && <Selo valor={pendentes} />}
      </button>
    </div>
  );
}

function BotaoDaAcao({ acao, onEscolher }: { acao: AcaoFlutuante; onEscolher?: () => void }) {
  const desabilitada = Boolean(acao.desabilitadaPorque);
  return (
    <button
      type="button"
      disabled={desabilitada}
      title={desabilitada ? `${acao.rotulo} — ${acao.desabilitadaPorque}` : acao.rotulo}
      aria-label={acao.rotulo}
      onClick={() => {
        if (desabilitada) return;
        acao.onClick?.();
        onEscolher?.();
      }}
      className={cn(BOTAO, "relative", acao.classe ?? "bg-primary text-primary-foreground hover:opacity-90")}
    >
      {acao.icone}
      {!desabilitada && (acao.badge ?? 0) > 0 && <Selo valor={acao.badge!} />}
    </button>
  );
}

function Selo({ valor }: { valor: number }) {
  return (
    <span className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white tabular-nums">
      {valor > 9 ? "9+" : valor}
    </span>
  );
}
