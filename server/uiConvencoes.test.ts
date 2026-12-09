/**
 * Convenções de UI que só dá para garantir **varrendo o código-fonte** — travas, não testes de
 * comportamento. Cada uma quebra apontando `arquivo:linha`, para quem esbarrar já ver onde corrigir.
 *
 * É o lugar de convenções que o TypeScript não alcança: "use o componente X e não a API Y do
 * navegador". Convenção nova do mesmo tipo entra aqui, não em mais um arquivo de teste solto.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Todo `.ts`/`.tsx` de `client/src`, com o caminho e o conteúdo. */
function arquivosDoCliente(): { caminho: string; linhas: string[] }[] {
  const saida: { caminho: string; linhas: string[] }[] = [];
  const varrer = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      if (nome === "node_modules") continue;
      const caminho = join(dir, nome);
      if (statSync(caminho).isDirectory()) varrer(caminho);
      else if (nome.endsWith(".ts") || nome.endsWith(".tsx")) {
        saida.push({ caminho, linhas: readFileSync(caminho, "utf8").split(/\r?\n/) });
      }
    }
  };
  varrer(join("client", "src"));
  return saida;
}

describe("trava: confirmação de ação usa o componente do projeto, nunca o `confirm` do navegador", () => {
  /**
   * O `window.confirm` estava em **8 telas** em set/2026 (Tarefas do Dia, Excluir Projeto, Editar
   * Projeto, Grupos de Permissão, Produtos, Fornecedores, Comentários de Projeto, Usuários e
   * Comunicados) mesmo já sendo proibido no CLAUDE.md — porque ele custava um `if` e o
   * `ConfirmDialog` custava doze linhas de estado e JSX.
   *
   * Duas coisas resolveram: o gancho `useConfirmacao` (caminho certo virou o mais curto) e esta
   * trava. Sem ela, o atalho volta na próxima tela nova.
   *
   * Por que importa, além de estética: o `confirm` do navegador tem visual de sistema operacional,
   * não distingue ação destrutiva, **trava a aba** enquanto está aberto e não tem estado de
   * carregando — então a tela mente dizendo que excluiu antes de o servidor responder.
   */
  it("nenhum arquivo de `client/src` chama `confirm()`", () => {
    const suspeitos: string[] = [];

    for (const { caminho, linhas } of arquivosDoCliente()) {
      linhas.forEach((linha, i) => {
        /* `confirm(` como função global ou via `window.` — sem pegar `onConfirm`, `ConfirmDialog`
           nem `confirmacao.confirmar(`, que são justamente o caminho certo. */
        const chamaGlobal = /(^|[^.\w])confirm\s*\(/.test(linha);
        const chamaNoWindow = /\bwindow\s*\.\s*confirm\s*\(/.test(linha);
        if (chamaGlobal || chamaNoWindow) {
          suspeitos.push(`${caminho}:${i + 1} — ${linha.trim().slice(0, 110)}`);
        }
      });
    }

    expect(
      suspeitos,
      `Use \`useConfirmacao()\` (client/src/hooks/useConfirmacao.tsx) em vez do confirm do navegador:\n${suspeitos.join("\n")}`,
    ).toEqual([]);
  });

  it("a trava realmente morde", () => {
    /* Um teste que varre arquivos passa de graça quando o padrão está errado e nunca acha nada.
       Estes casos provam que ele acha o que deve — e que não acusa o caminho certo. */
    const pega = (linha: string) =>
      /(^|[^.\w])confirm\s*\(/.test(linha) || /\bwindow\s*\.\s*confirm\s*\(/.test(linha);

    expect(pega("if (confirm('Excluir?')) apagar();")).toBe(true);
    expect(pega("if (window.confirm('Excluir?')) apagar();")).toBe(true);
    expect(pega("  if (!confirm(`Excluir \"${nome}\"?`)) return;")).toBe(true);

    expect(pega("confirmacao.confirmar({ title: 'Excluir?' })")).toBe(false);
    expect(pega("onConfirm: () => excluir.mutateAsync({ id })")).toBe(false);
    expect(pega("<ConfirmDialog open={aberto} onConfirm={fn} />")).toBe(false);
  });
});

describe("trava: rodapé fixo de modal é faixa própria (DialogRodape), nunca `sticky bottom-0`", () => {
  /**
   * Out/2026, Monitor de Integrações: o rodapé Salvar/Cancelar/Excluir era `sticky bottom-0`
   * DENTRO da área que rola, e para encostar na borda precisava anular o padding do contêiner com
   * margem negativa (`-mb-4`, `-mb-4 sm:-mb-6`…). Cada modal tem o seu padding; quando a conta não
   * fechava, o conteúdo aparecia POR BAIXO do rodapé.
   *
   * O padrão é `DialogCorpo` (rola) + `DialogRodape` (faixa irmã, fora da rolagem) — e, para
   * formulário que mora dentro do corpo, `NoRodapeDaModal` + `DialogComRodape`/`DialogRodapeAlvo`.
   * A trava vale só em arquivos que usam a modal: em tabela, rodapé sticky é outra conversa.
   */
  const usaModal = (linhas: string[]) => linhas.some((l) => /from\s+["']@\/components\/ui\/dialog["']/.test(l));
  const ehComentario = (linha: string) => /^\s*(\/\/|\*|\/\*)/.test(linha);
  const pega = (linha: string) => !ehComentario(linha) && /\bsticky\b/.test(linha) && /\bbottom-0\b/.test(linha);

  it("nenhum arquivo com modal usa `sticky bottom-0`", () => {
    const falhas: string[] = [];
    for (const { caminho, linhas } of arquivosDoCliente()) {
      if (!usaModal(linhas)) continue;
      linhas.forEach((linha, i) => {
        if (pega(linha)) falhas.push(`${caminho}:${i + 1} — ${linha.trim().slice(0, 110)}`);
      });
    }
    expect(
      falhas,
      `Use DialogCorpo + DialogRodape (ou NoRodapeDaModal) de components/ui/dialog:\n${falhas.join("\n")}`,
    ).toEqual([]);
  });

  it("a trava realmente morde", () => {
    expect(pega(`<div className="sticky bottom-0 flex border-t bg-card">`)).toBe(true);
    expect(pega(`  className={cn("sticky -mx-4 bottom-0", rodapeClassName)}`)).toBe(true);
    expect(pega(` * não \`sticky bottom-0\` dentro dela`)).toBe(false);
    expect(pega(`<DialogRodape className="flex items-center justify-between">`)).toBe(false);
    expect(usaModal([`import { Dialog } from "@/components/ui/dialog";`])).toBe(true);
  });
});

describe("trava: CSS global não passa por cima da base das modais nem estica controles", () => {
  /**
   * Out/2026: o `index.css` tinha `@media (max-width: 640px) { [role="dialog"] { padding; margin;
   * overflow-y: auto } }` com `!important`. No celular ele devolvia o padding a toda modal com
   * `padded={false}` (cabeçalho e rodapé descolados da borda), deslocava a modal com a margem e
   * fazia a modal INTEIRA rolar junto com o corpo. Quem decide o layout da modal é
   * `components/ui/dialog.tsx`, que já é mobile-first.
   *
   * E a regra de toque de 44px (`pointer: coarse`) vale para todo `button` — o Switch do Radix é
   * um button, e sem a exceção virava um oval em pé.
   */
  const css = readFileSync(join("client", "src", "index.css"), "utf8");
  const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");

  it("nenhuma regra de `index.css` mira `[role=\"dialog\"]`", () => {
    expect(/\[role=["']?(alert)?dialog["']?\]/.test(semComentarios)).toBe(false);
  });

  it("switch, checkbox e radio estão fora do mínimo de 44px", () => {
    for (const slot of ["checkbox", "radio-group-item", "switch"]) {
      expect(semComentarios, `falta [data-slot="${slot}"] na exceção`).toContain(`[data-slot="${slot}"]`);
    }
  });
});

describe("trava: o ritmo do chat mora num registro, não espalhado nos componentes", () => {
  /**
   * Os intervalos de polling estavam escritos à mão em quatro componentes, cada um com o seu
   * número — era impossível responder "quanto o chat custa por usuário?" sem abrir os quatro e
   * somar. Número solto também é como voltam as divergências: duas consultas da MESMA conversa
   * rodando a 2s e 3s, entregando "está digitando" de um instante e mensagens de outro.
   *
   * O registro é `client/src/components/chat/intervalos.ts`, e é lá que cada valor tem o porquê
   * escrito ao lado.
   */
  it("nenhum componente de chat passa número cru em `refetchInterval`", () => {
    const alvos = [
      "ChatBoxWithQueue.tsx",
      "AdminChatView.tsx",
      "OperatorPanel.tsx",
      "ChatSuporteGlobal.tsx",
    ];
    const falhas: string[] = [];
    for (const { caminho, linhas } of arquivosDoCliente()) {
      if (!alvos.some((a) => caminho.endsWith(a))) continue;
      linhas.forEach((linha, i) => {
        // `refetchInterval: 3000` / `3_000` — o que passa é só identificador (INTERVALO_*).
        if (/refetchInterval:\s*[\d_]+/.test(linha)) {
          falhas.push(`${caminho}:${i + 1} — ${linha.trim()}`);
        }
      });
    }
    expect(falhas, `use os INTERVALO_* de components/chat/intervalos.ts:\n${falhas.join("\n")}`).toEqual([]);
  });

  /* A trava testa a si mesma: sem isto ela passaria de graça se o padrão de busca quebrasse. */
  it("a varredura reconhece um número cru quando existe", () => {
    expect(/refetchInterval:\s*[\d_]+/.test("    { refetchInterval: 2000 }")).toBe(true);
    expect(/refetchInterval:\s*[\d_]+/.test("{ refetchInterval: INTERVALO_CONVERSA }")).toBe(false);
  });
});

describe("trava: Shift+clique da seleção em lote não seleciona o texto da tabela", () => {
  /**
   * Shift+clique é também o gesto do navegador para "estender a seleção de texto": sem o
   * `semSelecaoDeTexto` no mesmo elemento, marcar um intervalo de linhas pintava de azul todos os
   * números entre os dois cliques (out/2026, nas 6 tabelas com seleção em lote). A trava exige que
   * todo arquivo que repassa `shiftKey` ao `toggle` da seleção também use o helper do hook.
   */
  const usaShiftNaSelecao = (linhas: string[]) =>
    linhas.some((l) => /\.toggle\([^)]*(e\.shiftKey|,\s*true\))/.test(l));

  it("toda tabela com Shift+clique usa `semSelecaoDeTexto`", () => {
    const faltando = arquivosDoCliente()
      .filter(({ linhas }) => usaShiftNaSelecao(linhas))
      .filter(({ linhas }) => !linhas.some((l) => l.includes("onMouseDown={semSelecaoDeTexto}")))
      .map(({ caminho }) => caminho);
    expect(
      faltando,
      `Ponha onMouseDown={semSelecaoDeTexto} (client/src/hooks/useRangeSelection.ts) no elemento que recebe o clique da seleção:\n${faltando.join("\n")}`,
    ).toEqual([]);
  });

  it("a trava realmente morde", () => {
    expect(usaShiftNaSelecao(["onClick={(e) => sel.toggle(id, e.shiftKey)}"])).toBe(true);
    expect(usaShiftNaSelecao(["onClick={() => sel.toggle(id)}"])).toBe(false);
  });
});
