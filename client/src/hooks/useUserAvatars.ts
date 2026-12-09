import { trpc } from "@/lib/trpc";

/**
 * Mapa `{ userId: fotoDataURI }` de TODOS os usuários que têm foto — buscado uma vez e cacheado.
 * Fonte única para exibir a foto de terceiros (chamados, kanban, comentários, etc.) sem enriquecer
 * cada query com o avatar. Use via `UserAvatarById`.
 */
export function useUserAvatars(): Record<number, string> {
  const { data } = trpc.users.avatars.useQuery(undefined, {
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  return data ?? {};
}
