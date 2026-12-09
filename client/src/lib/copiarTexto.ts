/**
 * Copia um texto para a área de transferência — utilitário compartilhado do projeto.
 *
 * Usa a Clipboard API quando existe (só em contexto seguro: HTTPS ou localhost) e cai no
 * `execCommand("copy")` sobre um `<textarea>` temporário no resto (portal aberto por IP em HTTP, por
 * exemplo). Devolve `true` se copiou — quem chama decide o aviso; falhar não lança.
 */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* cai no método antigo abaixo */
  }
  try {
    const campo = document.createElement("textarea");
    campo.value = texto;
    campo.setAttribute("readonly", "");
    campo.style.position = "fixed";
    campo.style.opacity = "0";
    document.body.appendChild(campo);
    campo.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(campo);
    return ok;
  } catch {
    return false;
  }
}
