/**
 * Arquivo escolhido no navegador → base64 sem o prefixo `data:…;base64,`, para endpoints que
 * recebem planilha pelo tRPC (`{ nome, base64 }`) e a leem no servidor. Subiu do
 * `AtualizarDadosModal` dos Indicadores Financeiros no 2º consumidor (Credores Parceiros).
 */
export function lerComoBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] ?? "");
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}
