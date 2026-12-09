/**
 * Comparação de texto digitado por gente.
 *
 * Quem busca "gestao" tem de achar "Gestão", e quem busca "SUPORTE" tem de achar "Suporte" — numa
 * busca de interface, acento e caixa são ruído, não informação. A conversão é NFD (que separa a
 * letra do acento) seguida da remoção da faixa de diacríticos combinantes.
 *
 * Radar: existem ~8 cópias desta mesma função espalhadas por `shared/` e `server/` (Relatórios,
 * Monitor TV, Precificador, Inventário...). Elas nasceram antes deste arquivo e cada uma vive no
 * seu módulo; quando a próxima precisar mudar, o caminho é trazer todas para cá — mas o helper do
 * cliente não pode ser importado por `shared/`, então a fusão de verdade pede um `shared/texto.ts`.
 */
export function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** O termo digitado aparece no texto, ignorando acento e caixa? Termo vazio casa com tudo. */
export function casaBusca(texto: string, termo: string): boolean {
  if (!termo.trim()) return true;
  return semAcento(texto).includes(semAcento(termo));
}
