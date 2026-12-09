import { BarChart3, Boxes, FileSpreadsheet, FileWarning, PackageSearch, Warehouse } from "lucide-react";

import ModuleHub from "@/components/templates/ModuleHub";
import type { SubmoduleConfig } from "@/components/templates/ModuleHub";

/**
 * Hub do módulo **Relatórios** — extrações que o operador gera sob demanda, escolhendo o recorte e
 * o período.
 *
 * Nasce com um submódulo e a expectativa de receber outros: como o hub é um nó da `PERMISSION_TREE`
 * (sem `module` próprio), relatório novo entra como folha lá e aparece sozinho na atribuição de
 * permissão e no card do portal — aqui basta somar uma entrada nesta lista.
 */
const submodules: SubmoduleConfig[] = [
  {
    id: "vendas-fabricante",
    name: "Vendas por Fabricante",
    description:
      "Valor vendido, ticket médio, mix e positivação por fabricante, com os destaques do período",
    icon: <BarChart3 size={24} />,
    path: "/relatorios/vendas-fabricante",
    color: "from-teal-500 to-teal-600",
    permissionKey: "RELATORIOS_VENDAS_FABRICANTE",
  },
  {
    id: "estoque-quarentena",
    name: "Estoque Disponível × Quarentena",
    description:
      "Quantidade, custo e preço de venda do estoque disponível e em quarentena, por produto",
    icon: <Boxes size={24} />,
    path: "/relatorios/estoque-quarentena",
    color: "from-teal-500 to-teal-600",
    permissionKey: "RELATORIOS_ESTOQUE_QUARENTENA",
  },
  {
    id: "quarentena-erp",
    name: "Estoque por Endereço",
    description: "Lotes por zona do armazém, com endereço, lote, validade e saldo",
    icon: <Warehouse size={24} />,
    path: "/relatorios/quarentena-erp",
    color: "from-teal-500 to-teal-600",
    permissionKey: "RELATORIOS_QUARENTENA_ERP",
  },
  {
    id: "cadastro-fiscal",
    name: "Cadastro Fiscal - Produto",
    description:
      "Produtos FCIA POP sem preço de referência da Farmácia Popular, com alerta por WhatsApp",
    icon: <FileWarning size={24} />,
    path: "/relatorios/cadastro-fiscal",
    color: "from-amber-500 to-amber-600",
    permissionKey: "RELATORIOS_CADASTRO_FISCAL",
  },
  {
    id: "produtos-erp",
    name: "Produtos Cadastrados",
    description: "Cadastro de produtos do ERP, com filtro de fabricante, linha e categoria",
    icon: <PackageSearch size={24} />,
    path: "/relatorios/produtos-erp",
    color: "from-teal-500 to-teal-600",
    permissionKey: "RELATORIOS_PRODUTOS_ERP",
  },
];

export default function Relatorios() {
  return (
    <ModuleHub
      title="Relatórios"
      subtitle="Gere o relatório que precisa, no período que precisa"
      icon={<FileSpreadsheet size={22} />}
      iconGradient="from-teal-600 to-teal-700"
      submodules={submodules}
      backPath="/dashboard"
      backLabel="Portal"
    />
  );
}
