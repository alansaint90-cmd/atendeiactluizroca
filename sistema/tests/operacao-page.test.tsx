import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { OperacaoPage } from "@/components/operacao/page";
import { carregarOperacao } from "@/lib/actions/operacao";
import { carregarPainel } from "@/lib/actions/painel";
import { carregarAgendaAulas } from "@/lib/actions/aulas";
import { excluirMensagemConversa, excluirMensagemParaTodos } from "@/lib/actions/atendimento";
vi.mock("@/lib/actions/aulas", () => ({ carregarAgendaAulas: vi.fn() }));
vi.mock("@/lib/actions/operacao", () => ({ carregarOperacao: vi.fn() }));
vi.mock("@/lib/actions/painel", () => ({ carregarPainel: vi.fn() }));
vi.mock("@/lib/actions/atendimento", () => ({ assumirAtendimento: vi.fn(), enviarMensagemManual: vi.fn(), validarCanalAtendimento: vi.fn(), excluirMensagemConversa: vi.fn(), excluirMensagemParaTodos: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.useRealTimers(); });
const painelVazio = { abertas: 0, pendentes: 0, atendimentoIa: 0, atendimentoHumano: 0,
  novas: 0, atendidasIa: 0, atendidasHumano: 0, totalAtendidas: 0, canais: [], contatos: [], evolucao: [], atualizadoEm: "2026-09-17T10:00:00.000Z" };

test("caixa de entrada usa o novo layout sem o bloco de avisos ou data de atualização", async () => {
  vi.mocked(carregarOperacao).mockResolvedValue({ok:true,dados:{abertas:0,pendentes:0,qualificados:0,taxaResposta:0,totalContatos:0,contatos:[],conversas:[],volume:[],atualizadoEm:new Date().toISOString()}});
  render(<OperacaoPage rota="inbox"/>);
  expect(await screen.findByRole("region",{name:"Caixa de entrada do WhatsApp"})).toBeInTheDocument();
  expect(screen.queryByText(/Dados reais do WhatsApp/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Atualizado em/)).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Atualizar conversas"})).toBeInTheDocument();
});

test.each(["painel", "todos"] as const)("exclui só a mensagem escolhida no escopo %s e atualiza o histórico", async escopo => {
  const instante = "2026-11-12T14:00:00Z";
  const atualizadoEm = "2026-11-12T14:00:00.123456Z";
  const primeira = { id: "mensagem-1", conteudo: "Mensagem que fica", direcao: "inbound", instante, atualizadoEm };
  const segunda = { ...primeira, id: "mensagem-2", conteudo: "Mensagem para excluir", direcao: "outbound", podeExcluirParaTodos: true };
  const conversa = { id: "conversa-1", nome: "Aluno de teste", telefone: null, canal: "CT", status: "open", mensagens: [primeira, segunda] };
  const resumo = { abertas: 1, pendentes: 0, qualificados: 0, taxaResposta: 0, totalContatos: 1, contatos: [], volume: [], atualizadoEm };
  vi.mocked(carregarOperacao)
    .mockResolvedValueOnce({ ok: true, dados: { ...resumo, conversas: [conversa] } })
    .mockResolvedValue({ ok: true, dados: { ...resumo, conversas: [{ ...conversa, mensagens: [primeira] }] } });
  vi.mocked(excluirMensagemConversa).mockResolvedValue({ ok: true, dados: undefined });
  vi.mocked(excluirMensagemParaTodos).mockResolvedValue({ ok: true, dados: undefined });
  render(<OperacaoPage rota="inbox" />);

  const artigo = await screen.findByRole("article", { name: "Mensagem enviada" });
  vi.useFakeTimers();
  const botao = within(artigo).getByRole("button", { name: /Opções da mensagem enviada/ });
  expect(botao).toHaveTextContent(/^⋯$/);
  fireEvent.click(botao);
  const item = screen.getByRole("menuitem", { name: "Excluir mensagem" });
  expect(item).toHaveFocus();
  fireEvent.click(item);
  const dialogo = screen.getByRole("alertdialog", { name: "Excluir mensagem" });
  const excluir = within(dialogo).getByRole("button", { name: "Excluir mensagem" });
  expect(within(dialogo).getByRole("radio", { name: "Excluir para mim" })).toBeDisabled();
  expect(excluir).toBeDisabled();
  expect(excluirMensagemConversa).not.toHaveBeenCalled();
  for (let segundo = 0; segundo < 3; segundo++) act(() => vi.advanceTimersByTime(1000));
  expect(excluir).toBeDisabled();
  fireEvent.click(within(dialogo).getByRole("radio", { name: escopo === "todos" ? "Excluir para todos" : "Excluir só do painel" }));
  await act(async () => { fireEvent.click(excluir); });

  const [usada, outra] = escopo === "todos" ? [excluirMensagemParaTodos, excluirMensagemConversa] : [excluirMensagemConversa, excluirMensagemParaTodos];
  expect(usada).toHaveBeenCalledExactlyOnceWith({ id: segunda.id, conversaId: conversa.id, atualizadoEm });
  expect(outra).not.toHaveBeenCalled();
  expect(screen.queryByText(segunda.conteudo)).not.toBeInTheDocument();
  expect(screen.getAllByText(primeira.conteudo)).toHaveLength(2);
  expect(screen.getByRole("status")).toHaveTextContent(escopo === "todos" ? "A Evolution aceitou o pedido" : "Mensagem excluída do histórico.");
});

test("gerente vê métricas reais, percentual e abre a agenda", async () => {
  vi.mocked(carregarPainel).mockResolvedValue({ ok: true, dados: { ...painelVazio, novas: 24, atendidasIa: 18, totalAtendidas: 24 } });
  vi.mocked(carregarAgendaAulas).mockResolvedValue({ ok: true, dados: { aulas: [{ id: "aula-teste", modalidade: "Modalidade Teste", turma: "Turma Teste", professor: "Professor Teste", inicio: new Date(Date.now() + 86400000).toISOString(), duracao: 60, capacidade: 2, idadeMinima: 18, idadeMaxima: 80, atualizadoEm: new Date().toISOString() }], reservas: [] } });
  const abrir = vi.fn();
  render(<OperacaoPage rota="dashboard" podeVerAgenda aoVerAgenda={abrir} />);
  const resumo = within(screen.getByRole("region", { name: "Resumo do atendimento" }));
  expect(await resumo.findByText("75% das conversas atendidas")).toBeInTheDocument();
  expect(await resumo.findByText("Nas turmas futuras do CT")).toBeInTheDocument();
  expect(resumo.getByText("0")).toBeInTheDocument();
  expect(resumo.getByText("2")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Ver agenda" }));
  expect(abrir).toHaveBeenCalledOnce();
  const consultas = within(screen.getByRole("region", { name: "Próximas aulas experimentais" }));
  expect(consultas.getByText("Modalidade Teste")).toBeInTheDocument();
  expect(consultas.getByText(/Turma Teste/)).toBeInTheDocument();
  expect(consultas.queryByText("Paciente fictício")).not.toBeInTheDocument();
  fireEvent.click(consultas.getByRole("button", { name: "Ver agenda de aulas" }));
  expect(abrir).toHaveBeenCalledTimes(2);
});

test("SDR não solicita dados da agenda e falha não simula vagas vazias", async () => {
  vi.mocked(carregarPainel).mockResolvedValue({ ok: true, dados: painelVazio });
  const tela = render(<OperacaoPage rota="dashboard" />);
  await screen.findByText("Nenhum contato com atividade no período.");
  expect(carregarAgendaAulas).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", { name: "Próximas aulas experimentais" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Ver agenda" })).not.toBeInTheDocument();
  tela.unmount();
  vi.mocked(carregarAgendaAulas).mockResolvedValue({ ok: false, erro: "Agenda indisponível." });
  render(<OperacaoPage rota="dashboard" podeVerAgenda aoVerAgenda={vi.fn()} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Agenda indisponível.");
  await screen.findByText("Nenhum contato com atividade no período.");
  const resumo = within(screen.getByRole("region", { name: "Resumo do atendimento" }));
  expect(resumo.getAllByText("—")).toHaveLength(2);
});

test("dashboard usa os últimos sete dias e omite os blocos removidos", async () => {
  vi.mocked(carregarPainel).mockResolvedValue({ ok: true, dados: painelVazio });
  render(<OperacaoPage rota="dashboard" />);
  expect(await screen.findByText("Nenhum contato com atividade no período.")).toBeInTheDocument();
  expect(carregarPainel).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText("Atendimento com IA").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Atendimento humano").length).toBeGreaterThan(0);
  expect(screen.queryByText("Leads qualificados")).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Resumo geral" })).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Resumo do período" })).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Filtros do painel" })).toBeInTheDocument();
  expect(screen.queryByText("Uma manhã bem organizada")).not.toBeInTheDocument();
  expect(carregarPainel).toHaveBeenCalledWith(expect.objectContaining({ canalId: null }));
  fireEvent.click(screen.getByRole("button", { name: "Hoje", exact: true }));
  await waitFor(() => expect(carregarPainel).toHaveBeenCalledTimes(2));
  const filtroHoje = vi.mocked(carregarPainel).mock.calls[1][0];
  expect(new Date(filtroHoje.fim).getTime() - new Date(filtroHoje.inicio).getTime()).toBe(86400000);
  fireEvent.click(screen.getByRole("button", { name: "Intervalo personalizado" }));
  fireEvent.change(screen.getByLabelText("De"), { target: { value: "2026-10-01" } });
  fireEvent.change(screen.getByLabelText("Até"), { target: { value: "2026-10-05" } });
  fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
  await waitFor(() => expect(carregarPainel).toHaveBeenCalledTimes(3));
});

test("falha de consulta não vira banco vazio e sessão recusada remove dados anteriores", async () => {
  vi.mocked(carregarOperacao).mockResolvedValue({ ok: false, erro: "Acesso recusado." });
  render(<OperacaoPage rota="contacts" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Acesso recusado.");
  expect(screen.queryByText(/0 contatos cadastrados/)).not.toBeInTheDocument();
});

test("falha do painel não mostra zeros como dados consultados", async () => {
  vi.mocked(carregarPainel).mockResolvedValue({ ok: false, erro: "Acesso recusado." });
  render(<OperacaoPage rota="dashboard" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Acesso recusado.");
  expect(screen.queryByLabelText("Resumo geral")).not.toBeInTheDocument();
});
