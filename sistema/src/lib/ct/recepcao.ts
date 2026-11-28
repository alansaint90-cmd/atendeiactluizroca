export const INSTANCIA_CT = "ctluizroca";
export const instanciaDoCt = (instancia: string) => instancia === INSTANCIA_CT || instancia === "luizroca";

export const GATILHOS_ANUNCIO_CT = [
  "Olá, gostaria de mais informações sobre a aula.",
  "Gostaria de mais informações.",
  "Olá! Tenho interesse e queria mais informações, por favor.",
  "Olá! Tenho interesse e gostaria de mais informações, por favor.",
];

const normalizarAnuncio = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim().replace(/^(?:oi|ola)\s+/, "");
const anuncios = new Set(GATILHOS_ANUNCIO_CT.map(normalizarAnuncio));
export const mensagemAnuncioCt = (texto: string) => anuncios.has(normalizarAnuncio(texto));

export const ABERTURA_CT = [
  "Boas-vindas ao CT Luiz Roca! Eu sou a Luísa, assistente do Centro de Treinamento Luiz Roca. Como eu posso te ajudar?",
  "Você gostaria de saber sobre aulas ou agendar uma aula experimental?",
];

export function aberturaAtualDoCt(mensagens?: string[]): string[] {
  const texto = mensagens?.join(" ") ?? "";
  const aberturaAntiga = /boas-vindas ao ct lu[ií][sz] roca/iu.test(texto) &&
    (mensagens?.length === 1 || /aula.{0,40}(?:para|pra) você ou (?:para |pra )?outra pessoa/iu.test(texto));
  return !mensagens?.length || aberturaAntiga ? ABERTURA_CT : mensagens;
}

export const ORIENTACAO_RECEPCAO_CT =
  "RECEPÇÃO DA LUÍSA: o sistema envia a abertura oficial em dois balões no primeiro atendimento ou quando o cliente vem pelo anúncio. Depois, responda à dúvida com os dados já enviados, sem repetir a abertura na mesma resposta. A pergunta sobre quem vai participar só cabe quando a pessoa demonstrar que quer agendar e esse dado ainda faltar. Se disser apenas “sim” à pergunta que oferece informações ou agendamento, esclareça qual dos dois quer.";
