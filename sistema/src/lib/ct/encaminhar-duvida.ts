export const AVISO_DUVIDA_CT = "Não tenho essa resposta agora. Vou encaminhar sua dúvida ao professor responsável, que vai dar continuidade ao seu atendimento.";
export const ORIENTACAO_DUVIDA_CT = "Quando a resposta à pergunta atual depender de uma informação que não foi confirmada na base nem pode ser verificada pelas ferramentas, acione encaminhar_duvida_ct, se estiver disponível. Não desvie para uma oferta de horários e não invente uma resposta. Quando não houver ferramenta, informe apenas que não tem a informação. Nunca diga que avisou o professor por texto livre. Se souber a resposta, como a idade mínima do CT, informe diretamente.";

export function declarouDuvidaSemRespostaCt(resposta: string) {
  return /\bn[aã]o (?:tenho (?:essa|esta|a) (?:resposta|informa[cç][aã]o)|sei (?:te |lhe )?(?:responder|informar)|consigo confirmar (?:essa|esta|a) informa[cç][aã]o)\b/iu.test(resposta);
}
