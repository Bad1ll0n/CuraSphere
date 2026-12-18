/**
 * Os 409 da prescrição trazem um código e, no fim, o que a API espera receber para avançar
 * ("envie forcarDuplicacao=true com…"). Quem prescreve só precisa do motivo clínico: a
 * justificação pede-se no próprio formulário.
 */
export function motivoPrescricao(mensagem: string): string {
  return mensagem
    .replace(/^[A-Z][A-Z_]+: /, '')
    .replace(/ Para prescrever mesmo assim, envie .*$/s, '')
    .replace(/ ou envie [a-z]\w+=true .*$/s, '.');
}
