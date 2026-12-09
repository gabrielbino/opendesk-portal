import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  LAYOUT_PADRAO,
  colunasVisiveis,
  larguraParaSalvar,
  limitarLargura,
  mesclarLarguras,
  moverColuna,
  normalizarLayout,
  ordenarColunas,
  type CorDestaque,
  type LarguraColunas,
  type LayoutColunas,
} from "@shared/tabelaColunas";

/**
 * **Largura ajustável de coluna** (o arraste na borda do cabeçalho, como no Excel) — hook padrão
 * das tabelas do projeto.
 *
 * O consumidor passa os PADRÕES (as larguras que a tabela já tinha, vindas do registro de colunas
 * daquele painel) e recebe de volta a largura em vigor + os handlers do arraste. Nenhuma tabela
 * precisa saber de `pointermove`, de `localStorage` ou dos limites.
 *
 * ─── Decisões ──────────────────────────────────────────────────────────────────────────────────
 * • **Persiste por usuário e por tabela** no `localStorage` (`tabela:<id>:larguras`). É preferência
 *   visual, não dado — não vai ao banco. Toda leitura/escrita é protegida: em aba anônima, com
 *   cookies bloqueados ou cota estourada o acesso **lança**, e uma tabela não pode deixar de
 *   renderizar porque o navegador não quis guardar a largura de uma coluna.
 * • **Só o que foi mexido é salvo** (`larguraParaSalvar`): assim mudar um padrão no código chega a
 *   quem já usou a tela — o contrário congelaria o padrão antigo para sempre.
 * • **O arraste não passa pelo estado do React a cada pixel.** Durante o movimento escrevemos a
 *   largura direto no `style` das células daquela coluna (via `data-coluna`), e só no `pointerup`
 *   confirmamos no estado. Sem isso, cada pixel arrastado re-renderiza a tabela inteira (centenas
 *   de linhas × dezenas de células) e o arraste engasga.
 */

/** Elemento de tabela marcado com `data-coluna="<key>"` recebe a largura ao vivo durante o arraste. */
export const ATRIBUTO_COLUNA = "data-coluna";
/** Célula de coluna destacada: `data-destaque="<cor>"` — a tinta sai do CSS (`index.css`). */
export const ATRIBUTO_DESTAQUE = "data-destaque";

/**
 * **Arrumação das colunas** (nov/2026): ordem, ocultas e destaque — o pedido do Mapa de Compras,
 * válido para toda tabela que use este hook. Mora aqui, junto das larguras, para a tabela adotar
 * com UMA chamada e para as duas preferências viverem lado a lado (`tabela:<id>:layout`).
 *
 * A tabela só precisa (1) desenhar as colunas por `grade.ordenar(registro)`, (2) passar `grade` ao
 * `ColunaCabecalho` (alça de arrastar + menu da coluna) e ao `EstadoDaGrade` (botão "Colunas" +
 * avisos). O destaque vem de graça pelo `propsDaColuna`.
 */
export interface GradeColunas {
  layout: LayoutColunas;
  /** Fixas (congeladas/identidade): não se movem nem somem. */
  fixas: ReadonlySet<string>;
  rotuloDe: (coluna: string) => string;
  /** Todas as colunas do registro na ordem do operador, ocultas incluídas (lista do "Colunas"). */
  ordemCompleta: string[];
  /** Os itens do registro na ordem do operador, sem as ocultas. É assim que a tabela desenha. */
  ordenar: <T extends { key: string }>(lista: readonly T[]) => T[];
  /** Mesma coisa para tabela que desenha por lista de chaves. */
  ordenarChaves: (chaves: readonly string[]) => string[];
  podeMover: (coluna: string) => boolean;
  mover: (coluna: string, alvo: string, lado: "antes" | "depois") => void;
  /** Um passo para a esquerda (−1) ou direita (+1) entre as VISÍVEIS (teclado e menu). */
  moverPasso: (coluna: string, passo: -1 | 1) => void;
  /** Vizinha visível móvel naquela direção existe? (desabilita "mover" na ponta). */
  temVizinha: (coluna: string, passo: -1 | 1) => boolean;
  ocultar: (coluna: string) => void;
  mostrar: (coluna: string) => void;
  mostrarTodas: () => void;
  destacar: (coluna: string, cor: CorDestaque | null) => void;
  corDe: (coluna: string) => CorDestaque | undefined;
  limparDestaques: () => void;
  restaurarOrdem: () => void;
}

export interface OpcoesGrade {
  /** Colunas que não se movem nem se ocultam (congeladas, identidade da linha). */
  fixas?: readonly string[];
  /** Rótulo de cada coluna — a lista do botão "Colunas" mostra também as ocultas, que não estão na tela. */
  rotulos?: Readonly<Record<string, string>>;
  /**
   * Colunas que NASCEM ocultas para quem nunca arrumou esta grade (o padrão da tela para todos). Quem
   * já arrumou fica com a sua arrumação; e, com esta opção, a arrumação é gravada mesmo quando volta
   * a "tudo visível" — senão a próxima visita leria "nada salvo" e esconderia as colunas de novo.
   */
  ocultasPadrao?: readonly string[];
}

export interface ArrasteColuna {
  /** Começa o arraste desta coluna. Ligar no `onPointerDown` do puxador. */
  iniciar: (coluna: string, evento: React.PointerEvent<HTMLElement>) => void;
  /** Ajuste fino pelo teclado (setas), para quem não usa mouse. */
  ajustar: (coluna: string, delta: number) => void;
  /** Devolve UMA coluna ao padrão (duplo clique no puxador). */
  restaurarColuna: (coluna: string) => void;
  /**
   * Largura mínima para o CABEÇALHO aparecer inteiro (medida pelo `ColunaCabecalho`). A coluna
   * nunca fica abaixo dela — nem pelo padrão, nem pelo salvo, nem pelo arraste.
   */
  registrarPiso: (coluna: string, px: number) => void;
}

export interface UseLarguraColunas {
  /** Largura em vigor de cada coluna (a declarada: padrão + ajuste do operador). */
  larguras: LarguraColunas;
  /**
   * Largura **REAL medida no DOM**, com a declarada como reserva.
   *
   * ⚠️ Use esta — nunca a declarada — para calcular o `left` de colunas CONGELADAS. Em
   * `table-layout: auto` o navegador dá à coluna o que o conteúdo pedir, então declarado e
   * renderizado divergem o tempo todo. Somar o declarado para achar o `left` produz um offset maior
   * que a posição real, e o `sticky` **empurra a coluna seguinte para a direita**: é o vão que
   * aparecia ao encurtar uma coluna (set/2026).
   */
  larguraReal: LarguraColunas;
  /**
   * Posição (px) de cada coluna na linha de cabeçalho, MEDIDA. Use no `left` das colunas
   * congeladas: `left` igual à posição natural prende no lugar e nunca empurra a coluna seguinte.
   */
  offsetReal: LarguraColunas;
  /**
   * Ref de callback do container da tabela — liga a medição. Obrigatória em tabela com coluna
   * **congelada** (o `left` depende da largura real); nas demais, opcional.
   */
  refDaTabela: (el: HTMLElement | null) => void;
  /** Largura de uma coluna (cai no padrão se a chave não existir). */
  larguraDe: (coluna: string) => number;
  /** `style` pronto para o `<th>`/`<td>`: trava a largura nos três eixos. */
  estiloDe: (coluna: string) => React.CSSProperties;
  /**
   * Tudo que uma célula precisa, para **espalhar**: o `data-coluna` (que o arraste usa para pintar
   * ao vivo) e o `style` da largura. Evita a dupla `{...{ [ATRIBUTO_COLUNA]: k }} style={…}`
   * repetida em cada `<th>` e `<td>` de cada painel.
   *
   *     <th {...col.propsDaColuna("custo")} className="relative sticky top-0 …">
   */
  propsDaColuna: (coluna: string) => { style: React.CSSProperties } & Record<string, unknown>;
  arraste: ArrasteColuna;
  /** Alguma coluna foi ajustada? Liga o botão "Restaurar larguras". */
  ajustada: boolean;
  /** Devolve TODAS as colunas ao padrão e limpa o que estava salvo. */
  restaurarTudo: () => void;
  /** Ordem, ocultas e destaque (ver `GradeColunas`). */
  grade: GradeColunas;
}

/** Lê o que está salvo, tolerando ausência, JSON quebrado e acesso negado. */
function lerSalvas(chave: string): Record<string, unknown> | null {
  try {
    const cru = window.localStorage.getItem(chave);
    if (!cru) return null;
    const obj: unknown = JSON.parse(cru);
    return obj && typeof obj === "object" ? (obj as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function useLarguraColunas(
  tabelaId: string,
  padroes: LarguraColunas,
  opcoes: OpcoesGrade = {},
): UseLarguraColunas {
  const chave = `tabela:${tabelaId}:larguras`;
  /* `padroes` costuma ser um objeto novo a cada render (vem de um `.map` do registro). Guardamos a
     referência estável para os efeitos não dispararem em loop. */
  const padroesRef = useRef(padroes);
  padroesRef.current = padroes;

  const [larguras, setLarguras] = useState<LarguraColunas>(() =>
    mesclarLarguras(padroes, typeof window === "undefined" ? null : lerSalvas(chave)),
  );

  /* Padrão novo no código (coluna acrescentada, largura alterada) entra sem perder o ajuste do
     operador nas outras — a mesclagem é sempre padrão + salvo. */
  useEffect(() => {
    setLarguras((atuais) => {
      const base = mesclarLarguras(padroesRef.current, larguraParaSalvar(padroesRef.current, atuais));
      return JSON.stringify(base) === JSON.stringify(atuais) ? atuais : base;
    });
  }, [Object.keys(padroes).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const persistir = useCallback(
    (proximas: LarguraColunas) => {
      try {
        const salvar = larguraParaSalvar(padroesRef.current, proximas);
        if (Object.keys(salvar).length === 0) window.localStorage.removeItem(chave);
        else window.localStorage.setItem(chave, JSON.stringify(salvar));
      } catch {
        /* Sem persistência o ajuste vale só nesta visita — degradar é melhor que quebrar. */
      }
    },
    [chave],
  );

  /**
   * Piso de cada coluna: o que o cabeçalho precisa para não truncar nem invadir a vizinha.
   * Estado (redesenha quando muda) + ref (lido no arraste, fora do ciclo do React).
   */
  const [pisos, setPisos] = useState<LarguraColunas>({});
  const pisosRef = useRef(pisos);
  pisosRef.current = pisos;
  const comPiso = useCallback(
    (coluna: string, px: number) => Math.max(px, pisosRef.current[coluna] ?? 0),
    [],
  );
  const registrarPiso = useCallback((coluna: string, px: number) => {
    setPisos((atuais) => (atuais[coluna] === px ? atuais : { ...atuais, [coluna]: px }));
  }, []);

  const aplicar = useCallback(
    (coluna: string, px: number) => {
      setLarguras((atuais) => {
        const padrao = padroesRef.current[coluna];
        if (padrao == null) return atuais;
        const proxima = comPiso(coluna, limitarLargura(px, padrao));
        if (atuais[coluna] === proxima) return atuais;
        const proximas = { ...atuais, [coluna]: proxima };
        persistir(proximas);
        return proximas;
      });
    },
    [persistir, comPiso],
  );

  /**
   * Pinta a largura direto no DOM durante o arraste (sem passar pelo React).
   *
   * Alcança `<th>` e `<td>` pelo `data-coluna`, que é o mesmo atributo que o `estiloDe` marca —
   * então quem adota o hook não precisa fazer nada além de usar os dois.
   */
  const pintarAoVivo = useCallback((coluna: string, px: number) => {
    const seletor = `[${ATRIBUTO_COLUNA}="${CSS.escape(coluna)}"]`;
    document.querySelectorAll<HTMLElement>(seletor).forEach((el) => {
      el.style.width = `${px}px`;
      el.style.minWidth = `${px}px`;
      el.style.maxWidth = `${px}px`;
    });
  }, []);

  /** Remove a pintura inline da coluna — o `style` do React volta a mandar. */
  const limparPintura = useCallback((coluna: string) => {
    const seletor = `[${ATRIBUTO_COLUNA}="${CSS.escape(coluna)}"]`;
    document.querySelectorAll<HTMLElement>(seletor).forEach((el) => {
      el.style.removeProperty("width");
      el.style.removeProperty("min-width");
      el.style.removeProperty("max-width");
    });
  }, []);

  const iniciar = useCallback(
    (coluna: string, evento: React.PointerEvent<HTMLElement>) => {
      const padrao = padroesRef.current[coluna];
      if (padrao == null) return;
      /* O puxador vive dentro do `<th>`, que ordena ao clicar: sem isto, todo arraste terminaria
         reordenando a tabela. */
      evento.preventDefault();
      evento.stopPropagation();

      const alvo = evento.currentTarget;
      const xInicial = evento.clientX;

      /**
       * Ponto de partida = a largura **REAL na tela**, medida agora — não a do estado.
       *
       * ⚠️ As duas divergem o tempo todo: com `table-layout: auto` + `min-w-full`, o navegador
       * **estica** as colunas para preencher o container, então uma coluna configurada em 220px
       * pode estar renderizando 320. Partir do valor do estado fazia a coluna SALTAR no primeiro
       * movimento, e o operador tinha de arrastar compensando a diferença — era o "aumenta sozinho
       * quando eu pressiono" (set/2026).
       */
      const larguraInicial = Math.round(
        alvo.closest<HTMLElement>("th")?.getBoundingClientRect().width ?? padrao,
      );
      let ultima = larguraInicial;
      let moveu = false;

      /* ⚠️ NADA é pintado aqui. Uma tentativa anterior "congelava" a coluna na largura medida já no
         pointerdown, para garantir zero degrau — mas isso fazia a coluna MUDAR DE TAMANHO NO CLIQUE,
         antes de qualquer arraste (set/2026). O degrau já está resolvido pela base: como
         `larguraInicial` é a largura REAL medida agora, o primeiro movimento pinta
         `medida + ~0` — ou seja, o mesmo tamanho que já está na tela. */
      arrastando.current = true;

      const mover = (e: PointerEvent) => {
        const delta = e.clientX - xInicial;
        /* Tolerância de 3px: mão trêmula no clique não conta como arraste (e não grava largura). */
        if (!moveu && Math.abs(delta) < 3) return;
        moveu = true;
        ultima = comPiso(coluna, limitarLargura(larguraInicial + delta, padrao));
        pintarAoVivo(coluna, ultima);
      };
      const soltar = () => {
        window.removeEventListener("pointermove", mover);
        window.removeEventListener("pointerup", soltar);
        window.removeEventListener("pointercancel", soltar);
        document.body.style.removeProperty("cursor");
        document.body.style.removeProperty("user-select");
        arrastando.current = false;
        /* Clique sem arraste é NO-OP: devolve a pintura ao React em vez de gravar como largura
           escolhida a que o navegador tinha esticado. */
        if (moveu) aplicar(coluna, ultima);
        else limparPintura(coluna);
        /* Uma medição depois que o layout assentou — é ela que reposiciona o `left` das colunas
           congeladas seguintes. O quadro seguinte já basta; o observer cobre o resto. */
        requestAnimationFrame(() => remedir.current());
      };

      /* Cursor e seleção travados no BODY: sem isso, arrastar rápido para fora do puxador troca o
         cursor e começa a selecionar o texto das células. */
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", mover);
      window.addEventListener("pointerup", soltar);
      window.addEventListener("pointercancel", soltar);
    },
    [aplicar, pintarAoVivo, limparPintura, comPiso],
  );

  const ajustar = useCallback(
    (coluna: string, delta: number) => {
      const atual = larguras[coluna] ?? padroesRef.current[coluna];
      if (atual == null) return;
      aplicar(coluna, atual + delta);
    },
    [aplicar, larguras],
  );

  const restaurarColuna = useCallback(
    (coluna: string) => {
      const padrao = padroesRef.current[coluna];
      if (padrao != null) aplicar(coluna, padrao);
    },
    [aplicar],
  );

  const restaurarTudo = useCallback(() => {
    setLarguras({ ...padroesRef.current });
    try {
      window.localStorage.removeItem(chave);
    } catch {
      /* idem: preferência não persistida não é erro de tela. */
    }
  }, [chave]);

  /**
   * Mede as colunas de verdade (o `<th>` de cada `data-coluna`) e mantém o mapa atualizado.
   *
   * Um `ResizeObserver` por cabeçalho: cobre o arraste, a troca de janela, a mudança de fonte e o
   * próprio dado mudando de tamanho — sem `setInterval` e sem medir a cada render.
   */
  const [medidas, setMedidas] = useState<LarguraColunas>({});
  /**
   * Arrastando agora? Enquanto sim, NÃO medimos.
   *
   * A pintura ao vivo muda a largura a cada pixel, e cada mudança acordaria o `ResizeObserver` →
   * `setState` → re-render da tabela inteira (centenas de linhas × dezenas de células). Seria
   * exatamente o engasgo que a pintura direta no DOM existe para evitar. A medição definitiva vem
   * no soltar, quando o estado muda uma vez só.
   */
  const arrastando = useRef(false);
  /** Releitura sob demanda (usada no fim do arraste, quando a medição volta a ser permitida). */
  const raizRef = useRef<HTMLElement | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  const [offsets, setOffsets] = useState<LarguraColunas>({});

  /**
   * Mede a linha de cabeçalho: a **largura** de cada coluna e o **offset acumulado** até ela.
   *
   * ⚠️ Percorre TODAS as células da linha, não só as que têm `data-coluna` — a coluna de seleção e
   * qualquer outra sem registro também ocupam espaço e entram na soma. Foi aí que a versão anterior
   * errou: ela partia de uma constante (`SELECTION_COLUMN_WIDTH`) e somava só as colunas
   * congeladas, então bastava a realidade divergir um pouco para o `left` ficar **maior que a
   * posição natural** — e `position: sticky` com `left` grande demais **empurra** a coluna para a
   * direita. Era o vão entre Produto e Fornecedor (set/2026), reproduzido em laboratório.
   *
   * A largura medida é confiável: o deslocamento do sticky muda a POSIÇÃO pintada, nunca a largura.
   * Por isso somamos larguras em vez de ler `offsetLeft` — que vem contaminado pelo próprio sticky
   * (medido: realimentava e o valor derivava a cada leitura).
   */
  const medirAgora = useCallback(() => {
    const raiz = raizRef.current;
    if (!raiz || arrastando.current) return;
    const linha = raiz.querySelector("thead tr");
    if (!linha) return;

    const larguras: LarguraColunas = {};
    const desloc: LarguraColunas = {};
    let acumulado = 0;
    for (const celula of Array.from(linha.children)) {
      const largura = (celula as HTMLElement).getBoundingClientRect().width;
      const coluna = celula.getAttribute(ATRIBUTO_COLUNA);
      if (coluna) {
        larguras[coluna] = Math.round(largura);
        desloc[coluna] = Math.round(acumulado);
      }
      acumulado += largura;
    }
    if (Object.keys(larguras).length === 0) return;

    setMedidas((a) => (JSON.stringify(a) === JSON.stringify(larguras) ? a : larguras));
    setOffsets((a) => (JSON.stringify(a) === JSON.stringify(desloc) ? a : desloc));
  }, []);
  const remedir = useRef(medirAgora);
  remedir.current = medirAgora;

  /**
   * **Ref de callback** da tabela — é assim que a medição começa, e não por `useEffect`.
   *
   * ⚠️ Foi por aqui que a primeira tentativa falhou (set/2026): um `useEffect` com o container em
   * dependência roda na MONTAGEM, quando o painel ainda está em "Carregando..." e não existe
   * `<th>` nenhum. Ele saía sem medir e **nunca mais rodava**, porque a chegada dos dados não muda
   * dependência alguma — o painel seguia com a largura declarada, que é justamente o que produz o
   * vão. A ref de callback dispara quando o elemento entra e sai do DOM, que é exatamente o momento
   * certo.
   */
  const refDaTabela = useCallback(
    (el: HTMLElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      raizRef.current = el;
      if (!el || typeof ResizeObserver === "undefined") return;

      /* Observa cada cabeçalho: cobre o arraste, o container mudando de tamanho e o dado novo
         pedindo mais espaço — sem varrer o DOM a cada render. */
      const observer = new ResizeObserver(() => medirAgora());
      el.querySelectorAll<HTMLElement>(`th[${ATRIBUTO_COLUNA}]`).forEach((th) => observer.observe(th));
      observerRef.current = observer;
      medirAgora();
    },
    [medirAgora],
  );

  useEffect(() => () => observerRef.current?.disconnect(), []);

  /** Medido quando há medida; declarado enquanto não houver (primeiro render, SSR). */
  const larguraReal = useMemo<LarguraColunas>(
    () => ({ ...larguras, ...medidas }),
    [larguras, medidas],
  );

  /**
   * Posição de cada coluna na linha, medida. É o que deve alimentar o `left` de coluna
   * **congelada**: com `left` exatamente igual à posição natural, o sticky prende no lugar certo e
   * nunca empurra. Vazio enquanto não houver medição — aí o painel usa o cálculo antigo.
   */
  const offsetReal = offsets;

  /* `pisos` entra nas dependências: é o que redesenha a coluna quando o cabeçalho pede mais espaço. */
  const larguraDe = useCallback(
    (coluna: string) => Math.max(larguras[coluna] ?? padroesRef.current[coluna] ?? 120, pisos[coluna] ?? 0),
    [larguras, pisos],
  );

  const estiloDe = useCallback(
    (coluna: string): React.CSSProperties => {
      const px = larguraDe(coluna);
      /* Os TRÊS eixos: só `minWidth` (como era antes) deixa a coluna crescer com o conteúdo e o
         arraste nunca encolhe de verdade. */
      return { width: px, minWidth: px, maxWidth: px };
    },
    [larguraDe],
  );

  /* Objeto estável: ele vai para todo `ColunaCabecalho`, e um objeto novo a cada render faria cada
     cabeçalho remedir a cada render. */
  const arraste = useMemo<ArrasteColuna>(
    () => ({ iniciar, ajustar, restaurarColuna, registrarPiso }),
    [iniciar, ajustar, restaurarColuna, registrarPiso],
  );

  const ajustada = useMemo(
    () => Object.keys(larguraParaSalvar(padroesRef.current, larguras)).length > 0,
    [larguras],
  );

  /* ─────────────── Arrumação: ordem, ocultas, destaque ─────────────── */

  const chaveLayout = `tabela:${tabelaId}:layout`;
  const assinaturaChaves = Object.keys(padroes).join("|");
  const fixasTexto = (opcoes.fixas ?? []).join("|");
  const fixas = useMemo<ReadonlySet<string>>(() => new Set(fixasTexto ? fixasTexto.split("|") : []), [fixasTexto]);
  const rotulosRef = useRef(opcoes.rotulos);
  rotulosRef.current = opcoes.rotulos;

  const temOcultasPadrao = (opcoes.ocultasPadrao?.length ?? 0) > 0;
  const [layout, setLayout] = useState<LayoutColunas>(() =>
    typeof window === "undefined"
      ? LAYOUT_PADRAO
      : normalizarLayout(
          lerSalvas(chaveLayout) ?? { ocultas: opcoes.ocultasPadrao ?? [] },
          Object.keys(padroes),
          new Set(opcoes.fixas ?? []),
        ),
  );
  /* Registro mudou (coluna nova/removida): renormaliza sem perder a arrumação do resto. */
  useEffect(() => {
    setLayout((atual) => {
      const n = normalizarLayout(atual, assinaturaChaves.split("|"), fixas);
      return JSON.stringify(n) === JSON.stringify(atual) ? atual : n;
    });
  }, [assinaturaChaves, fixas]);

  const gravarLayout = useCallback(
    (proximo: LayoutColunas) => {
      try {
        const vazio =
          proximo.ordem.length === 0 && proximo.ocultas.length === 0 && Object.keys(proximo.destaques).length === 0;
        if (vazio && !temOcultasPadrao) window.localStorage.removeItem(chaveLayout);
        else window.localStorage.setItem(chaveLayout, JSON.stringify(proximo));
      } catch {
        /* Preferência não persistida vale só nesta visita. */
      }
    },
    [chaveLayout, temOcultasPadrao],
  );
  const mudarLayout = useCallback(
    (f: (atual: LayoutColunas) => LayoutColunas) =>
      setLayout((atual) => {
        const proximo = f(atual);
        if (proximo === atual) return atual;
        gravarLayout(proximo);
        return proximo;
      }),
    [gravarLayout],
  );

  const ordemCompleta = useMemo(
    () => ordenarColunas(assinaturaChaves.split("|"), layout.ordem, fixas),
    [assinaturaChaves, layout.ordem, fixas],
  );
  /** A última lista visível desenhada — base do "mover um passo" (vizinha na TELA, não no registro). */
  const visiveisRef = useRef<string[]>([]);

  const grade = useMemo<GradeColunas>(() => {
    const padraoChaves = assinaturaChaves.split("|");
    const mover = (coluna: string, alvo: string, lado: "antes" | "depois") =>
      mudarLayout((a) => {
        const ordenadas = ordenarColunas(padraoChaves, a.ordem, fixas);
        const ordem = moverColuna(ordenadas, padraoChaves, coluna, alvo, lado, fixas);
        return JSON.stringify(ordem) === JSON.stringify(a.ordem) ? a : { ...a, ordem };
      });
    const vizinha = (coluna: string, passo: -1 | 1) => {
      const vis = visiveisRef.current.filter((k) => !fixas.has(k));
      const i = vis.indexOf(coluna);
      return i < 0 ? undefined : vis[i + passo];
    };
    const ordenarChaves = (chaves: readonly string[]) => {
      const vis = colunasVisiveis(chaves, layout, fixas);
      visiveisRef.current = vis;
      return vis;
    };
    return {
      layout,
      fixas,
      rotuloDe: (c) => rotulosRef.current?.[c] ?? c,
      ordemCompleta,
      ordenar: <T extends { key: string }>(lista: readonly T[]) => {
        const porChave = new Map(lista.map((i) => [i.key, i] as const));
        return ordenarChaves(lista.map((i) => i.key)).map((k) => porChave.get(k)!);
      },
      ordenarChaves,
      podeMover: (c) => !fixas.has(c) && c in padroesRef.current,
      mover,
      moverPasso: (coluna, passo) => {
        const alvo = vizinha(coluna, passo);
        if (alvo) mover(coluna, alvo, passo < 0 ? "antes" : "depois");
      },
      temVizinha: (coluna, passo) => vizinha(coluna, passo) != null,
      ocultar: (c) => {
        if (fixas.has(c) || !(c in padroesRef.current)) return;
        mudarLayout((a) => (a.ocultas.includes(c) ? a : { ...a, ocultas: [...a.ocultas, c] }));
      },
      mostrar: (c) =>
        mudarLayout((a) => (a.ocultas.includes(c) ? { ...a, ocultas: a.ocultas.filter((k) => k !== c) } : a)),
      mostrarTodas: () => mudarLayout((a) => (a.ocultas.length ? { ...a, ocultas: [] } : a)),
      destacar: (c, cor) =>
        mudarLayout((a) => {
          if ((a.destaques[c] ?? null) === cor) return a;
          const destaques = { ...a.destaques };
          if (cor) destaques[c] = cor;
          else delete destaques[c];
          return { ...a, destaques };
        }),
      corDe: (c) => layout.destaques[c],
      limparDestaques: () => mudarLayout((a) => (Object.keys(a.destaques).length ? { ...a, destaques: {} } : a)),
      restaurarOrdem: () => mudarLayout((a) => (a.ordem.length ? { ...a, ordem: [] } : a)),
    };
  }, [layout, fixas, ordemCompleta, assinaturaChaves, mudarLayout]);

  /* Ordem/ocultas mudaram: a posição das colunas mudou, e o `left` das congeladas depende dela. Os
     cabeçalhos novos também precisam entrar no observer (eram outros `<th>`). */
  useEffect(() => {
    const raiz = raizRef.current;
    if (raiz && observerRef.current) {
      raiz.querySelectorAll<HTMLElement>(`th[${ATRIBUTO_COLUNA}]`).forEach((th) => observerRef.current!.observe(th));
    }
    requestAnimationFrame(() => remedir.current());
  }, [layout.ordem, layout.ocultas]);

  const propsDaColuna = useCallback(
    (coluna: string) => {
      const cor = layout.destaques[coluna];
      return cor
        ? { [ATRIBUTO_COLUNA]: coluna, [ATRIBUTO_DESTAQUE]: cor, style: estiloDe(coluna) }
        : { [ATRIBUTO_COLUNA]: coluna, style: estiloDe(coluna) };
    },
    [estiloDe, layout.destaques],
  );

  return {
    larguras,
    larguraReal,
    offsetReal,
    refDaTabela,
    larguraDe,
    estiloDe,
    propsDaColuna,
    arraste,
    ajustada,
    restaurarTudo,
    grade,
  };
}
