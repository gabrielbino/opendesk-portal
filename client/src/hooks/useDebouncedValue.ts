import { useEffect, useState } from "react";

/**
 * Devolve o valor **estabilizado**: só muda depois de `atrasoMs` sem novas alterações.
 *
 * Use em campo de busca que dispara consulta ao servidor. Sem isso, digitar "farmacia sao jose"
 * enfileira uma requisição por tecla (19 chamadas) — com o debounce, sai uma só quando o operador
 * pausa. O que aparece na tela continua sendo o texto imediato; o que vai à rede é este valor.
 *
 * ```tsx
 * const [busca, setBusca] = useState("");
 * const buscaEstavel = useDebouncedValue(busca, 250);
 * const q = trpc.x.useQuery({ busca: buscaEstavel });
 * ```
 */
export function useDebouncedValue<T>(valor: T, atrasoMs = 250): T {
  const [estavel, setEstavel] = useState(valor);

  useEffect(() => {
    const t = setTimeout(() => setEstavel(valor), atrasoMs);
    return () => clearTimeout(t);
  }, [valor, atrasoMs]);

  return estavel;
}

export default useDebouncedValue;
