/** Exibe poucas opções sem restringir a grade nem alterar reservas. */
import { dataLocalCt, formatarOcorrenciaCt } from "./calendario";
import { correspondeHorario, rotuloHorario, type HorarioPedido } from "./horario-pedido";
import { ocorrenciasAula } from "./recorrencia";
import { elegivelParaExperimental, type AgendaAulas } from "./schema";
import { abaixoDaIdadeMinimaCt, IDADE_MINIMA_CT, turmaParaAtendimentoCt } from "../ct/idade-minima";
import { correspondeTurno, type TurnoAula } from "./turno";

export const PERGUNTA_HORARIOS_CRIANCAS = "Qual o melhor horário pra vocês?";
export const PERGUNTA_OUTRO_PERIODO_CRIANCAS = "Qual outro dia ou período funciona pra vocês?";

export interface OpcaoAula {
  aulaId: string;
  inicio: string;
  modalidade: string;
  turma: string;
  idadeParticipante?: number;
  agendada?: boolean;
}

export function ocorrenciasDisponiveis(agenda: AgendaAulas, idade: number | null, turno: TurnoAula | null,
  adultoSemIdade = false, remarcacao?: Pick<OpcaoAula, "aulaId" | "inicio">, agora = Date.now()): OpcaoAula[] {
  return agenda.aulas.filter(aula =>
    elegivelParaExperimental(aula, idade, adultoSemIdade) && !(aula.modalidade === "Muay Thai" && idade !== null && idade < 14)
  ).flatMap(aula => ocorrenciasAula(aula, agora).filter(inicio =>
    !(remarcacao?.aulaId === aula.id && Date.parse(remarcacao.inicio) === Date.parse(inicio)) &&
    correspondeTurno(inicio, turno) &&
    (aula.capacidade === null || agenda.reservas.filter(r =>
      r.aulaId === aula.id && r.status === "confirmada" && (!r.inicio || Date.parse(r.inicio) === Date.parse(inicio))
    ).length < aula.capacidade)
  ).map(inicio => ({ aulaId: aula.id, inicio, modalidade: aula.modalidade, turma: turmaParaAtendimentoCt(aula.turma) })));
}

export const orientacaoExperimentais = "APRESENTAÇÃO DE EXPERIMENTAIS: todas as aulas cadastradas podem receber experimental, incluindo Taekwondo, Muay Thai e Jiu-Jitsu, respeitando idade e disponibilidade. Mostre a grade solicitada quando a pessoa só pedir informações. Para experimental sem horário definido, apresente até duas opções por vez, incluindo uma à tarde quando houver turma compatível. Se a pessoa escrever um horário, busque esse horário na agenda mesmo se ainda não foi oferecido. A hora explícita tem prioridade sobre filtros antigos de turno. Trate 18h como 18:00 e 18h15 como 18:15. Só ofereça alternativas quando o pedido exato estiver indisponível e indique a diferença. Preserve reservas existentes e o cadastro das aulas.";
export function selecionarExperimentais<T extends { aulaId: string; inicio: string }>(opcoes: T[], mostradas: string[] = [], variarDias = false): T[] {
  const ordenadas = [...opcoes].sort((a,b)=>a.inicio.localeCompare(b.inicio));
  const unicas = ordenadas.filter((a,i)=>!mostradas.includes(a.aulaId) && ordenadas.findIndex(b=>b.aulaId===a.aulaId)===i);
  const hora = (a: T) => new Date(Date.parse(a.inicio)-3*3600000).getUTCHours();
  const tarde = (a: T) => hora(a)>=12 && hora(a)<18;
  const primeira = unicas.find(tarde) ?? unicas[0];
  if (!primeira) return [];
  const restantes = unicas.filter(a=>a.aulaId!==primeira.aulaId);
  const data = variarDias ? dataLocalCt(Date.parse(primeira.inicio)) : null;
  const outroDia = data ? restantes.filter(a=>dataLocalCt(Date.parse(a.inicio))!==data) : [];
  const alternativas = outroDia.length ? outroDia : restantes;
  const segunda = alternativas.find(a=>!tarde(a)) ?? alternativas.find(a=>hora(a)!==hora(primeira)) ?? alternativas[0];
  return segunda ? [primeira,segunda] : [primeira];
}

/** Prioridade de apresentação; pedidos explícitos e demais turmas continuam disponíveis. */
export function priorizarInfantil<T extends { modalidade: string; aulaId: string }>(opcoes: T[], idade: number | null, modalidade: string | null, mostradas: string[]): T[] {
  if (idade === null || idade >= 12 || modalidade?.trim()) return opcoes;
  const taekwondo = opcoes.filter(a => a.modalidade === "Taekwondo" && !mostradas.includes(a.aulaId));
  return taekwondo.length ? taekwondo : opcoes;
}

export function oferecerHorariosPorIdade(agenda: AgendaAulas, idades: number[], filtros: {
  turno: TurnoAula | null; modalidade: string | null; data: string | null; horario: HorarioPedido | null; anteriores: OpcaoAula[];
  diaValido?: (inicio: string) => boolean;
}) {
  const { turno, modalidade, data, horario, anteriores, diaValido } = filtros;
  const opcoes: OpcaoAula[] = [];
  const agora = Date.now();
  const horarios = idades.map(idade => {
    if (abaixoDaIdadeMinimaCt(idade)) return `Para a criança de ${idade} anos, as turmas do CT começam aos ${IDADE_MINIMA_CT} anos.`;
    const disponiveis = ocorrenciasDisponiveis(agenda, idade, turno, false, undefined, agora).filter(opcao =>
      (!modalidade || opcao.modalidade === modalidade) && (!data || dataLocalCt(Date.parse(opcao.inicio)) === data)
      && (!horario || correspondeHorario(opcao.inicio, horario)) && (!diaValido || diaValido(opcao.inicio)));
    const outrosHorarios = disponiveis.filter(opcao => !anteriores.some(anterior => anterior.idadeParticipante === idade
      && anterior.aulaId === opcao.aulaId && anterior.inicio === opcao.inicio));
    const [opcao] = selecionarExperimentais(priorizarInfantil(outrosHorarios, idade, modalidade, []));
    if (!opcao && disponiveis.length) return `Para a criança de ${idade} anos, já mostrei o horário disponível nesse período.`;
    if (!opcao) return `Para a criança de ${idade} anos, não temos horário disponível ${horario ? `às ${rotuloHorario(horario)}` : "nesse período"}.`;
    opcoes.push({ ...opcao, idadeParticipante: idade });
    return `${opcoes.length}. Para a criança de ${idade} anos, temos ${opcao.modalidade} ${formatarOcorrenciaCt(opcao.inicio)}.`;
  });
  return { opcoes, horarios };
}
