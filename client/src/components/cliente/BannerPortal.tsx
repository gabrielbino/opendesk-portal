import { useEffect, useState, type CSSProperties } from "react";

import { cn } from "@/lib/utils";

/*
 * Medidas das artes (nov/2026). O espaço acompanha a largura da página, então a arte é feita na
 * PROPORÇÃO, não no pixel:
 * - computador: 1600 × 140 (80:7, a faixa larga e baixa), exportada em 2x = 3200 × 280;
 * - celular: 1200 × 400 (3:1) — a faixa larga num celular de 375 px teria 30 px de altura e nenhum
 *   texto legível.
 * As duas proporções estão no `aspect-*` abaixo; mudar uma é mudar lá e aqui.
 */

/** O e-commerce da OpenDesk: destino padrão do clique (decisão de 17/11/2026). */
const LINK_ECOMMERCE = "https://opendesk.example/";

interface ArteDoBanner {
  id: string;
  /** Texto alternativo: o que a arte diz (leitor de tela e imagem que não carregou). */
  alt: string;
  /** Destino do clique; sem ele, o e-commerce (`LINK_ECOMMERCE`). */
  href?: string;
  /** Caminhos em `client/public` (ex.: `/banners-cliente/cadastro-desktop.webp`). */
  desktop: string;
  mobile: string;
  /**
   * Botão desenhado em código por cima da arte, no espaço que ela deixou vazio (o visual mora na
   * classe `botao-neon`, em `index.css`). Ser código, e não pixel, é o que permite o neon animado.
   */
  botao?: {
    rotulo: string;
    /** Endereço em letra pequena logo abaixo do botão. */
    endereco: string;
    desktop: PontoDoBotao;
    mobile: PontoDoBotao;
  };
}

/**
 * Onde o botão fica sobre a arte: `x`/`y` = centro do bloco (botão + endereço) em % da arte, `fonte`
 * = tamanho da letra em % da largura do banner (`cqw`). Tudo relativo ao banner, então o botão
 * acompanha a arte em qualquer largura de tela sem desalinhar.
 */
interface PontoDoBotao {
  x: number;
  y: number;
  fonte: number;
}

/**
 * As artes do carrossel, na ordem em que aparecem. Arte nova = 1 entrada aqui + os 2 arquivos em
 * `client/public/banners-cliente/`. Vazio = o espaço não aparece (nada de quadro vazio na tela).
 */
/* No OpenDesk de demonstração não há e-commerce a divulgar: lista vazia = o espaço não aparece.
   Para usar, inclua uma arte como no exemplo do tipo `ArteDoBanner` acima. */
const ARTES_DO_BANNER: ArteDoBanner[] = [];

const TROCA_MS = 7000;

/**
 * Banner clicável do topo do Portal do Cliente: leva ao e-commerce para cadastro e compra. Com mais de
 * uma arte vira carrossel — troca sozinho a cada 7 s, para quando o mouse ou o foco está nele e não
 * anima para quem pediu menos movimento no sistema.
 */
export default function BannerPortal() {
  const artes = ARTES_DO_BANNER;
  const [atual, setAtual] = useState(0);
  const [pausado, setPausado] = useState(false);
  const varias = artes.length > 1;

  useEffect(() => {
    if (!varias || pausado) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(() => setAtual((i) => (i + 1) % artes.length), TROCA_MS);
    return () => window.clearTimeout(t);
  }, [atual, varias, pausado, artes.length]);

  if (artes.length === 0) return null;

  return (
    <section
      aria-roledescription={varias ? "carrossel" : undefined}
      aria-label="Novidades da OpenDesk"
      className="relative overflow-hidden rounded-2xl border border-border bg-muted shadow-sm transition-shadow duration-300 hover:shadow-md"
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
    >
      <div className="@container relative aspect-[3/1] sm:aspect-[80/7]">
        {artes.map((a, i) => (
          <a
            key={a.id}
            href={a.href ?? LINK_ECOMMERCE}
            target="_blank"
            rel="noopener noreferrer"
            aria-hidden={i !== atual}
            tabIndex={i === atual ? 0 : -1}
            className={cn(
              "group absolute inset-0 block transition-opacity duration-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
              i === atual ? "opacity-100" : "pointer-events-none opacity-0",
            )}
          >
            <picture>
              <source media="(min-width: 640px)" srcSet={a.desktop} />
              <img
                src={a.mobile}
                alt={a.alt}
                loading={i === 0 ? "eager" : "lazy"}
                className="h-full w-full object-cover transition duration-500 ease-out group-hover:scale-[1.015] group-hover:brightness-[1.03] group-focus-visible:scale-[1.015] motion-reduce:transition-none motion-reduce:group-hover:scale-100 motion-reduce:group-focus-visible:scale-100"
              />
            </picture>
            {a.botao && <BotaoDaArte botao={a.botao} />}
          </a>
        ))}
      </div>

      {varias && (
        <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-black/25 px-2 py-1 backdrop-blur-sm">
          {artes.map((a, i) => (
            <button
              key={a.id}
              type="button"
              aria-label={`Mostrar a arte ${i + 1} de ${artes.length}`}
              aria-current={i === atual}
              onClick={() => setAtual(i)}
              className={cn("h-1.5 rounded-full bg-white transition-all", i === atual ? "w-5" : "w-1.5 opacity-60 hover:opacity-100")}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * O botão por cima da arte. Não é um `<button>`: o banner inteiro já é o link (área de clique
 * grande, sem link dentro de link), e o botão é o ponto que puxa o olhar. Por isso não recebe
 * clique (`pointer-events-none`) e reage ao passar o mouse e ao foco do próprio banner (`group`).
 */
function BotaoDaArte({ botao }: { botao: NonNullable<ArteDoBanner["botao"]> }) {
  const posicao = {
    "--botao-x": `${botao.mobile.x}%`,
    "--botao-y": `${botao.mobile.y}%`,
    "--botao-fonte": `${botao.mobile.fonte}cqw`,
    "--botao-x-sm": `${botao.desktop.x}%`,
    "--botao-y-sm": `${botao.desktop.y}%`,
    "--botao-fonte-sm": `${botao.desktop.fonte}cqw`,
  } as CSSProperties;

  return (
    <span
      style={posicao}
      className="pointer-events-none absolute left-[var(--botao-x)] top-[var(--botao-y)] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-[0.4em] font-['Montserrat','Poppins',sans-serif] text-[length:var(--botao-fonte)] sm:left-[var(--botao-x-sm)] sm:top-[var(--botao-y-sm)] sm:text-[length:var(--botao-fonte-sm)]"
    >
      <span className="botao-neon group-hover:-translate-y-[0.03em] group-hover:brightness-[1.07] group-focus-visible:-translate-y-[0.03em] group-focus-visible:brightness-[1.07]">
        {botao.rotulo}
        <span aria-hidden="true">&nbsp;→</span>
      </span>
      <span aria-hidden="true" className="text-[0.7em] font-semibold tracking-[0.02em] text-[#3E4C6E]">
        {botao.endereco}
      </span>
    </span>
  );
}
