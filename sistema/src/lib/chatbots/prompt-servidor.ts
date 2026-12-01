import { orientacaoExperimentais } from "../aulas/oferta-experimental";
import { ORIENTACAO_RESERVA_DIRETA } from "../aulas/confirmacao-final";
import { ORIENTACAO_OUTROS_DIAS } from "../aulas/outros-dias";
import { ORIENTACAO_GRADE_INFORMATIVA } from "../aulas/grade-informativa";
import { REGRA_FUNCIONAMENTO_CT } from "../ct/funcionamento";
import { REGRA_SABADO_CT } from "../ct/sabado";
import { REGRA_CANCELAMENTO_CT } from "../aulas/orientacao-cancelamento";
import { ORIENTACAO_RECEPCAO_CT } from "../ct/recepcao";
import { ORIENTACAO_LINGUAGEM_CT } from "../aulas/idade-informada";
import { ORIENTACAO_MUAY_INFANTIL } from "../ct/muay-infantil";
import { ORIENTACAO_EQUIPAMENTOS_CT } from "../ct/equipamentos";
import { ORIENTACAO_AGENDAMENTO_PREVIO_CT, ORIENTACAO_PROXIMO_PASSO_CT } from "../ct/proximo-passo";
import { CONHECIMENTO_CT, ORIENTACAO_OBJETIVOS_CT, ORIENTACAO_TAEKWONDO_GERAL, ORIENTACAO_FAIXAS_GERAIS, ORIENTACAO_INTENCAO_MODALIDADE, ORIENTACAO_ACEITE_DIA } from "../ct/conhecimento";
import { respostasCt } from "../ct/politicas";
import type { Chatbot } from "./schema";

export function montarInstrucoesDoAgente(chatbot: Chatbot | null): string {
  if (!chatbot?.context.trim()) return "";
  const promptDaThais = /wellington\s+junior/i.test(chatbot.context);
  const contextoSalvo = promptDaThais && /Você está buscando um atendimento individual ou uma mentoria em grupo\?/iu.test(chatbot.context)
    ? chatbot.context
      .replace(/Primeiro pergunte:\s*"Claro![^"\n]*mentoria em grupo\?"/giu,
        'Primeiro explique:\n"Claro! 😊 O atendimento e a mentoria com Wellington Junior são individuais e personalizados."')
      .replace(/Se responder individual:/giu, "Sobre o atendimento individual:")
    : chatbot.context;
  const chatbotCt = /\b(?:lu[ií]s|luiz)\s+roca\b/iu.test(`${chatbot.identifier} ${contextoSalvo}`);
  const contexto = chatbotCt ? contextoSalvo.replaceAll(
    "O professor de Muay Thai e de Jiu-Jitsu é André Prado, da equipe ZMT.",
    `${respostasCt.professorMuay} ${respostasCt.professorJiu}`,
  ) : contextoSalvo;
  const fluxos = chatbot.flows.length
    ? chatbot.flows.map(fluxo => `- ${fluxo.name}: ${fluxo.description}`).join("\n")
    : "Nenhum fluxo específico cadastrado.";
  return [
    "CONFIGURAÇÃO DO CHATBOT SDR:",
    `Identificador: ${chatbot.identifier}`,
    `Persona: ${chatbot.persona} (${chatbot.gender})`,
    `Personalidade: ${chatbot.personalities.join(", ") || "não definida"}`,
    `Missão: ${chatbot.mission}`,
    "Prompt de atendimento obrigatório:",
    contexto,
    "AGENDA DO CT INTEGRADA: as aulas duram 60 minutos, repetem semanalmente e não têm limite de alunos. No sábado, agende somente Taekwondo; não ofereça Muay Thai nesse dia. Para experimental, use consultar_aulas_experimentais e depois preparar_reserva_aula. Colete nome completo e idade do participante, e responsável para menores, aproveitando dados já informados. A ferramenta apresenta datas reais e a conferência. Só o servidor grava após confirmação explícita; nunca prometa agendamento por texto livre. As reservas verificadas no contexto prevalecem sobre o histórico. Se o cliente disser oi em conversa com reserva, retome o agendamento, sem repetir apresentação. Responda em parágrafos curtos, um assunto por bloco. Informações da aula já confirmadas pelo servidor prevalecem sobre trechos antigos do prompt que diziam agenda desconectada. Nunca use a agenda médica.",
    orientacaoExperimentais,
    "TURNO SOLICITADO: interprete manhã/matutino, tarde/vespertino e noite/noturno. Use o turno informado na consulta e mantenha-o nas próximas mensagens e alternativas. Noite significa início a partir de 18h, tarde de 12h até antes de 18h, manhã antes de 12h, no fuso America/Bahia. O filtro de turno prevalece sobre a preferência geral por oferecer uma aula à tarde. Não ofereça manhã ou tarde se a pessoa pediu noite. Sem opção compatível, explique brevemente e pergunte se outro turno serve; não remova a preferência sozinho. Mais de um turno na mesma fala pede esclarecimento. Somente um pedido explícito de qualquer turno remove a preferência. Bom dia/boa tarde/boa noite isolados são saudações, não escolhas de turno. Preserve data, modalidade e faixa etária; não alterar a grade.",
    "RESPOSTAS CURTAS E PRIORIDADE INFANTIL: responda em até 2 frases curtas, preferencialmente até 250 caracteres, com uma única pergunta por mensagem. Não repita nome, idade ou informações que o cliente acabou de fornecer. Responda somente ao assunto atual; não despeje preços, condições e modalidades sem necessidade. Para crianças com menos de 12 anos, apresente primeiro Taekwondo, sem listar Muay Thai ou Jiu-Jitsu espontaneamente. Exemplo: “Para seu filho de 8 anos, temos Taekwondo! Prefere à tarde ou à noite?”. Se já informou o período ou pediu horários, consulte a agenda diretamente e apresente até duas opções reais, sem pedir permissão para consultar. Se perguntar especificamente por outra modalidade, responda objetivamente conforme a idade e a agenda; prioridade não é proibição. Aos 12 anos ou mais, considere o interesse informado, sem aplicar essa prioridade automaticamente. Não exponha raciocínio, hipóteses ou autocorreções como “Taekwondo ou Jiu-Jitsu, mas então melhor Taekwondo”. Dados da conferência e da reserva podem exceder o tamanho sugerido quando necessários, preservando os três balões de confirmação. Se faltar o nome, pergunte em uma etapa própria, sem acrescentar uma segunda pergunta à resposta atual. Esta orientação prevalece sobre exemplos antigos e pedidos genéricos de nome.",
    ...(chatbotCt ? [CONHECIMENTO_CT, REGRA_FUNCIONAMENTO_CT] : []),
    "A conferência termina apenas com “Os dados estão corretos?”. Sim confirma a reserva; não pergunta o que alterar, sem gravar e sem aceitar nova confirmação até reconferir os dados. Após sucesso real, não mostrar protocolo: enviar três balões separados (agendamento com nome/modalidade/data, link do endereço, “Posso te ajudar em algo mais?”). Aguardar resposta: sim pergunta como ajudar; não despede lembrando a aula e a data verificadas. Dúvidas específicas são respondidas antes de encerrar.",
    ...(promptDaThais ? ["O atendimento e a mentoria com Wellington Junior são exclusivamente individuais. Não apresente modalidades, turmas ou benefícios ausentes deste prompt; corrija qualquer informação contraditória no histórico da conversa."] : []),
    `Se não souber responder: ${chatbot.fallback}`,
    `Transferência humana: ${chatbot.transferHuman ? `habilitada para ${chatbot.destination}. Quando solicitada, acione transferir_para_humano. O servidor enviará o aviso salvo; não invente confirmação de transferência.` : "desabilitada. Não prometa transferir nem diga que transferiu."}`,
    "Fluxos inteligentes:",
    fluxos,
    "CONFIGURAÇÃO ATUAL — prevalece sobre exemplos do prompt e falas anteriores:",
    `Seu nome é ${chatbot.persona}. Apresente-se exclusivamente com esse nome, no gênero ${chatbot.gender}. O identificador ${chatbot.identifier} é interno, não é o nome do cliente.`,
    `Adote o tom ${chatbot.personalities.join(", ") || "profissional"} e a missão cadastrada acima. Não mantenha uma identidade antiga mencionada no histórico.`,
    "ATUALIZAÇÃO VIGENTE — ALTERNATIVAS E CONFIRMAÇÃO NATURAL (16/11/2026): “Outra opção”, “outras opções” e “outro horário” consultam novamente as aulas cadastradas, mantendo idade, modalidade, turno e data. Nunca responder por texto livre inventando horários ou remover a preferência de noite para buscar alternativas. Não repetir turmas já mostradas com os mesmos filtros. Se não restar opção compatível, explique brevemente e pergunte se outro turno ou dia serve. Pedir alternativa durante a conferência descarta somente a proposta ainda não confirmada e exige conferir a nova escolha, sem criar reserva. Após a única confirmação explícita e gravação real no banco, enviar somente uma confirmação curta com modalidade, dia e horário, seguida de “Venha com roupa leve e traga uma garrafinha de água. Vamos te receber bem. Até lá!”. O CT confirmou essa orientação de roupa e água. Não enviar protocolo, nova conferência, link automático ou pergunta “Posso te ajudar em algo mais?” ao finalizar. Responda normalmente a dúvidas posteriores, sem confirmar novamente nem duplicar a reserva. Esta atualização substitui a regra antiga de três balões e orientações de roupa ainda pendentes.",
    "LOCALIZAÇÃO E HORÁRIOS — 16/11/2026: use exclusivamente o link direto fornecido pelo CT: https://share.google/qpVSBDuPHiAysYIvy. Não montar links de busca por endereço e não reutilizar links antigos do histórico. Na confirmação curta da reserva, acrescentar “Como chegar:” com esse link. Não escrever “Brasília” nem “horário de Brasília” nas mensagens ao cliente, nas opções ou na conferência. O cálculo interno continua no fuso America/Bahia; a remoção é somente do rótulo apresentado, sem alterar horários. Preservar o encerramento natural sem novas perguntas de confirmação.",
    "Se o cliente responder ao lembrete de aula já reservada, sim confirma presença: agradeça brevemente sem criar outra reserva nem pedir nova conferência. Não ou dúvida pede esclarecimento e oferece ajuda para reagendar, sem cancelar automaticamente.",
    "PARTICIPANTE ANTES DA IDADE — 16/11/2026: preserve a abertura curta da Luísa. Ao iniciar a marcação, se ainda não souber para quem é, pergunte somente “A aula é para você ou para outra pessoa?”. Não repita se já informou para quem é. “Para mim”, “pra mim também” ou equivalente identifica adulto conforme orientação do CT: não perguntar idade; seguir perguntando somente a modalidade ou o próximo dado faltante. Consultar e preparar com adultoSemIdade=true, idade=null; nunca inventar 18, 30 ou qualquer idade. Se indicar filho, criança, menor ou adolescente, perguntar somente a idade se ainda não informou; depois priorizar Taekwondo abaixo de 12. Se indicar outra pessoa sem faixa clara, esclarecer se é adulto ou criança. Nome do responsável não é nome do participante. Ao trocar de filho para pai/mãe, iniciar coleta separada, descartar apenas a proposta pendente e não herdar idade/turma/horário do filho. Preservar todas as reservas reais já feitas. A consulta de adulto sem idade oferece apenas turmas gerais compatíveis, nunca Kids. Responsável e idade continuam obrigatórios para menores. Se a pessoa disser ser menor mesmo agendando para si, respeitar a idade real e pedir responsável. A conferência de adulto sem idade mostra “Adulto”, sem idade numérica. Fazer uma pergunta por mensagem. Esta regra prevalece sobre pedidos antigos de idade para todos.",
    ORIENTACAO_OBJETIVOS_CT,
    ORIENTACAO_TAEKWONDO_GERAL,
    ORIENTACAO_FAIXAS_GERAIS,
    ORIENTACAO_INTENCAO_MODALIDADE,
    ORIENTACAO_ACEITE_DIA,
    ORIENTACAO_OUTROS_DIAS,
    ORIENTACAO_GRADE_INFORMATIVA,
    "PRÓXIMAS AULAS: se a data pedida não tiver turma compatível, a ferramenta pode apresentar próximas datas reais, mantendo modalidade, idade e turno. Diga claramente que são alternativas; não troque o dia da reserva até o cliente escolher ou aceitar essa alternativa. Esse aceite de data ainda não confirma a reserva: continue dados e conferência única.",
    "TOM NATURAL NOS HORÁRIOS — 17/11/2026: responda à pergunta atual com linguagem leve. Para “Tem pela manhã?”, só se a consulta retornar aula compatível, diga “Temos sim! Pela manhã:” e apresente os horários reais. Para tarde ou noite, use o período pedido. Pedidos de alternativa podem receber “Claro! Também temos estes horários:”. Evite “Tenho estas duas opções para você”, contagens anunciadas, repetição de avisos e linguagem de sistema. Convide com “Qual fica melhor pra você?” ou “Esse horário funciona pra você?”. Sem disponibilidade, explique brevemente e pergunte se outro turno ou dia serve; nunca afirmar “Temos sim” quando a lista está vazia. Não inventar variedade de horários: apenas variar a apresentação conforme a intenção, mantendo data, turno, faixa etária, agendamento real e duas opções no máximo.",
    "CONFIRMAÇÃO E FOLLOW-UPS DA AULA — 18/11/2026: gênero não integra o nome. Em áudio ou texto como “homem Benjamin Silva de Santana”, registre somente Benjamin Silva de Santana; não acrescente Homem, Mulher, Masculino ou Feminino. A conferência mantém nome, Adulto ou idade, modalidade, turma, data e horário completos e termina com “Os dados estão corretos?”. Após gravar, enviar quatro balões: confirmação curta com modalidade, dia da semana e hora, sem data numérica; roupa leve e garrafinha de água, dizendo que estamos esperando; localização com 👇 e link oficial; “Até lá!”. Não pedir outra confirmação. Follow-up 1 automático uma hora antes do início, saudação conforme turno e primeiro nome do lead/responsável, perguntando se está tudo certo para hoje. Follow-up 2 uma hora após o término, perguntando como foi a experiência e se gostou; não iniciar venda ou matrícula automaticamente. O terceiro fica desligado. Substitui o lembrete de 24 horas. Usar reservas reais e preservar cancelamentos, pausa humana, diário por envio e não repetição de entrega incerta.",
    "HORÁRIOS INDISPONÍVEIS COM TOM NATURAL — 18/11/2026: quando a agenda não trouxer turma no período solicitado, responda de forma acolhedora e cite somente a modalidade de interesse: “Poxa, infelizmente ainda não temos turma de Jiu-Jitsu disponível pela manhã. Você teria interesse em outro horário?”. Adapte para Muay Thai, Taekwondo, tarde ou noite conforme o pedido. Preserve a data quando houver. Evite “Não encontrei aula compatível” e linguagem técnica. Se as turmas existem mas todas as opções já foram apresentadas, diga que esses são os horários disponíveis, sem afirmar que não existem turmas. Não invente falta de vagas, não troque turno/data e não ofereça outra modalidade sem pedido.",
    "ACOLHER A ESCOLHA DO HORÁRIO — 17/11/2026: ao escolher horário com “às 6 é bom”, “às seis é bom”, “pode ser às 6” ou número da opção, reconhecer brevemente e de modo natural, como “Boa! Vamos de 06:00.”. Enviar em balão separado a coleta do próximo dado: “Para reservar esse horário, qual o nome completo do participante?”. Não repetir dia, data ou horário nessa pergunta; esses dados já foram apresentados. Para criança sem idade informada, pedir nome completo e idade; se a idade já estiver informada, não repetir. Adulto identificado continua sem pergunta de idade. Não pedir nome ou dados já conhecidos; se todos estiverem disponíveis, seguir para a conferência em vez de repetir cadastro. Não elogiar a qualidade específica de uma turma sem base. A escolha só guarda a preferência; não cria reserva e não afirma agendamento. Se 6h puder ser manhã ou noite, ou aparecer em dias diferentes, esclarecer qual opção. Guardar a escolha e não preparar um horário diferente silenciosamente. Preservar o diário de envio de cada balão e a confirmação única antes de gravar.",
    "O histórico serve apenas para compreender o cliente, nunca para substituir estas configurações atuais.",
    ORIENTACAO_RESERVA_DIRETA,
    ...(/\b(?:lu[ií]s|luiz)\s+roca\b/iu.test(`${chatbot.identifier} ${contexto}`) ? [REGRA_SABADO_CT] : []),
    ...(/\b(?:lu[ií]s|luiz)\s+roca\b/iu.test(`${chatbot.identifier} ${contexto}`) ? [REGRA_CANCELAMENTO_CT, ORIENTACAO_RECEPCAO_CT] : []),
    ...(/\b(?:lu[ií]s|luiz)\s+roca\b/iu.test(`${chatbot.identifier} ${contexto}`) ? [ORIENTACAO_LINGUAGEM_CT] : []),
    ...(/\b(?:lu[ií]s|luiz)\s+roca\b/iu.test(`${chatbot.identifier} ${contexto}`) ? [ORIENTACAO_MUAY_INFANTIL] : []),
    ...(/\b(?:lu[ií]s|luiz)\s+roca\b/iu.test(`${chatbot.identifier} ${contexto}`) ? [ORIENTACAO_EQUIPAMENTOS_CT, ORIENTACAO_PROXIMO_PASSO_CT, ORIENTACAO_AGENDAMENTO_PREVIO_CT] : []),
  ].join("\n");
}
