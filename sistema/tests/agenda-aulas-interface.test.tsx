import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AgendaAulasPainel, type PortaAgenda } from "@/components/aulas/agenda";
import { alvoAulaSchema, type Aula, type ReservaAula } from "@/lib/aulas/schema";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const muayThai: Aula = {
  id: "muay-thai", modalidade: "Muay Thai", turma: "Geral", professor: "Professor Teste",
  inicio: "2030-01-07T18:45:00.000Z", diaSemana: 1, duracao: 60, capacidade: null,
  idadeMinima: 14, idadeMaxima: 120, atualizadoEm: "2030-01-01T12:00:00.000Z",
};
const aluno: ReservaAula = {
  id: "b159d753-3525-438e-b91b-e5a217a87977", aulaId: muayThai.id, solicitacaoId: "solicitacao-1", status: "confirmada",
  nome: "Aluno Teste Um", telefone: "+12025550100", idade: 20, responsavel: "",
  atualizadoEm: muayThai.atualizadoEm,
};

test("lista as aulas e permite consultar alunos sem abrir o formulário de reserva", () => {
  const taekwondo: Aula = { ...muayThai, id: "taekwondo", modalidade: "Taekwondo" };
  render(<AgendaAulasPainel
    dados={{ aulas: [muayThai, taekwondo], reservas: [
      aluno,
      { ...aluno, id: "reserva-2", aulaId: taekwondo.id, solicitacaoId: "solicitacao-2", nome: "Aluno Teste Dois" },
    ] }}
    porta={{ criar: vi.fn(), cancelar: vi.fn() }}
  />);

  const lista = within(screen.getByRole("list", { name: "Aulas cadastradas" }));
  expect(lista.getAllByRole("listitem")).toHaveLength(2);
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar modalidade" }), { target: { value: "Muay" } });
  expect(lista.getAllByRole("listitem")).toHaveLength(1);
  const verAlunos = lista.getByRole("button", { name: /Ver alunos de Muay Thai/ });
  fireEvent.click(verAlunos);
  expect(verAlunos).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("heading", { name: "Alunos agendados" })).toHaveFocus();
  expect(screen.getByText(aluno.nome)).toBeInTheDocument();
  expect(screen.queryByText("Aluno Teste Dois")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: /Reservar experimental/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Conferir reserva" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Ver todas as aulas" }));
  expect(screen.getByText("Aluno Teste Dois")).toBeInTheDocument();
});

test("envia somente a identificação e a versão da reserva depois de confirmar o cancelamento", async () => {
  vi.useFakeTimers();
  const cancelar = vi.fn<PortaAgenda["cancelar"]>(async alvo => { alvoAulaSchema.parse(alvo); });
  render(<AgendaAulasPainel
    dados={{ aulas: [muayThai], reservas: [aluno] }}
    porta={{ criar: vi.fn(), cancelar }}
  />);

  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  const dialogo = within(screen.getByRole("alertdialog", { name: "Cancelar reserva" }));
  const confirmar = dialogo.getByRole("button", { name: "Confirmar" });
  expect(confirmar).toBeDisabled();
  expect(cancelar).not.toHaveBeenCalled();
  for (let segundo = 0; segundo < 3; segundo++) act(() => vi.advanceTimersByTime(1000));
  await act(async () => { fireEvent.click(confirmar); });

  expect(cancelar.mock.calls).toEqual([[{ id: aluno.id, atualizadoEm: aluno.atualizadoEm }]]);
  expect(screen.getByRole("status")).toHaveTextContent("Alteração salva na agenda do CT.");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("abre nas aulas próximas e mostra o histórico só ao selecionar a data no calendário", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T02:59:40.000Z"));
  const aulaAntiga = { ...muayThai, id: "jiu-antigo", modalidade: "Jiu-Jitsu", inicio: "2026-11-29T23:15:00.000Z" };
  const reservas: ReservaAula[] = [
    { ...aluno, id: "histórico", aulaId: aulaAntiga.id, status: "cancelada", nome: "Aluno em novembro", inicio: null },
    { ...aluno, id: "hoje", nome: "Aluno do dia", inicio: "2026-12-01T01:15:00.000Z" },
    { ...aluno, id: "próxima", nome: "Aluno de dezembro", inicio: "2026-12-01T18:45:00.000Z" },
  ];
  render(<AgendaAulasPainel dados={{ aulas: [muayThai, aulaAntiga], reservas }} porta={{ criar: vi.fn(), cancelar: vi.fn() }} />);

  expect(screen.getByRole("table", { name: "novembro de 2026" })).toBeInTheDocument();
  const hoje = screen.getByRole("button", { name: /30 de novembro.*1 agendamento confirmado/ });
  expect(hoje).toHaveAttribute("aria-current", "date");
  fireEvent.click(hoje);
  expect(screen.getByText("Aluno do dia")).toBeInTheDocument();
  expect(screen.queryByText("Aluno em novembro")).not.toBeInTheDocument();
  expect(screen.queryByText("Aluno de dezembro")).not.toBeInTheDocument();

  act(() => vi.advanceTimersByTime(30_000));
  expect(screen.getByRole("table", { name: "dezembro de 2026" })).toBeInTheDocument();
  expect(screen.getByText("Aluno de dezembro")).toBeInTheDocument();
  expect(screen.queryByText("Aluno do dia")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Mês anterior" }));
  expect(screen.getByText("Selecione um dia no calendário.")).toBeInTheDocument();
  expect(screen.queryByText("Aluno em novembro")).not.toBeInTheDocument();
  const passado = screen.getByRole("button", { name: "domingo, 29 de novembro de 2026" });
  fireEvent.click(passado);
  expect(passado).toHaveAttribute("aria-pressed", "true");
  const historico = within(screen.getByRole("list", { name: "Alunos deste dia" }));
  expect(historico.getByText("Aluno em novembro")).toBeInTheDocument();
  expect(historico.getByText("Cancelada")).toBeInTheDocument();
  expect(historico.getByText(/Jiu-Jitsu/)).toBeInTheDocument();
  expect(historico.queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();

  fireEvent.keyDown(passado, { key: "ArrowRight" });
  expect(screen.getByRole("button", { name: "segunda-feira, 30 de novembro de 2026" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Aluno do dia")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Próximas aulas" }));
  expect(screen.getByRole("table", { name: "dezembro de 2026" })).toBeInTheDocument();
  expect(screen.getByText("Aluno de dezembro")).toBeInTheDocument();
  expect(screen.queryByText("Aluno do dia")).not.toBeInTheDocument();
});
