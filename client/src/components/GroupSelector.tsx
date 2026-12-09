import SearchCombobox from '@/components/SearchCombobox';
import { Shield } from 'lucide-react';

/**
 * Escolha do grupo de acesso de um usuário. **Só apresentação** — quem grava é a tela que o usa.
 *
 * Atenção: a gravação mora fora de propósito. Atribuir grupo SOBRESCREVE as permissões
 * individuais do usuário (o modelo do portal é cópia-na-atribuição), e isso merece confirmação. Com a mutation
 * aqui dentro, cada linha da tabela carregaria a sua própria modal de confirmação montada —
 * quinze delas numa página de quinze usuários.
 *
 * `SearchCombobox` em vez de `Select`: a lista de grupos tem o tamanho da empresa (14 hoje), e um
 * `Select` sem busca vira rolagem. O valor viaja como TEXTO para o combobox não mostrar o id do
 * grupo como se fosse um código de cadastro.
 */

const SEM_GRUPO = 'none';

interface GroupSelectorProps {
  grupos: { id: number; name: string; description?: string | null }[];
  currentGroupId?: number | null;
  onChange: (groupId: number | null) => void;
  disabled?: boolean;
  className?: string;
}

export function GroupSelector({
  grupos,
  currentGroupId,
  onChange,
  disabled,
  className,
}: GroupSelectorProps) {
  const opcoes = [
    { value: SEM_GRUPO, label: 'Sem grupo' },
    ...grupos.map((g) => ({ value: String(g.id), label: g.name })),
  ];

  return (
    <SearchCombobox<string>
      options={opcoes}
      value={currentGroupId == null ? SEM_GRUPO : String(currentGroupId)}
      onChange={(v) => onChange(v === SEM_GRUPO ? null : Number(v))}
      placeholder="Sem grupo"
      searchPlaceholder="Buscar grupo…"
      emptyLabel="Nenhum grupo com esse nome."
      disabled={disabled}
      icon={<Shield size={13} className="shrink-0 text-muted-foreground" />}
      className={className}
    />
  );
}
