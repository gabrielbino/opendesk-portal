/**
 * Regras das imagens do chamado (`shared/suporteAnexos.ts`).
 *
 * O que os testes protegem: a lista fechada de formatos (com o SVG barrado de propósito), os
 * limites de tamanho e quantidade, e a identidade do nome de um print colado — que chega sempre
 * como "image.png" e sem isso viraria uma pilha de homônimos.
 */
import { describe, expect, it } from "vitest";

import {
  LIMITE_IMAGEM_MB,
  MAX_IMAGENS_POR_COMENTARIO,
  TIPOS_IMAGEM,
  ehImagem,
  extensaoDoMime,
  motivoParaRecusar,
  nomeDaImagemColada,
} from "@shared/suporteAnexos";

const MB = 1024 * 1024;

describe("formatos aceitos", () => {
  it("aceita os quatro formatos de imagem do portal", () => {
    for (const t of TIPOS_IMAGEM) expect(ehImagem(t)).toBe(true);
  });

  it("RECUSA SVG — é XML com script, servido pelo domínio do portal", () => {
    /* Trava de segurança: se alguém "melhorar" para `image/*`, este teste cai. */
    expect(ehImagem("image/svg+xml")).toBe(false);
    expect(motivoParaRecusar({ mime: "image/svg+xml", tamanho: 1024 })).toMatch(/não suportado/i);
  });

  it("recusa o que não é imagem", () => {
    for (const t of ["application/pdf", "text/html", "application/zip", "", null, undefined]) {
      expect(ehImagem(t)).toBe(false);
    }
  });

  it("tolera caixa e espaço no tipo declarado pelo navegador", () => {
    expect(ehImagem(" IMAGE/PNG ")).toBe(true);
  });
});

describe("extensão", () => {
  it("usa a extensão usual de cada tipo", () => {
    expect(extensaoDoMime("image/jpeg")).toBe("jpg");
    expect(extensaoDoMime("image/png")).toBe("png");
    expect(extensaoDoMime("image/webp")).toBe("webp");
  });

  it("tipo desconhecido não fica SEM extensão", () => {
    /* Arquivo sem extensão no storage não abre direito em lugar nenhum. */
    expect(extensaoDoMime("application/octet-stream")).toBe("png");
  });
});

describe("nome do print colado", () => {
  it("carimba data e hora, com a extensão do tipo", () => {
    const nome = nomeDaImagemColada(new Date(2026, 8, 14, 13, 45, 2, 7), "image/jpeg");
    expect(nome).toBe("colado-2026-09-14-134502-007.jpg");
  });

  it("duas colagens no mesmo segundo não colidem", () => {
    const a = nomeDaImagemColada(new Date(2026, 8, 14, 13, 45, 2, 10), "image/png");
    const b = nomeDaImagemColada(new Date(2026, 8, 14, 13, 45, 2, 250), "image/png");
    expect(a).not.toBe(b);
  });
});

describe("motivo para recusar", () => {
  it("deixa passar imagem dentro dos limites", () => {
    expect(motivoParaRecusar({ mime: "image/png", tamanho: 2 * MB }, 0)).toBeNull();
  });

  it("barra imagem acima do teto e DIZ qual é o teto", () => {
    const motivo = motivoParaRecusar({ mime: "image/png", tamanho: LIMITE_IMAGEM_MB * MB + 1 });
    expect(motivo).toContain(String(LIMITE_IMAGEM_MB));
  });

  it("o tamanho no limite exato passa", () => {
    expect(motivoParaRecusar({ mime: "image/png", tamanho: LIMITE_IMAGEM_MB * MB })).toBeNull();
  });

  it("barra a partir da enésima imagem", () => {
    expect(
      motivoParaRecusar({ mime: "image/png", tamanho: MB }, MAX_IMAGENS_POR_COMENTARIO - 1),
    ).toBeNull();
    expect(motivoParaRecusar({ mime: "image/png", tamanho: MB }, MAX_IMAGENS_POR_COMENTARIO)).toMatch(
      /Máximo/,
    );
  });

  it("a contagem é checada ANTES do formato — o motivo mais útil primeiro", () => {
    /* Com a lista cheia, dizer "formato não suportado" mandaria o operador converter um arquivo
       que não ia entrar de jeito nenhum. */
    const motivo = motivoParaRecusar({ mime: "application/pdf", tamanho: MB }, MAX_IMAGENS_POR_COMENTARIO);
    expect(motivo).toMatch(/Máximo/);
  });
});
