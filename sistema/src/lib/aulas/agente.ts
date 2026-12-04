import { responderDuvidaCt } from "../ct/duvidas";
import { apresentarModalidadesCt, pedidoIndicacaoCt, PERGUNTA_AGENDAR_EXPERIMENTAL } from "../ct/modalidades";
import { PERGUNTA_AJUDA_CT, proximoPassoCt } from "../ct/proximo-passo";
import { perguntaMuayInfantil, respostaMuayInfantil } from "../ct/muay-infantil";
import { cancelamentoDoAgente } from "./cancelamento-agente";
import { cadastroAbaixoDaIdadeMinima, type CadastroAulaAgente as Cadastro } from "./cadastro-agente";
import { abaixoDaIdadeMinimaCt, PERGUNTA_AJUDA_IDADE_CT, RESPOSTA_IDADE_MINIMA_CT } from "../ct/idade-minima";
import { aulaProgramadaCt, consultaSabadoCt, RESPOSTA_SABADO_CT } from "../ct/sabado";
import { confirmacaoFinalAula } from "./confirmacao-final";
import { diaDisponivel, pediuOutrosDias, recusaDeDia } from "./outros-dias";
import { pedidoGradeInformativa, apresentarGradeInformativa } from "./grade-informativa";
import { funcionamentoNoDiaCt } from "../ct/funcionamento";
import { perguntaGradeDia } from "./aceite-consulta";
import { limparNomeParticipante } from "./nome-participante";
import { idadeEmConsultaCt, idadePropriaInformada, idadesDeCriancasInformadas, idadesNegadas } from "./idade-informada";
import { FalhaAtendimento } from "../agent/falha-humana";
import { escolherHorario } from "./escolha";
import { aberturaHorarios, semHorarios } from "./apresentacao";
import { identificarObjetivo, recomendarObjetivo, explicarBeneficioObjetivo, alternativasPorObjetivo, modalidadeMencionada, intencaoModalidade } from "./objetivo";
import { identificarParticipante } from "./participante";
import { interpretarTurno, correspondeTurno } from "./turno";
import { interpretarDataCt, dataLocalCt, rotuloDataCt, formatarOcorrenciaCt, proximaSemanaCt } from "./calendario";
import { interpretarHorarioPedido, opcoesParaHorario, apresentarOpcoesHorario, correspondeHorario } from "./horario-pedido";
import { selecionarExperimentais, priorizarInfantil, ocorrenciasDisponiveis, oferecerHorariosPorIdade, PERGUNTA_HORARIOS_CRIANCAS, PERGUNTA_OUTRO_PERIODO_CRIANCAS } from "./oferta-experimental";
import { ZodError } from "zod";
import { randomUUID } from "node:crypto";
import type Redis from "ioredis";
import type { BancoSql } from "../db/porta";
import { systemUserId } from "../db/bootstrap";
import { ErroDeNegocio } from "../acao";
import { consultarAulas, reservarAula, reservasDoContato } from "./repository";
import { ocorrenciasAula } from "./recorrencia";
import { alunoSchema, elegivelParaExperimental } from "./schema";
import { acaoAulasSchema, type AcaoAulas } from "./agente-schema";
import { owned, agentKeys, assertResult } from "../agent/redis";
export { reservasDoContato } from "./repository";
export function agendaAulasDoAgente(banco: BancoSql, client: Redis, token: string, conversa: string, numero: string, enabled: () => Promise<boolean>) {
  const alterar=cancelamentoDoAgente(banco,client,token,conversa,numero);
  const chave = `atendeia:{evolution}:cadastro-aula:${conversa}`;
  const salvar = async (v: Cadastro) => assertResult(await client.eval(owned + "redis.call('SET', KEYS[2], ARGV[2], 'EX', 604800); return 1", 2, agentKeys.lock, chave, token, JSON.stringify(v)));
  return async function atender(texto: string, acao?: AcaoAulas): Promise<string | null> {
    if (!await enabled()) return null;
    const raw = await client.get(chave); let cadastro: Cadastro = raw ? JSON.parse(raw) as Cadastro : { opcoes: [] };
    try {
      if (!acao) {
        const alteracao=await alterar(texto,cadastro.remarcacao?.id);
        if (alteracao && 'resposta' in alteracao) {
          if(alteracao.manter && cadastro.remarcacao)
            await salvar({opcoes:[],confirmada:cadastro.remarcacao.id,participante:cadastro.participante,adultoSemIdade:cadastro.adultoSemIdade,modalidadePreferida:cadastro.modalidadePreferida});
          if(alteracao.cancelada && (!cadastro.confirmada || cadastro.confirmada===alteracao.cancelada))
            await salvar({opcoes:[],participante:cadastro.participante,adultoSemIdade:cadastro.adultoSemIdade,modalidadePreferida:cadastro.modalidadePreferida});
          return alteracao.resposta;
        }
        if (alteracao && 'remarcar' in alteracao) {
          const r=alteracao.remarcar;
          cadastro={remarcacao:r,participante:r.idade!==null && r.idade<18?'crianca':'adulto',adultoSemIdade:r.adultoSemIdade,
            modalidadePreferida:r.modalidade,semanaSolicitada:alteracao.semana,opcoes:[],consulta:{modalidade:r.modalidade,idade:r.idade,adultoSemIdade:r.adultoSemIdade,mostradas:[]}};
          await salvar(cadastro);
          if (alteracao.semana || interpretarDataCt(texto) || interpretarTurno(texto)!==undefined)
            return atender(texto,{acao:'consultar',modalidade:r.modalidade,idade:r.idade,adultoSemIdade:r.adultoSemIdade});
          return "Claro! Para qual dia ou turno você quer mudar a aula? Seu horário atual fica mantido até escolhermos o novo.";
        }
        if (cadastro.remarcacao && proximaSemanaCt(texto) && !responderDuvidaCt(texto)) {
          const r = cadastro.remarcacao;
          return atender(texto,{acao:'consultar',modalidade:r.modalidade,idade:r.idade,adultoSemIdade:r.adultoSemIdade});
        }
      }
      const objetivoAtual = identificarObjetivo(texto);
      const recusa = !cadastro.confirmada && (cadastro.consulta || cadastro.opcoes.length) ? recusaDeDia(texto) : null;
      const preferencia = recusa?.alternativa ?? texto;
      const horarioNaMensagem = interpretarHorarioPedido(preferencia), pedido = horarioNaMensagem === "ambiguo" ? null : horarioNaMensagem;
      const outrosDias=pediuOutrosDias(texto);
      const pediuAlternativas = Boolean(recusa) || outrosDias || /(?:outr[oa]s?|mais)\s+(?:hor[aá]rios?|op[cç][aã]o|op[cç][oõ]es|alternativas?)|n[aã]o (?:posso|consigo|d[aá]|serve)|dif[ií]cil/iu.test(texto);
      const idadesDasCriancas = idadesDeCriancasInformadas(texto);
      const esperandoIdade=!cadastro.confirmada && !cadastro.reserva && !cadastro.opcoes.length && cadastro.consulta?.idade==null && cadastro.participante==='crianca';
      const idadeInformada = idadesDasCriancas.length ? null : idadeEmConsultaCt(texto,esperandoIdade);
      const detectado = identificarParticipante(texto) ?? (idadeInformada && !cadastro.confirmada && !cadastro.reserva && !cadastro.opcoes.length ? Number(idadeInformada[1])<18 ? "crianca" : "adulto" : null);
      const participanteAtual = detectado === "adulto" && !idadeInformada && cadastro.participanteProprio && cadastro.consulta?.idade != null && cadastro.consulta.idade < 18 && !/sou (?:o |a )?(?:pai|mae|mãe)/iu.test(texto) ? "crianca" : detectado;
      if (!acao && cadastro.consulta?.idade != null && idadesNegadas(texto).includes(cadastro.consulta.idade)) {
        const adulto = participanteAtual === "adulto" || cadastro.participante === "adulto";
        await salvar({...cadastro,participante:participanteAtual ?? cadastro.participante,adultoSemIdade:adulto && !idadeInformada,
          objetivo:undefined,opcoes:[],opcaoEscolhida:undefined,reserva:undefined,turnoSolicitado:undefined,dataSolicitada:null,
          consulta:{modalidade:cadastro.modalidadePreferida ?? null,idade:idadeInformada ? Number(idadeInformada[1]) : null,mostradas:[]}});
        throw new FalhaAtendimento("contexto_idade_contraditorio");
      }
      const abaixoDoMinimo = !idadesDasCriancas.length && cadastroAbaixoDaIdadeMinima(cadastro,texto,
        idadeInformada ? Number(idadeInformada[1]) : acao?.idade ?? null, participanteAtual === "adulto" || participanteAtual === "outraPessoa");
      if (abaixoDoMinimo) {
        await salvar(abaixoDoMinimo);
        return `${RESPOSTA_IDADE_MINIMA_CT}\n\n${PERGUNTA_AJUDA_IDADE_CT}`;
      }
      const idadeMuay=idadeInformada ? Number(idadeInformada[1]) : cadastro.participante==='crianca' && participanteAtual!=='adulto' ? cadastro.consulta?.idade : null;
      if(!acao && !idadesDasCriancas.length && perguntaMuayInfantil(texto,idadeMuay)) {
        await salvar({...cadastro,assuntoInformativo:'idadeMuay'});
        return respostaMuayInfantil(idadeMuay);
      }
      const indicacao = pedidoIndicacaoCt(texto);
      const respostaInformativa = responderDuvidaCt(texto,cadastro.assuntoInformativo,cadastro.consulta?.modalidade);
      const duvida = indicacao.sedentario && respostaInformativa?.assunto === "adaptacao" && !respostaInformativa.convidarExperimental
        ? null : respostaInformativa;
      if (horarioNaMensagem === "ambiguo" && !duvida) return "Qual desses horários você quer que eu confira primeiro?";
      if (!acao && recusa && !duvida) {
        const { semana, datas } = recusa.bloqueios;
        const escolhida = cadastro.opcaoEscolhida ? cadastro.opcoes[cadastro.opcaoEscolhida - 1] : undefined;
        const datasDasOpcoes = (escolhida ? [escolhida] : cadastro.opcoes).map(opcao => dataLocalCt(Date.parse(opcao.inicio)));
        const datasDoContexto = cadastro.dataSolicitada && !escolhida ? [cadastro.dataSolicitada] : datasDasOpcoes;
        cadastro.diasIndisponiveis = {
          semana: [...new Set([...(cadastro.diasIndisponiveis?.semana ?? []), ...semana])],
          datas: [...new Set([...(cadastro.diasIndisponiveis?.datas ?? []).filter(data => data >= dataLocalCt()),
            ...(semana.length || datas.length ? datas : datasDoContexto)])],
        };
        cadastro = { ...cadastro, dataSolicitada:null, dataAlternativa:undefined, horarioSolicitado:undefined,
          reserva:undefined, opcaoEscolhida:undefined, aguardandoRetomada:false };
        await salvar(cadastro);
        if (!cadastro.idadesParaConsulta) {
          return atender(texto, { acao:"consultar", modalidade:cadastro.consulta?.modalidade ?? null, idade:cadastro.consulta?.idade ?? null });
        }
      }
      if (!acao && !duvida && !cadastro.remarcacao && (idadesDasCriancas.length || cadastro.idadesParaConsulta && !cadastro.confirmada && !idadeInformada && (
        interpretarTurno(texto) !== undefined || modalidadeMencionada(texto) || pediuAlternativas || interpretarDataCt(texto)
        || pedido && (!pedido.escolher || escolherHorario(texto,cadastro.opcoes) === null)
      ))) {
        const idades = idadesDasCriancas.length ? idadesDasCriancas : cadastro.idadesParaConsulta!;
        if (idades.length > 6) return "Quais são as idades das primeiras crianças para quem você quer consultar horário?";
        const dataAtual = outrosDias && !recusa ? null : interpretarDataCt(preferencia);
        if (dataAtual?.tipo === "ambigua") return `Qual destas datas funciona melhor pra vocês: ${dataAtual.datas.map(rotuloDataCt).join(" ou ")}?`;
        if (dataAtual?.tipo === "invalida") return dataAtual.mensagem;
        const turnoAtual = interpretarTurno(preferencia);
        if (turnoAtual === "ambiguo") return "Vocês preferem de manhã, à tarde ou à noite?";
        const turno = pedido ? null : turnoAtual !== undefined ? turnoAtual : cadastro.turnoSolicitado ?? null;
        const data = dataAtual?.data ?? (outrosDias ? null : cadastro.dataSolicitada ?? null);
        const modalidade = modalidadeMencionada(texto) ?? (cadastro.participante === "crianca" ? cadastro.modalidadePreferida ?? cadastro.consulta?.modalidade ?? null : null);
        const manterAlternativas = pediuAlternativas && !idadesDasCriancas.length && turno === cadastro.turnoSolicitado && modalidade === cadastro.modalidadePreferida;
        const { opcoes, horarios } = oferecerHorariosPorIdade(await consultarAulas(banco), idades,
          { turno, modalidade, data, horario:pedido, anteriores:manterAlternativas && !recusa ? cadastro.opcoes : [],
            diaValido: inicio => diaDisponivel(inicio, cadastro.diasIndisponiveis, !recusa ? dataAtual?.data : undefined) });
        await salvar({participante:"crianca",idadesParaConsulta:idades,opcoes,modalidadePreferida:modalidade,
          turnoSolicitado:turno,dataSolicitada:data,diasIndisponiveis:cadastro.diasIndisponiveis,consulta:{modalidade,idade:null,mostradas:[]}});
        return `${horarios.join("\n")}\n\n${opcoes.length ? PERGUNTA_HORARIOS_CRIANCAS : idades.every(abaixoDaIdadeMinimaCt) ? PERGUNTA_AJUDA_IDADE_CT : PERGUNTA_OUTRO_PERIODO_CRIANCAS}`;
      }
      if (!acao && !duvida && consultaSabadoCt(texto)) {
        const agenda=await consultarAulas(banco);
        const data=interpretarDataCt(texto);
        // Sábado é política do CT inteiro; não reaproveitar modalidade/turno antigos na resposta.
        const resposta = apresentarGradeInformativa(agenda.aulas,texto,null,PERGUNTA_AJUDA_CT);
        await salvar({...cadastro,assuntoInformativo:undefined,aguardandoRetomada:false,opcoes:[],opcaoEscolhida:undefined,
          ...(!cadastro.confirmada ? {reserva:undefined}:{}),dataAlternativa:undefined,
          dataSolicitada:data?.tipo==="data" ? data.data : null,turnoSolicitado:null,
          ...(cadastro.consulta ? {consulta:{...cadastro.consulta,mostradas:[],turno:null,data:data?.tipo==="data" ? data.data : null}} : {})});
        return resposta;
      }
      const modalidadeGrade=modalidadeMencionada(texto) ?? cadastro.modalidadePreferida ?? cadastro.modalidadePendente ?? cadastro.consulta?.modalidade ?? null;
      const dataGrade = interpretarDataCt(texto);
      const gradeDoDia=(Boolean(modalidadeGrade) || dataGrade?.tipo === "data" && new Date(`${dataGrade.data}T12:00:00Z`).getUTCDay()===0) && perguntaGradeDia(texto);
      if (!duvida && !acao && (pedido ? !pedido.escolher : pedidoGradeInformativa(texto) || gradeDoDia) && (!/^(?:todos|todas)[!.\s]*$/iu.test(texto.trim()) || cadastro.consulta && !cadastro.assuntoInformativo)) {
        const modalidade=modalidadeGrade;
        const turno=interpretarTurno(texto),data=dataGrade;
        const agenda=await consultarAulas(banco);
        const agora = Date.now();
        const temReserva = agenda.reservas.some(reserva => {
          if (reserva.telefone !== `+${numero}` || reserva.status !== "confirmada") return false;
          const aula = agenda.aulas.find(item => item.id === reserva.aulaId);
          return aula && Date.parse(reserva.inicio ?? aula.inicio) > agora;
        });
        const pergunta = cadastro.remarcacao || temReserva ? PERGUNTA_AJUDA_CT : PERGUNTA_AGENDAR_EXPERIMENTAL;
        const resposta=apresentarGradeInformativa(agenda.aulas,texto,modalidade,pergunta);
        if(turno!=="ambiguo" && (!data || data.tipo==="data")) await salvar({...cadastro,assuntoInformativo:undefined,
          aguardandoRetomada:resposta.endsWith(PERGUNTA_AGENDAR_EXPERIMENTAL),consultaPorDia:false,horarioSolicitado:pedido ?? undefined,horarioEscolhidoDireto:undefined,
          modalidadePreferida:modalidade,modalidadePendente:modalidade ?? undefined,objetivo:undefined,objetivoExplicado:undefined,
          opcoes:[],opcaoEscolhida:undefined,...(!cadastro.confirmada ? {reserva:undefined}:{}),dataAlternativa:undefined,
          dataSolicitada:data?.data ?? null,turnoSolicitado:turno ?? null,
          consulta:{modalidade,idade:cadastro.consulta?.idade ?? null,adultoSemIdade:cadastro.adultoSemIdade,mostradas:[],turno:turno ?? null,data:data?.data ?? null}});
        return resposta;
      }
      if (duvida) {
        const pergunta = proximoPassoCt(duvida.assunto, {
          emAndamento: Boolean(cadastro.consulta || cadastro.opcoes.length),
          confirmada: Boolean(cadastro.confirmada),
        });
        const aguardar = pergunta !== PERGUNTA_AJUDA_CT;
        if (duvida.assunto === "funcionamento") {
          const agenda = await consultarAulas(banco);
          const resposta = funcionamentoNoDiaCt(agenda.aulas, texto);
          const temPergunta = resposta.trimEnd().endsWith("?");
          await salvar({...cadastro, assuntoInformativo:"funcionamento", aguardandoRetomada:aguardar && !temPergunta});
          return temPergunta ? resposta : `${resposta}\n\n${pergunta}`;
        }
        const idade=idadeInformada, pessoal=idadePropriaInformada(texto) || /\bmeu filh[oa]\b/iu.test(texto);
        await salvar({...cadastro,aguardandoRetomada:aguardar,assuntoInformativo:duvida.assunto,...(idade && pessoal ? {participanteProprio:idadePropriaInformada(texto),participante:Number(idade[1])<18?"crianca" as const:"adulto" as const,adultoSemIdade:false,consulta:{...cadastro.consulta,modalidade:cadastro.consulta?.modalidade ?? null,idade:Number(idade[1]),mostradas:[]},opcoes:[],opcaoEscolhida:undefined,reserva:undefined}: {})});
        return `${duvida.resposta}\n\n${pergunta}`;
      }
      if (!acao && cadastro.aguardandoRetomada) {
        const matricula = cadastro.assuntoInformativo === "documentos";
        const aceitouAgendamento = cadastro.assuntoInformativo === "agendamentoPrevio"
          && /^(?:sim,?\s+(?:gostaria|quero)|(?:sim,?\s+)?(?:seria interessante |gostaria de |quero |vamos )?(?:agendar|marcar|reservar|fazer (?:meu|o) agendamento))[.!\s]*$/iu.test(texto.trim());
        cadastro = {...cadastro, aguardandoRetomada:false, assuntoInformativo:undefined};
        await salvar(cadastro);
        if (aceitouAgendamento || /^(?:sim|quero(?: sim)?|pode(?: ser| sim)?|vamos|bora)[.!\s]*$/iu.test(texto.trim())) {
          if (matricula) return "A equipe do CT pode te ajudar com a matrícula presencialmente. Você já escolheu a modalidade?";
          const escolhida = cadastro.opcaoEscolhida ? cadastro.opcoes[cadastro.opcaoEscolhida - 1] : undefined;
          if (escolhida && Date.parse(escolhida.inicio) > Date.now()) {
            const pedirIdade = escolhida.idadeParticipante == null && !cadastro.adultoSemIdade && cadastro.consulta?.idade == null;
            return `Para reservar esse horário, qual o nome completo do participante${pedirIdade ? " e a idade" : ""}?`;
          }
          if (cadastro.opcoes.some(opcao => Date.parse(opcao.inicio) > Date.now())) return "Qual dos horários que te passei funciona pra você?";
          if (cadastro.consulta?.modalidade) return atender(texto,{acao:"consultar",modalidade:cadastro.consulta.modalidade,idade:cadastro.consulta.idade});
          if (cadastro.participante === "crianca" && cadastro.consulta?.idade == null) return "Qual é a idade de quem vai fazer a aula?";
          return apresentarModalidadesCt(cadastro.consulta?.idade ?? null, false);
        }
        if (/^(?:n[aã]o(?:,? obrigad[oa])?|agora n[aã]o)[.!\s]*$/iu.test(texto.trim())) return "Tudo bem! Se quiser continuar depois, é só me chamar.";
      }
      if (!acao && !pedido && outrosDias && cadastro.consulta && !cadastro.confirmada) {
        const turno=interpretarTurno(texto);
        if (turno === "ambiguo") return "Você prefere de manhã, à tarde ou à noite?";
        cadastro={...cadastro,dataSolicitada:null,dataAlternativa:undefined,reserva:undefined,opcaoEscolhida:undefined,
          turnoSolicitado:turno !== undefined ? turno : cadastro.turnoSolicitado,
          consulta:{...cadastro.consulta,data:null}};
        await salvar(cadastro);
        return atender(texto,{acao:"consultar",modalidade:modalidadeMencionada(texto) ?? cadastro.consulta!.modalidade,idade:cadastro.consulta!.idade,maisOpcoes:true});
      }
      const interesse = intencaoModalidade(texto);
      if (!acao && (interesse.modalidade || cadastro.consulta?.modalidade && interesse.negadas.includes(cadastro.consulta.modalidade))) {
        const modalidade = interesse.modalidade;
        if (modalidade !== cadastro.consulta?.modalidade || modalidade !== cadastro.modalidadePreferida) {
          const mudouModalidade = modalidade !== cadastro.consulta?.modalidade;
          cadastro = {...cadastro, consultaPorDia:false, modalidadePendente:modalidade ?? undefined, modalidadePreferida:modalidade, ...(mudouModalidade ? {opcoes:[], opcaoEscolhida:undefined, consulta:{...cadastro.consulta, modalidade, idade:cadastro.consulta?.idade ?? null, mostradas:[]}} : {})};
          await salvar(cadastro);
        }
      }
      if (!acao && participanteAtual && (participanteAtual !== cadastro.participante || cadastro.confirmada && /pra mim|para mim|tamb[eé]m/iu.test(texto))) {
        const novoTurno = interpretarTurno(texto), novaData = interpretarDataCt(texto);
        const primeiraIdentificacao = cadastro.participante === undefined && !cadastro.confirmada && !cadastro.reserva || esperandoIdade && Boolean(idadeInformada);
        cadastro = {
          participanteProprio:idadeInformada && idadePropriaInformada(texto) ? true : primeiraIdentificacao ? cadastro.participanteProprio : /\b(?:pra|para) mim\b|\bsou eu\b/iu.test(texto),
          consultaPorDia:primeiraIdentificacao ? cadastro.consultaPorDia : false,
          objetivo:objetivoAtual ?? (primeiraIdentificacao ? cadastro.objetivo : undefined),
          modalidadePreferida:primeiraIdentificacao ? cadastro.modalidadePreferida : interesse.modalidade ?? cadastro.modalidadePendente,
          opcoes:primeiraIdentificacao ? cadastro.opcoes : [],
          consulta:primeiraIdentificacao ? cadastro.consulta : (interesse.modalidade ?? cadastro.modalidadePendente) ? {modalidade:interesse.modalidade ?? cadastro.modalidadePendente ?? null, idade:idadeInformada ? Number(idadeInformada[1]) : null, mostradas:[]} : undefined,
          participante:participanteAtual,
          adultoSemIdade:participanteAtual === "adulto" && !idadeInformada && !(primeiraIdentificacao && cadastro.consulta?.idade != null),
          turnoSolicitado:novoTurno === "ambiguo" ? null : novoTurno !== undefined ? novoTurno : primeiraIdentificacao ? cadastro.turnoSolicitado : undefined,
          horarioSolicitado:primeiraIdentificacao ? cadastro.horarioSolicitado : undefined,
          dataSolicitada:novaData?.tipo === "data" ? novaData.data : primeiraIdentificacao ? cadastro.dataSolicitada : null,
        };
        await salvar(cadastro);
      }
      if (!acao && idadeInformada) {
        cadastro={...cadastro,adultoSemIdade:false,consulta:{...cadastro.consulta,modalidade:cadastro.consulta?.modalidade ?? cadastro.modalidadePreferida ?? null,idade:Number(idadeInformada[1]),mostradas:cadastro.consulta?.mostradas ?? []}};
        await salvar(cadastro);
      }
      if (!acao && !cadastro.confirmada && !cadastro.idadesParaConsulta?.length && (pedido || cadastro.horarioSolicitado && (participanteAtual || idadeInformada)))
        return atender(texto,{acao:"consultar",modalidade:modalidadeGrade,idade:cadastro.consulta?.idade ?? null});
      if (!acao && (indicacao.opcoes || indicacao.sedentario || idadeInformada && Number(idadeInformada[1]) >= 16 && !cadastro.consulta?.modalidade && !cadastro.opcoes.length && !cadastro.confirmada)
        && !interesse.modalidade && !perguntaGradeDia(texto)) {
        const idade = cadastro.consulta?.idade ?? null;
        if (cadastro.participante === "crianca" && idade === null) return "Qual é a idade de quem vai fazer a aula?";
        const resposta = apresentarModalidadesCt(idade, indicacao.sedentario);
        if (!cadastro.confirmada && resposta.endsWith(PERGUNTA_AGENDAR_EXPERIMENTAL)) {
          await salvar({...cadastro, aguardandoRetomada:true, modalidadePendente:"Taekwondo", modalidadePreferida:"Taekwondo",
            opcoes: cadastro.consulta?.modalidade === "Taekwondo" ? cadastro.opcoes : [],
            opcaoEscolhida: cadastro.consulta?.modalidade === "Taekwondo" ? cadastro.opcaoEscolhida : undefined,
            consulta:{modalidade:"Taekwondo",idade,mostradas:[]}});
        }
        return resposta;
      }
      if (!acao && perguntaGradeDia(texto)) {
        cadastro={...cadastro,consultaPorDia:true,modalidadePreferida:null,modalidadePendente:undefined,objetivo:undefined,
          opcoes:[],opcaoEscolhida:undefined,reserva:undefined,consulta:{modalidade:null,idade:cadastro.consulta?.idade ?? null,mostradas:[]}};
        await salvar(cadastro);
        return atender(texto,{acao:"consultar",modalidade:null,idade:idadeInformada ? Number(idadeInformada[1]) : cadastro.consulta?.idade ?? null});
      }
      if (!acao && cadastro.consultaPorDia && (participanteAtual === "adulto" || idadeInformada && cadastro.participante)) return atender(texto,{acao:"consultar",modalidade:null,idade:idadeInformada ? Number(idadeInformada[1]) : cadastro.consulta?.idade ?? null});
      if (!acao && interesse.modalidade) return atender(texto,{acao:"consultar",modalidade:interesse.modalidade,idade:idadeInformada?Number(idadeInformada[1]):cadastro.consulta?.idade ?? null});
      if (!acao && !cadastro.confirmada && !cadastro.reserva && cadastro.consulta?.modalidade && (participanteAtual === "adulto" || idadeInformada && cadastro.participante)) return atender(texto,{acao:"consultar",modalidade:cadastro.consulta.modalidade,idade:idadeInformada?Number(idadeInformada[1]):cadastro.consulta.idade});
      if (!acao && idadeInformada && Number(idadeInformada[1])<12 && cadastro.participante==='crianca' && !cadastro.confirmada && !cadastro.reserva && !cadastro.consulta?.modalidade)
        return atender(texto,{acao:'consultar',modalidade:'Taekwondo',idade:Number(idadeInformada[1])});
      if (!acao && participanteAtual === "adulto" && cadastro.objetivo) return atender(texto,{acao:"consultar",modalidade:null,idade:null});
      if (!acao && participanteAtual === "adulto" && !cadastro.consulta?.modalidade && !/taekwondo|muay|jiu/iu.test(texto) && !/onde|valor|pre[cç]o|pagamento/iu.test(texto)) return "Claro! Qual modalidade você gostaria de experimentar?";
      if (!acao && participanteAtual === "crianca" && !idadeInformada && cadastro.consulta?.idade == null && cadastro.reserva?.aluno.idade == null && !/onde|valor|pre[cç]o|pagamento/iu.test(texto)) return "Qual é a idade de quem vai fazer a aula?";
      if (!acao && objetivoAtual) { cadastro.objetivo=objetivoAtual; await salvar(cadastro);
        return atender(texto,{acao:"consultar",modalidade:modalidadeMencionada(texto),idade:idadeInformada ? Number(idadeInformada[1]) : cadastro.consulta?.idade ?? null});
      }
      const turnoAtual = interpretarTurno(preferencia);
      if (turnoAtual === "ambiguo") return "Você prefere de manhã, à tarde ou à noite?";
      if (!acao && turnoAtual !== undefined) { cadastro.turnoSolicitado = turnoAtual; await salvar(cadastro); }
      if (!acao && turnoAtual !== undefined && cadastro.consulta && !cadastro.confirmada && !/remarc|cancel/iu.test(texto)) return atender(texto, {acao:"consultar",modalidade:cadastro.consulta.modalidade,idade:cadastro.consulta.idade,maisOpcoes:pediuAlternativas});
      const perguntaCalendario = /(?:que|qual)\s+(?:dia|data)|qual\s+(?:é|e)\s+(?:o dia|a data)/iu.test(texto) && !/agendar|marcar|aula|experimental|treinar|treino|hor[aá]rio/iu.test(texto);
      const semanaAtual = cadastro.remarcacao || pedido ? proximaSemanaCt(texto) : undefined;
      const semanaContexto = semanaAtual ?? cadastro.semanaSolicitada;
      const dataAtual = perguntaCalendario || outrosDias && !pedido && !recusa ? null : interpretarDataCt(preferencia, Date.now(), semanaContexto);
      if (dataAtual?.tipo === "ambigua") return `Você mencionou mais de uma data: ${dataAtual.datas.map(rotuloDataCt).join(" ou ")}. Qual delas você prefere?`;
      if (dataAtual?.tipo === "invalida") return dataAtual.mensagem;
      if (!acao && /(?:outr[oa]s? (?:datas?|dias?)|qualquer dia|sem prefer[eê]ncia de data)/iu.test(texto)) { cadastro.dataSolicitada = null; await salvar(cadastro); }
      if (!acao && dataAtual?.tipo === "data") { cadastro.dataSolicitada = dataAtual.data; await salvar(cadastro); }
      if (!acao && dataAtual?.tipo === "data" && cadastro.consulta && !cadastro.confirmada && !/remarc|cancel/iu.test(texto)) return atender(texto,{acao:"consultar",modalidade:cadastro.consulta.modalidade,idade:cadastro.consulta.idade,referenciaData:texto.slice(0,160),maisOpcoes:pediuAlternativas});
      if (!acao && cadastro.dataAlternativa && !cadastro.assuntoInformativo && /^(?:sim|quero(?: sim)?|pode ser)[.!\s]*$/iu.test(texto.trim())) {
        cadastro={...cadastro,dataSolicitada:cadastro.dataAlternativa,consulta:cadastro.consulta ? {...cadastro.consulta,data:cadastro.dataAlternativa}:undefined,dataAlternativa:undefined};
        await salvar(cadastro);
        return cadastro.opcoes.length === 1 ? atender("1") : "Qual desses horários fica melhor pra você?";
      }
      if (!acao && cadastro.aguardandoAjuda && cadastro.confirmada) {
        await salvar({ ...cadastro, aguardandoAjuda: false });
        if (/^(?:n[aã]o(?:,? obrigad[oa])?|nada(?: mais)?|s[oó] isso)[.!\s]*$/iu.test(texto.trim())) {
          const reservas = await reservasDoContato(banco, numero);
          const reserva = reservas.find(r => r.inicio === cadastro.reserva?.inicio);
          return reserva ? `Combinado! Aguardo você na aula de ${reserva.modalidade}, ${formatarOcorrenciaCt(reserva.inicio)}. Até lá!` : "Combinado! Se precisar de algo, é só chamar.";
        }
        if (/^(?:sim|quero|pode ser)[.!\s]*$/iu.test(texto.trim())) return "Claro! Como posso te ajudar?";
      }
      if (!acao && cadastro.reserva && !cadastro.confirmada && /^(?:n[aã]o(?:,? obrigad[oa])?)[.!\s]*$/iu.test(texto.trim())) {
        await salvar({ ...cadastro, reserva: undefined, aguardandoAlteracao: true });
        return "O que você gostaria de alterar?";
      }
      if (!acao && cadastro.aguardandoAlteracao && /^(?:sim|confirmo)[.!\s]*$/iu.test(texto.trim())) return "O que você gostaria de alterar nos dados da aula?";
      if (!acao && cadastro.reserva && !cadastro.confirmada && /^(?:sim|confirmo|confirmar|pode (?:confirmar|agendar)|est[aá] (?:certo|correto)|confirmado)[.!\s]*$/iu.test(texto.trim())) {
        if (cadastro.dataSolicitada && dataLocalCt(Date.parse(cadastro.reserva.inicio)) !== cadastro.dataSolicitada) return `Você pediu ${rotuloDataCt(cadastro.dataSolicitada)}, mas a conferência anterior era de outra data. Precisamos consultar e conferir a data correta antes de reservar.`;
        if (!correspondeTurno(cadastro.reserva.inicio, cadastro.turnoSolicitado)) return "Precisamos consultar e conferir uma aula no turno que você pediu antes de confirmar.";
        const resultado = await reservarAula(banco, cadastro.reserva, systemUserId,cadastro.remarcacao);
        await salvar({ ...cadastro, remarcacao:undefined,confirmada: resultado.id, aguardandoAjuda: false });
        const a = cadastro.opcoes.find(o => o.aulaId === cadastro.reserva?.aulaId && o.inicio === cadastro.reserva?.inicio);
        return confirmacaoFinalAula(a?.modalidade ?? "artes marciais",cadastro.reserva.inicio);
      }
      if (!acao) {
        const haOutraCrianca = cadastro.confirmada && cadastro.opcoes.some(opcao => opcao.idadeParticipante != null && !opcao.agendada);
        if ((!cadastro.reserva && !cadastro.confirmada || haOutraCrianca) && !pediuAlternativas && cadastro.opcoes.length) {
          const escolha = escolherHorario(texto,cadastro.opcoes);
          if (escolha === "ambigua") return "Esse horário aparece em mais de uma opção. Qual delas você prefere?";
          if (escolha !== null) {
            const opcao=cadastro.opcoes[escolha-1];
            if (opcao.agendada) return "Esse horário já está reservado. Qual a opção para a outra criança?";
            if (!correspondeTurno(opcao.inicio,cadastro.turnoSolicitado) || Date.parse(opcao.inicio)<=Date.now()) return "Vou precisar consultar de novo esse horário antes de seguir.";
            if (cadastro.dataAlternativa) cadastro={...cadastro,dataSolicitada:dataLocalCt(Date.parse(opcao.inicio)),dataAlternativa:undefined};
            await salvar({...cadastro,modalidadePendente:undefined,horarioSolicitado:undefined,opcaoEscolhida:escolha,
              ...(haOutraCrianca ? {confirmada:undefined,reserva:undefined} : {})});
            if(cadastro.remarcacao) {
              const r=cadastro.remarcacao;
              return atender(texto,{acao:'preparar',opcao:escolha,nome:r.nome,idade:r.idade,adultoSemIdade:r.adultoSemIdade,responsavel:r.responsavel});
            }
            const horario=new Date(opcao.inicio).toLocaleTimeString("pt-BR",{timeZone:"America/Bahia",hour:"2-digit",minute:"2-digit"});
            const pedirIdade=opcao.idadeParticipante == null && !cadastro.adultoSemIdade && cadastro.consulta?.idade == null;
            const participante = opcao.idadeParticipante == null ? "do participante" : `da criança de ${opcao.idadeParticipante} anos`;
            return `Boa! Vamos de ${horario}.\n\nPara reservar esse horário, qual o nome completo ${participante}${pedirIdade ? " e a idade" : ""}?`;
          }
        }
        if (cadastro.consultaPorDia && !cadastro.assuntoInformativo && !cadastro.reserva && !cadastro.confirmada && /^(?:sim|quero(?: sim)?|pode ser)[.!\s]*$/iu.test(texto.trim())) {
          if (!cadastro.adultoSemIdade && cadastro.consulta?.idade == null) return cadastro.participante === "crianca" ? "Qual é a idade de quem vai fazer a aula?" : "A aula seria para você ou para outra pessoa?";
          if (cadastro.opcaoEscolhida) return "Qual é o nome completo do participante?";
          if (cadastro.opcoes.length === 1 && !cadastro.opcaoEscolhida) return atender("1");
          if (cadastro.opcoes.length > 1) return "Qual desses horários fica melhor pra você?";
          return atender(texto,{acao:"consultar",modalidade:cadastro.consulta?.modalidade ?? null,idade:cadastro.consulta?.idade ?? null});
        }
        if (cadastro.consulta && !cadastro.confirmada && pediuAlternativas) return atender(texto, { acao: "consultar", modalidade: cadastro.consulta.modalidade, idade: cadastro.consulta.idade, maisOpcoes: true });
        if (cadastro.reserva && !cadastro.confirmada && /^(?:n[aã]o(?:,? (?:obrigad[oa]|quero(?: mais)?))?|cancelar|cancela|desisto)[.!\s]*$/iu.test(texto.trim())) {
          await salvar({ participante:cadastro.participante,adultoSemIdade:cadastro.adultoSemIdade,opcoes: cadastro.opcoes, consulta: cadastro.consulta, turnoSolicitado: cadastro.turnoSolicitado, dataSolicitada: cadastro.dataSolicitada });
          return "Conferência cancelada. Nenhuma reserva foi feita. Se quiser outra data, podemos consultar a agenda.";
        }
        if (/^(?:oi+|ol[aá]+|bom dia|boa tarde|boa noite)[!.\s]*$/iu.test(texto.trim())) {
          const reservas = await reservasDoContato(banco, numero);
          if (reservas.length) return `Olá! Há uma experimental para ${reservas[0].nome} de ${reservas[0].modalidade} em ${formatarOcorrenciaCt(reservas[0].inicio)}. Ficou alguma dúvida sobre seu agendamento?`;
          if (cadastro.reserva && !cadastro.confirmada) return `Olá! Sua preferência é ${formatarOcorrenciaCt(cadastro.reserva.inicio)}. A reserva ainda não foi confirmada. Quer continuar de onde paramos?`;
        }
        return null;
      }
      const dados = acaoAulasSchema.parse(acao);
      if (dados.acao === "consultar") {
        const maisOpcoes = dados.maisOpcoes || pediuAlternativas;
        const agenda = await consultarAulas(banco);
        const normalizar = (v: string) => { const nome = v.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").replace(/[^a-z]/g, ""); return ({ jiu: "jiujitsu", muay: "muaythai", tae: "taekwondo" } as Record<string,string>)[nome] ?? nome; };
        const idade = cadastro.adultoSemIdade ? null : dados.idade ?? cadastro.consulta?.idade ?? null;
        const objetivo = objetivoAtual ?? dados.objetivo ?? cadastro.objetivo;
        const recomendacao = recomendarObjetivo(objetivo, idade, cadastro.participante === "crianca");
        const preferida = modalidadeMencionada(texto) ?? cadastro.modalidadePreferida ?? null;
        const modalidade = preferida ?? (objetivo ? recomendacao?.modalidade ?? dados.modalidade : cadastro.consulta?.modalidade ?? dados.modalidade ?? null);
        const horario = pedido ?? (turnoAtual === undefined && (!pediuAlternativas || outrosDias) ? cadastro.horarioSolicitado : undefined);
        if (modalidade === "Muay Thai" && idade !== null && idade < 14) {
          await salvar({...cadastro,assuntoInformativo:'idadeMuay',opcoes:[],opcaoEscolhida:undefined,
            ...(!cadastro.confirmada ? {reserva:undefined}:{}),consulta:{...cadastro.consulta,modalidade,idade,mostradas:[]}});
          return respostaMuayInfantil(idade);
        }
        let chaveExplicacao = `${objetivo}:${modalidade}`;
        let introducao = objetivo && modalidade && (objetivoAtual || cadastro.objetivoExplicado !== chaveExplicacao) ? explicarBeneficioObjetivo(objetivo,modalidade,idade,cadastro.participante === "crianca") : "";
        const adultoSemIdade = idade === null && (cadastro.adultoSemIdade || cadastro.participante !== "crianca" && dados.adultoSemIdade === true);
        if (idade === null && !adultoSemIdade) {
          await salvar({...cadastro,objetivo,horarioSolicitado:horario ?? undefined,modalidadePendente:interesse.modalidade ?? cadastro.modalidadePendente,modalidadePreferida:preferida,turnoSolicitado:turnoAtual !== undefined ? turnoAtual : cadastro.turnoSolicitado,dataSolicitada:dataAtual?.tipo === "data" ? dataAtual.data : cadastro.dataSolicitada,consulta:{modalidade,idade,mostradas:[]}});
          if (cadastro.consultaPorDia && dataAtual?.tipo === "data") {
            const modalidades=[...new Set(agenda.aulas.filter(a=>ocorrenciasAula(a).some(inicio=>dataLocalCt(Date.parse(inicio))===dataAtual.data)).map(a=>a.modalidade))];
            return (modalidades.length ? `Nesse dia temos ${modalidades.join(", ")}!\n\n` : "") + (cadastro.participante === "crianca" ? "Qual é a idade de quem vai fazer a aula?" : "A aula é para você ou para outra pessoa?");
          }
          const existe = interesse.modalidade && agenda.aulas.some(a=>normalizar(a.modalidade)===normalizar(interesse.modalidade!));
          return (existe ? `Temos ${interesse.modalidade}, sim!\n\n` : "") + (introducao ? introducao+"\n\n" : "") + (cadastro.participante === "crianca" ? "Qual é a idade de quem vai fazer a aula?" : "A aula é para você ou para outra pessoa?");
        }
        const referencia = dataAtual ?? (!outrosDias && !semanaContexto && !cadastro.dataSolicitada && dados.referenciaData ? interpretarDataCt(dados.referenciaData) : null);
        if (referencia?.tipo === "ambigua") return `Qual destas datas você prefere: ${referencia.datas.map(rotuloDataCt).join(" ou ")}?`;
        if (referencia?.tipo === "invalida") return referencia.mensagem;
        const data = referencia?.tipo === "data" ? referencia.data : semanaAtual ? null : cadastro.dataSolicitada ?? null;
        const semana = semanaContexto && (!data || data >= semanaContexto.inicio && data < semanaContexto.fimExclusivo) ? semanaContexto : undefined;
        if (data && data < dataLocalCt()) return "A data que estávamos consultando já passou. Qual data futura você prefere?";
        if (semana && semana.fimExclusivo <= dataLocalCt()) return "Esse período já passou. Qual outra semana ou dia funciona pra você?";
        const turno = horario ? null : turnoAtual !== undefined ? turnoAtual : cadastro.turnoSolicitado ?? dados.turno ?? null;
        const mostradas = maisOpcoes && !recusa && semana?.inicio === cadastro.semanaSolicitada?.inicio && turno === (cadastro.consulta?.turno ?? null) && data === (cadastro.consulta?.data ?? null) && normalizar(modalidade ?? "") === normalizar(cadastro.consulta?.modalidade ?? "") && idade === cadastro.consulta?.idade ? cadastro.consulta.mostradas : [];
        const todasDisponiveis = ocorrenciasDisponiveis(agenda, idade, turno, adultoSemIdade, cadastro.remarcacao)
          .filter(opcao => diaDisponivel(opcao.inicio, cadastro.diasIndisponiveis, !recusa && dataAtual?.tipo === "data" ? dataAtual.data : undefined));
        const diasAnteriores=outrosDias && !recusa ? new Set(cadastro.opcoes.map(a=>new Date(Date.parse(a.inicio)-3*3600000).getUTCDay())) : new Set<number>();
        const dentroDaSemana = (inicio:string) => {
          if (!semana) return true;
          const dia = dataLocalCt(Date.parse(inicio));
          return dia >= semana.inicio && dia < semana.fimExclusivo;
        };
        if (horario) {
          const compativeis = todasDisponiveis.filter(a => dentroDaSemana(a.inicio) && (!modalidade || normalizar(a.modalidade) === normalizar(modalidade))
            && !diasAnteriores.has(new Date(Date.parse(a.inicio)-3*3600000).getUTCDay()));
          const { opcoes, selecionar, abertura } = opcoesParaHorario(horario, compativeis, cadastro.opcoes, data, modalidade);
          const indiceAnterior = selecionar ? cadastro.opcoes.findIndex(a => a.aulaId === opcoes[0].aulaId && Date.parse(a.inicio) === Date.parse(opcoes[0].inicio)) : -1;
          await salvar({ ...cadastro, adultoSemIdade, horarioSolicitado:!selecionar && opcoes.some(a => correspondeHorario(a.inicio,horario)) ? horario : undefined,
            horarioEscolhidoDireto:selecionar && indiceAnterior < 0,
            turnoSolicitado:null, dataSolicitada:data, semanaSolicitada:semana, consultaPorDia:true, reserva:undefined, confirmada:undefined, opcaoEscolhida:undefined,
            opcoes:indiceAnterior < 0 ? opcoes : cadastro.opcoes,
            dataAlternativa:data && opcoes.some(a => dataLocalCt(Date.parse(a.inicio)) !== data) ? dataLocalCt(Date.parse(opcoes[0].inicio)) : undefined,
            consulta:{ modalidade, idade, adultoSemIdade, turno:null, data, mostradas:opcoes.map(a=>a.aulaId) } });
          return selecionar ? atender(String(indiceAnterior < 0 ? 1 : indiceAnterior + 1)) : apresentarOpcoesHorario(abertura, opcoes);
        }
        const disponiveis=todasDisponiveis.filter(a=>dentroDaSemana(a.inicio) && (!data || dataLocalCt(Date.parse(a.inicio))===data) && !diasAnteriores.has(new Date(Date.parse(a.inicio)-3*3600000).getUTCDay()));
        let candidatas = disponiveis.filter(a => !modalidade || normalizar(a.modalidade) === normalizar(modalidade));
        let modalidadeOfertada = modalidade;
        if (!candidatas.length && objetivo && modalidade && !preferida) {
          const alternativas = alternativasPorObjetivo(objetivo,modalidade).filter(m=>disponiveis.some(a=>a.modalidade===m));
          const alternativa = alternativas.find(m=>disponiveis.some(a=>a.modalidade===m && !mostradas.includes(a.aulaId))) ?? alternativas[0];
          if (alternativa) {
            modalidadeOfertada=alternativa;
            candidatas=disponiveis.filter(a=>a.modalidade===alternativa);
            chaveExplicacao=`${objetivo}:${alternativa}`;
            introducao=objetivoAtual || cadastro.objetivoExplicado!==chaveExplicacao ? explicarBeneficioObjetivo(objetivo,alternativa,idade,cadastro.participante === "crianca",recomendacao?.modalidade) : "";
          }
        }
        let dataAlternativa:string|undefined;
        if (!candidatas.length && data) {
          const futuras=todasDisponiveis.filter(a=>dentroDaSemana(a.inicio) && (!modalidadeOfertada || normalizar(a.modalidade)===normalizar(modalidadeOfertada)) && dataLocalCt(Date.parse(a.inicio))>data).sort((a,b)=>a.inicio.localeCompare(b.inicio));
          if (futuras.length) { dataAlternativa=dataLocalCt(Date.parse(futuras[0].inicio)); candidatas=futuras.filter(a=>dataLocalCt(Date.parse(a.inicio))===dataAlternativa); }
        }
        const opcoes = selecionarExperimentais(priorizarInfantil(candidatas, idade, modalidade, mostradas), mostradas, Boolean((semana || recusa) && !data));
        const horariosJaConhecidos=outrosDias && todasDisponiveis.some(a=>dentroDaSemana(a.inicio) && (!modalidadeOfertada || normalizar(a.modalidade)===normalizar(modalidadeOfertada)));
        await salvar({ remarcacao:cadastro.remarcacao,participanteProprio:cadastro.participanteProprio,dataAlternativa,assuntoInformativo:undefined,consultaPorDia:cadastro.consultaPorDia,objetivo,modalidadePendente:interesse.modalidade ?? cadastro.modalidadePendente,modalidadePreferida:preferida,objetivoExplicado:introducao ? chaveExplicacao : cadastro.objetivoExplicado,participante:cadastro.participante,adultoSemIdade,opcoes, turnoSolicitado: turno, dataSolicitada: data, diasIndisponiveis:cadastro.diasIndisponiveis, semanaSolicitada:semana, consulta: { modalidade, idade, adultoSemIdade, turno, data, mostradas: [...mostradas, ...opcoes.map(a => a.aulaId)] } });
        if (semana && !opcoes.length && !data) {
          const modalidadeTexto = modalidadeOfertada ? ` de ${modalidadeOfertada}` : "";
          const turnoTexto = turno ? " nesse turno" : "";
          return candidatas.length || horariosJaConhecidos
            ? "Esses são os horários disponíveis nessa semana. Quer ver outra semana?"
            : `Não temos horário${modalidadeTexto}${turnoTexto} nessa semana. Quer ver outro período?`;
        }
        const abertura = recusa ? "Entendi! Olha o que temos em outro dia:"
          : semanaAtual && !data ? (opcoes.length === 1 ? "Pra semana que vem, tenho este horário:" : "Pra semana que vem, tenho estes horários:")
          : aberturaHorarios(texto, opcoes.length, turno, Boolean(maisOpcoes));
        const resposta = opcoes.length ? `${dataAlternativa ? `Para ${rotuloDataCt(data!)} não temos turma${modalidadeOfertada ? ` de ${modalidadeOfertada}` : ""}${turno ? " no período que você pediu" : ""}${idade !== null ? " para essa idade" : ""}. Mas temos estas próximas aulas:` : outrosDias ? "Também temos:" : abertura}\n\n${opcoes.map((a,i) => `${i+1}. ${a.modalidade} · ${a.turma} · ${formatarOcorrenciaCt(a.inicio)}`).join("\n")}\n\n${opcoes.length === 1 ? "Esse horário funciona pra você?" : "Qual fica melhor pra você?"}` : semHorarios(modalidadeOfertada,turno,data ? rotuloDataCt(data) : null,candidatas.length>0 || horariosJaConhecidos,idade);
        const existeModalidade = preferida && !candidatas.length && agenda.aulas.some(a=>normalizar(a.modalidade)===normalizar(preferida));
        return (introducao ? introducao+"\n\n" : "") + (existeModalidade ? `Temos aulas de ${preferida} no CT. ` : "") + resposta;
      }
      const indiceEscolhido = cadastro.horarioEscolhidoDireto && cadastro.opcaoEscolhida === 1 ? 1 : dados.opcao;
      if (cadastro.opcaoEscolhida && indiceEscolhido !== cadastro.opcaoEscolhida) return "Você tinha escolhido outro horário. Quer manter a escolha anterior ou mudar?";
      const opcao = cadastro.opcoes[indiceEscolhido - 1];
      if (!opcao) throw new FalhaAtendimento("agenda_inconsistente");
      if (Date.parse(opcao.inicio)<=Date.now()) {
        await salvar({...cadastro,opcoes:[],opcaoEscolhida:undefined,reserva:undefined});
        return "Esse horário já passou. Precisamos escolher uma próxima aula antes de agendar. Nenhuma reserva foi feita.";
      }
      if (cadastro.dataSolicitada && dataLocalCt(Date.parse(opcao.inicio)) !== cadastro.dataSolicitada) return `A opção anterior não é de ${rotuloDataCt(cadastro.dataSolicitada)}. Precisamos consultar a data solicitada antes de reservar.`;
      if (!correspondeTurno(opcao.inicio, cadastro.turnoSolicitado)) return "Precisamos consultar uma aula no turno que você pediu antes de conferir os dados.";
      if (!cadastro.opcaoEscolhida) return "Qual dos horários apresentados você quer agendar?";
      if (opcao.idadeParticipante != null && dados.idade != null && dados.idade !== opcao.idadeParticipante)
        return `Esse horário foi oferecido para a criança de ${opcao.idadeParticipante} anos. Qual criança você quer agendar primeiro?`;
      const idadeAluno = opcao.idadeParticipante ?? (cadastro.adultoSemIdade ? null : dados.idade);
      if (opcao.modalidade === "Muay Thai" && idadeAluno !== null && idadeAluno < 14) throw new FalhaAtendimento("muay_adaptado");
      const adultoSemIdade = idadeAluno === null && (cadastro.adultoSemIdade || cadastro.participante !== "crianca" && dados.adultoSemIdade === true);
      const aluno = alunoSchema.parse({ nome: limparNomeParticipante(dados.nome), idade: idadeAluno, adultoSemIdade, telefone: `+${numero}`, responsavel: adultoSemIdade ? "" : dados.responsavel });
      const agenda = await consultarAulas(banco), aula = agenda.aulas.find(a => a.id === opcao.aulaId);
      if (aula && !aulaProgramadaCt(aula)) {
        await salvar({...cadastro,opcoes:[],opcaoEscolhida:undefined,reserva:undefined});
        return RESPOSTA_SABADO_CT;
      }
      if (!aula || !ocorrenciasAula(aula).includes(opcao.inicio) || !elegivelParaExperimental(aula, aluno.idade, aluno.adultoSemIdade)) return "Esta opção precisa de conferência da equipe para a idade informada. Nenhuma reserva foi feita.";
      const anterior=cadastro.reserva;
      const reserva=anterior && anterior.aulaId===opcao.aulaId && anterior.inicio===opcao.inicio && JSON.stringify(anterior.aluno)===JSON.stringify(aluno)
        ? anterior : {aulaId:opcao.aulaId,inicio:opcao.inicio,aluno,solicitacaoId:randomUUID(),conferido:true as const};
      await salvar({...cadastro,modalidadePendente:undefined,aguardandoAlteracao:false,aguardandoAjuda:false,reserva});
      const resultado=await reservarAula(banco,reserva,systemUserId,cadastro.remarcacao);
      const opcoes = opcao.idadeParticipante != null
        ? cadastro.opcoes.map((oferta, indice) => indice === indiceEscolhido - 1 ? {...oferta,agendada:true} : oferta)
        : cadastro.opcoes;
      await salvar({...cadastro,remarcacao:undefined,semanaSolicitada:undefined,modalidadePendente:undefined,aguardandoAlteracao:false,aguardandoAjuda:false,reserva,confirmada:resultado.id,opcoes});
      return confirmacaoFinalAula(opcao.modalidade,opcao.inicio);
    } catch (erro) {
      if (erro instanceof ZodError) return `Para continuar, preciso conferir os dados: ${erro.issues[0]?.message ?? "informe os dados completos do participante"}. Nenhuma reserva foi feita.`;
      if (erro instanceof ErroDeNegocio) return `${erro.message} Nenhuma nova reserva foi confirmada.`;
      throw erro;
    }
  };
}
