/**
 * Selo **"Aguardando &lt;setor&gt;"** — de quem é a bola no chamado.
 *
 * ⚠️ Este arquivo já existiu como teste de fachada: ele declarava `let waitingForDepartment` no
 * corpo do `it`, reimplementava o `if` ali dentro e afirmava sobre a própria cópia — sem importar
 * uma linha do código de produção. Pior: afirmava sobre os status **"Resolvido"** e **"Fechado"**,
 * que não existem neste sistema (o enum é `STATUS_CHAMADO`). Passava verde enquanto o servidor
 * fazia o oposto do que ele dizia, e foi assim que um chamado concluído chegou à tela do operador
 * exibindo um "Aguardando Compras" pulsante.
 *
 * Agora ele testa `shared/suporteFluxo.ts`, que é de onde as três pontas (servidor, lista e modal)
 * leem a mesma regra.
 */
import { describe, expect, it } from "vitest";

import { STATUS_CHAMADO } from "../shared/suporteIndicadores";
import {
  STATUS_SEM_AGUARDO,
  mostraAguardandoRetorno,
  statusComportaAguardo,
} from "../shared/suporteFluxo";

describe("aguardando retorno — colunas no schema", () => {
  it("o chamado guarda o setor aguardado e quem respondeu por último", async () => {
    const { tickets } = await import("../drizzle/schema");
    expect(tickets.waitingForDepartment.name).toBe("waitingForDepartment");
    expect(tickets.lastRespondentRole.name).toBe("lastRespondentRole");
    expect(tickets.lastRespondentId.name).toBe("lastRespondentId");
    expect(tickets.lastRespondentName.name).toBe("lastRespondentName");
  });
});

describe("statusComportaAguardo", () => {
  it("chamado concluído não aguarda ninguém", () => {
    /* O caso que chegou à tela: encerrado e avaliado, mas com o selo laranja pulsando. */
    expect(statusComportaAguardo("Concluído")).toBe(false);
  });

  it("chamado estacionado com terceiro sai do pingue-pongue", () => {
    expect(statusComportaAguardo("Em Análise")).toBe(false);
    expect(statusComportaAguardo("Pendente ERP")).toBe(false);
  });

  it("chamado em andamento aguarda — é para isso que o selo existe", () => {
    expect(statusComportaAguardo("Novos")).toBe(true);
    expect(statusComportaAguardo("Em Andamento")).toBe(true);
    expect(statusComportaAguardo("Pendente Cliente")).toBe(true);
  });

  it("resolvido/aguardando validação aguarda: a bola está com o solicitante", () => {
    expect(statusComportaAguardo("Resolvido / Aguardando Validação")).toBe(true);
  });

  it("todo status da lista de exceção existe no enum do chamado", () => {
    /* Sem isto, a lista voltaria a falar de "Resolvido"/"Fechado" — status que não existem — e a
       regra inteira viraria decoração, como já foi. */
    for (const status of STATUS_SEM_AGUARDO) {
      expect(STATUS_CHAMADO).toContain(status);
    }
  });
});

describe("mostraAguardandoRetorno", () => {
  it("sem setor gravado não há selo, qualquer que seja o status", () => {
    expect(mostraAguardandoRetorno({ waitingForDepartment: null, status: "Em Andamento" })).toBe(
      false,
    );
  });

  it("mostra o selo enquanto alguém deve resposta", () => {
    expect(mostraAguardandoRetorno({ waitingForDepartment: "Compras", status: "Novos" })).toBe(true);
  });

  it("chamado concluído com a coluna suja NÃO mostra o selo", () => {
    /* Rede de segurança para os chamados que já foram encerrados ANTES desta correção: o servidor
       nunca limpou a coluna deles, e sem esta guarda o histórico inteiro seguiria pulsando. */
    expect(mostraAguardandoRetorno({ waitingForDepartment: "Compras", status: "Concluído" })).toBe(
      false,
    );
  });
});
