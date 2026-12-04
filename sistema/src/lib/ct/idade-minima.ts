export const IDADE_MINIMA_CT = 5;
export const RESPOSTA_IDADE_MINIMA_CT = `Aqui no CT Luís Roca, temos turmas a partir de ${IDADE_MINIMA_CT} anos.`;
export const PERGUNTA_AJUDA_IDADE_CT = "Tem mais alguma informação com que eu possa te ajudar?";
export const ORIENTACAO_IDADE_MINIMA_CT = `REGRA ATUAL DE IDADE DO CT: ${RESPOSTA_IDADE_MINIMA_CT} Para participantes abaixo da idade mínima, explique que a restrição é pela idade e finalize com “${PERGUNTA_AJUDA_IDADE_CT}” Não ofereça outro horário nem encaminhe por falta de turma para essa idade. Esta regra prevalece sobre referências antigas a 3 ou 4 anos. Para 5 anos ou mais, consulte a faixa da modalidade e da turma na agenda.`;

export function abaixoDaIdadeMinimaCt(idade: number | null | undefined) {
  return idade != null && idade < IDADE_MINIMA_CT;
}

export function turmaParaAtendimentoCt(turma: string) {
  return turma.replace(/(a partir de) [34] anos\b/iu, `$1 ${IDADE_MINIMA_CT} anos`);
}

export function perguntaIdadeMinimaCt(texto: string) {
  const normal = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return /\b(?:idade minima|a partir de (?:que|qual) idade|a partir de quantos anos|com quantos anos|qual (?:e )?a idade para)\b/.test(normal);
}
