import { beforeEach, describe, expect, it, vi } from "vitest";

/* A consulta é a única dependência; o teste controla o que ela devolve e quantas vezes é chamada. */
const fetchProdutosEstoque = vi.fn();
vi.mock("./erpQueries", () => ({ fetchProdutosEstoque: (r: string) => fetchProdutosEstoque(r) }));

const produto = (codigo: number, ean: string | null) => ({ codigo, ean });

async function modulo() {
  vi.resetModules();
  return import("./eanProdutos");
}

describe("eansPorCodigo", () => {
  beforeEach(() => {
    fetchProdutosEstoque.mockReset();
    vi.useRealTimers();
  });

  it("devolve o EAN por código e não chama a API de novo dentro da validade", async () => {
    fetchProdutosEstoque.mockResolvedValue([produto(1, "7891"), produto(2, null)]);
    const { eansPorCodigo } = await modulo();
    expect(Array.from((await eansPorCodigo(["SC"], [1, 2])).entries())).toEqual([[1, "7891"]]);
    await eansPorCodigo(["SC"], [1]);
    expect(fetchProdutosEstoque).toHaveBeenCalledTimes(1);
  });

  it("UNIFICADO consulta as duas regiões e junta", async () => {
    fetchProdutosEstoque.mockImplementation(async (r: string) => (r === "SC" ? [produto(1, "111")] : [produto(2, "222")]));
    const { eansPorCodigo, regioesDe } = await modulo();
    const m = await eansPorCodigo(regioesDe("UNIFICADO"), [1, 2]);
    expect(m.get(1)).toBe("111");
    expect(m.get(2)).toBe("222");
  });

  it("código novo (fora do mapa) recarrega — mas só passados 5 min da última carga", async () => {
    vi.useFakeTimers();
    fetchProdutosEstoque.mockResolvedValueOnce([produto(1, "111")]).mockResolvedValue([produto(1, "111"), produto(9, "999")]);
    const { eansPorCodigo } = await modulo();
    await eansPorCodigo(["SC"], [1]);
    expect((await eansPorCodigo(["SC"], [9])).get(9)).toBeUndefined(); // ainda dentro dos 5 min
    vi.advanceTimersByTime(6 * 60 * 1000);
    expect((await eansPorCodigo(["SC"], [9])).get(9)).toBe("999");
    expect(fetchProdutosEstoque).toHaveBeenCalledTimes(2);
  });

  it("API fora do ar: usa o mapa que já tem; sem mapa nenhum, a falha sobe", async () => {
    vi.useFakeTimers();
    fetchProdutosEstoque.mockResolvedValueOnce([produto(1, "111")]).mockRejectedValue(new Error("API fora"));
    const { eansPorCodigo } = await modulo();
    await eansPorCodigo(["SC"], [1]);
    vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    expect((await eansPorCodigo(["SC"], [1])).get(1)).toBe("111");
    await expect(eansPorCodigo(["RS"], [1])).rejects.toThrow("API fora");
  });
});
