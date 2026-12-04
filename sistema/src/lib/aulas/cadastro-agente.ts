import type { AssuntoCt } from "../ct/politicas";
import type { ReservaContato } from "./alteracao-reserva";
import type { SemanaCt } from "./calendario";
import type { HorarioPedido } from "./horario-pedido";
import type { ObjetivoAula } from "./objetivo";
import type { OpcaoAula } from "./oferta-experimental";
import type { DiasIndisponiveis } from "./outros-dias";
import { IDADE_MINIMA_CT, perguntaIdadeMinimaCt } from "../ct/idade-minima";
import type { AlunoDados } from "./schema";
import type { TurnoAula } from "./turno";

export interface CadastroAulaAgente {
  aguardandoRetomada?: boolean;
  remarcacao?: ReservaContato;
  participanteProprio?: boolean;
  dataAlternativa?: string;
  assuntoInformativo?: AssuntoCt;
  consultaPorDia?: boolean;
  modalidadePendente?: string;
  modalidadePreferida?: string | null;
  opcaoEscolhida?: number;
  objetivo?: ObjetivoAula;
  objetivoExplicado?: string;
  participante?: "adulto" | "crianca" | "outraPessoa";
  adultoSemIdade?: boolean;
  turnoSolicitado?: TurnoAula | null;
  horarioSolicitado?: HorarioPedido;
  horarioEscolhidoDireto?: boolean;
  aguardandoAlteracao?: boolean;
  aguardandoAjuda?: boolean;
  opcoes: OpcaoAula[];
  idadesParaConsulta?: number[];
  dataSolicitada?: string | null;
  diasIndisponiveis?: DiasIndisponiveis;
  semanaSolicitada?: SemanaCt;
  consulta?: { modalidade: string | null; idade: number | null; adultoSemIdade?: boolean; mostradas: string[]; turno?: TurnoAula | null; data?: string | null };
  reserva?: { aulaId: string; inicio: string; aluno: AlunoDados; solicitacaoId: string; conferido: true };
  confirmada?: string;
}

export function cadastroAbaixoDaIdadeMinima(cadastro: CadastroAulaAgente, texto: string, idade: number | null, mudouParticipante: boolean): CadastroAulaAgente | null {
  const mencionaHorario = /\b(?:hor[aá]rios?|turnos?|manh[aã]|tarde|noite|agendar|marcar|experimental)\b/iu.test(texto)
    || cadastro.assuntoInformativo === "idadeCt" && /^como assim\b/iu.test(texto.trim());
  const idadeAnterior = !mudouParticipante && !cadastro.confirmada && (mencionaHorario || perguntaIdadeMinimaCt(texto))
    ? cadastro.consulta?.idade
    : null;
  const participante = idade ?? idadeAnterior;
  if (participante == null || participante >= IDADE_MINIMA_CT) return null;
  return {
    ...cadastro,
    participante: "crianca", adultoSemIdade: false, assuntoInformativo: "idadeCt", aguardandoRetomada: false,
    opcoes: [], opcaoEscolhida: undefined, idadesParaConsulta: undefined,
    reserva: cadastro.confirmada ? cadastro.reserva : undefined,
    consulta: { modalidade: cadastro.modalidadePreferida ?? cadastro.consulta?.modalidade ?? null, idade: participante, mostradas: [] },
  };
}
