import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ehAutoAtendimento,
  exigeAvaliacao,
  podeConcluir,
  statusAoResolver,
} from "@shared/suporteFluxo";

const FELIPE = 7;
const CARLOS = 9;

describe("auto-atendimento", () => {
  it("é quando o criador é o próprio responsável", () => {
    expect(ehAutoAtendimento({ createdById: FELIPE, assignedToId: FELIPE })).toBe(true);
    expect(ehAutoAtendimento({ createdById: FELIPE, assignedToId: CARLOS })).toBe(false);
  });

  it("chamado SEM responsável não é auto-atendimento", () => {
    /* Ninguém pegou ainda — é fluxo normal esperando alguém, não registro de atividade. */
    expect(ehAutoAtendimento({ createdById: FELIPE, assignedToId: null })).toBe(false);
  });

  it("lê os dados, não o papel: admin abrindo para outro admin segue o fluxo normal", () => {
    const paraOutro = { createdById: FELIPE, assignedToId: CARLOS };
    expect(ehAutoAtendimento(paraOutro)).toBe(false);
    expect(exigeAvaliacao(paraOutro)).toBe(true);
    expect(statusAoResolver(paraOutro)).toBe("Resolvido / Aguardando Validação");
  });
});

describe("resolver", () => {
  it("auto-atendimento fecha DIRETO, sem passar por validação", () => {
    /* Sem isto o chamado cai num limbo que ninguém pode destravar. */
    expect(statusAoResolver({ createdById: FELIPE, assignedToId: FELIPE })).toBe("Concluído");
  });

  it("fluxo normal propõe a resolução e espera o solicitante", () => {
    expect(statusAoResolver({ createdById: FELIPE, assignedToId: CARLOS })).toBe(
      "Resolvido / Aguardando Validação",
    );
  });

  it("auto-atendimento não exige avaliação", () => {
    expect(exigeAvaliacao({ createdById: FELIPE, assignedToId: FELIPE })).toBe(false);
  });
});

describe("quem conclui", () => {
  it("só o solicitante — inclusive quando ele é admin", () => {
    /* Trava a regressão: a regra antiga era "admin não conclui", e prendia o chamado que o
       próprio admin havia aberto. */
    const chamado = { createdById: FELIPE, assignedToId: CARLOS };
    expect(podeConcluir(chamado, FELIPE)).toBe(true);
    expect(podeConcluir(chamado, CARLOS)).toBe(false);
  });

  it("no auto-atendimento o solicitante é o próprio atendente", () => {
    const chamado = { createdById: FELIPE, assignedToId: FELIPE };
    expect(podeConcluir(chamado, FELIPE)).toBe(true);
    expect(podeConcluir(chamado, CARLOS)).toBe(false);
  });
});

describe("categoria do chamado — correção pelo admin (nov/2026)", () => {
  /**
   * Varreduras do FONTE: a regra vive no router (não há função pura para exercitar sem banco), e
   * os dois modos de falhar são silenciosos — a tela continua funcionando nos dois.
   */
  const router = readFileSync(join(__dirname, "routers.ts"), "utf8");

  it("trava: o SERVIDOR recusa a troca de categoria de quem não é admin", () => {
    /* Sem a checagem, o campo só some da tela: o endpoint exige `suporte` + Editar, e qualquer
       editor de chamado mudaria a categoria por chamada direta — e ela alimenta os Indicadores. */
    expect(router).toMatch(/mudouCategoria && !isAdmin\)\s*\{\s*throw new TRPCError\(\{\s*code: 'FORBIDDEN'/);
  });

  it("trava: a troca vai para o histórico e para a cópia da avaliação", () => {
    expect(router).toContain('type: "category_change"');
    expect(router).toContain("atualizarCategoriaDasAvaliacoes(id, input.category!)");
  });

  it("trava: o tipo 'category_change' existe no schema E no script que o cria no banco", () => {
    /* O Drizzle só declara o enum; quem o cria no MySQL é o apply-schema. Declarado num e não no
       outro, o insert da atividade estoura em produção ao trocar a categoria. */
    const schema = readFileSync(join(__dirname, "..", "drizzle", "schema.ts"), "utf8");
    const script = readFileSync(join(__dirname, "scripts", "suporte", "apply-schema.mjs"), "utf8");
    const doEnum = (fonte: string, inicio: string) =>
      [...fonte.slice(fonte.indexOf(inicio)).split("]")[0]!.matchAll(/["']([a-z_]+)["']/g)].map(
        (m) => m[1],
      );
    const noSchema = doEnum(schema, 'mysqlEnum("type", ["status_change"').slice(1); // 1º é "type"
    const noScript = doEnum(script, "const TIPOS_ATIVIDADE = [");
    expect(noSchema).toContain("category_change");
    expect(noScript).toEqual(noSchema);
  });
});

describe("setor do chamado = setor de quem abre (nov/2026)", () => {
  /*
   * O setor era escolhido na abertura e a operação o lia como DESTINO ("TI"), então o "Por setor"
   * dos Indicadores contava para onde o chamado ia, não quem pedia (dev: 148 de 249 divergiam do
   * setor do solicitante). Agora o servidor grava o setor do cadastro e o campo não é editável.
   * As travas leem o FONTE do router porque a falha é silenciosa: com o campo de volta no input,
   * a tela segue funcionando e o indicador volta a contar o destino.
   */
  const router = readFileSync(join(__dirname, "routers.ts"), "utf8");
  /** O objeto do `.input(...)` da procedure cuja mutation contém `ancora`. */
  const inputDe = (ancora: string) => {
    const i = router.indexOf(ancora);
    expect(i, `âncora "${ancora}" não encontrada no router`).toBeGreaterThan(0);
    const mutation = router.lastIndexOf(".mutation(", i);
    return router.slice(router.lastIndexOf(".input(z.object({", mutation), mutation);
  };

  it("trava: tickets.create NÃO aceita setor do cliente e grava o do cadastro", () => {
    const ancora = "const ticket = await db.createTicket({";
    expect(inputDe(ancora)).not.toMatch(/\bdepartmentId\s*:/);
    const insert = router.slice(router.indexOf(ancora), router.indexOf("});", router.indexOf(ancora)));
    expect(insert).toContain("departmentId: ctx.user.departmentId ?? null");
  });

  it("trava: tickets.update NÃO aceita troca de setor", () => {
    const entrada = inputDe("const mudouCategoria");
    expect(entrada).toContain("status: z.enum("); // o recorte é mesmo o input do update
    expect(entrada).not.toMatch(/\bdepartmentId\s*:/);
  });
});
