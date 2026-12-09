import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { useUserAvatars } from "@/hooks/useUserAvatars";

/** Iniciais (até 2) do nome, para o fallback quando não há foto. */
function iniciais(nome?: string | null): string {
  if (!nome) return "?";
  const ini = nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
  return ini || "?";
}

export interface UserAvatarProps {
  name?: string | null;
  /** Foto do usuário (data URI / URL). Sem isso, cai nas iniciais. */
  avatarUrl?: string | null;
  /** Tamanho/estilo do círculo (ex.: `"h-9 w-9"`). Default `h-8 w-8`. */
  className?: string;
  /** Ajustes do fallback (cor/tamanho da fonte). */
  fallbackClassName?: string;
}

/**
 * Avatar PADRÃO do usuário: mostra a foto (`avatarUrl`) quando houver; senão, as **iniciais** do nome
 * num círculo com gradiente. Fonte única — use SEMPRE que exibir um usuário (listas de usuários,
 * chamados, comentários, kanban, chat, etc.) em vez de recriar o círculo de iniciais.
 */
export default function UserAvatar({ name, avatarUrl, className, fallbackClassName }: UserAvatarProps) {
  return (
    <Avatar className={cn("h-8 w-8", className)}>
      {avatarUrl ? <AvatarImage src={avatarUrl} alt={name ?? "Usuário"} /> : null}
      <AvatarFallback
        className={cn("bg-gradient-to-br from-blue-500 to-blue-600 text-xs font-semibold text-white", fallbackClassName)}
      >
        {iniciais(name)}
      </AvatarFallback>
    </Avatar>
  );
}

export interface UserAvatarByIdProps {
  /** Id do usuário — a foto é resolvida pelo mapa compartilhado (`useUserAvatars`). */
  userId?: number | null;
  name?: string | null;
  className?: string;
  fallbackClassName?: string;
}

/**
 * Como o `UserAvatar`, mas resolve a foto a partir do **id do usuário** (via mapa compartilhado).
 * Use quando você só tem `userId` + `name` do usuário (ex.: autor de comentário, responsável de
 * card/chamado) e não a `avatarUrl` no payload.
 */
export function UserAvatarById({ userId, name, className, fallbackClassName }: UserAvatarByIdProps) {
  const avatars = useUserAvatars();
  const avatarUrl = userId != null ? avatars[userId] : undefined;
  return <UserAvatar name={name} avatarUrl={avatarUrl} className={className} fallbackClassName={fallbackClassName} />;
}
