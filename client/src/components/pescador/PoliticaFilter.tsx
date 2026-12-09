import SingleSelectFilter from "@/components/SingleSelectFilter";

const TODAS = "__todas__";

/**
 * Filtro de política do Pescador — o único que vale para as duas abas (Triagem e Pedidos), por
 * isso é um componente: as duas barras de filtro usam o mesmo, e `null` é "todas".
 */
export default function PoliticaFilter({
  value,
  onChange,
  politicas,
}: {
  value: string | null;
  onChange: (politica: string | null) => void;
  politicas: string[];
}) {
  return (
    <SingleSelectFilter
      label="Todas as políticas"
      prefixo="Política:"
      options={[{ value: TODAS, label: "Todas" }, ...politicas.map((p) => ({ value: p, label: p }))]}
      value={value ?? TODAS}
      onChange={(v) => onChange(v === TODAS ? null : v)}
      busca={politicas.length > 8}
      searchPlaceholder="Buscar política…"
      align="start"
      contentClassName="w-72"
    />
  );
}
