"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { dataLocalCt, fusoCt, somarDiasCt } from "@/lib/aulas/calendario";
import type { Aula, ReservaAula } from "@/lib/aulas/schema";

const semana = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const deslocamentos: Record<string, number | undefined> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const fmtMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const fmtDia = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" });
const fmtHora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: fusoCt });

function dataCivil(dia: string) {
  return new Date(`${dia}T12:00:00Z`);
}

function avancarMes(mes: string, quantidade: number) {
  const inicio = dataCivil(mes);
  inicio.setUTCMonth(inicio.getUTCMonth() + quantidade);
  return inicio.toISOString().slice(0, 10);
}

export function CalendarioReservas({ aulas, reservas, agora, aoCancelar }: {
  aulas: Aula[]; reservas: ReservaAula[]; agora: number; aoCancelar: (reserva: ReservaAula) => void;
}) {
  const [navegacao, navegar] = useState<{ mes: string; dia?: string; historico?: boolean } | null>(null);
  const id = useId();
  const hoje = dataLocalCt(agora);
  const porAula = new Map(aulas.map(aula => [aula.id, aula]));
  const porDia = new Map<string, { reserva: ReservaAula; aula?: Aula; inicio: string }[]>();
  for (const reserva of reservas) {
    const aula = porAula.get(reserva.aulaId);
    const inicio = reserva.inicio ?? aula?.inicio;
    if (!inicio || !Number.isFinite(Date.parse(inicio))) continue;
    const dia = dataLocalCt(Date.parse(inicio));
    const registros = porDia.get(dia) ?? [];
    registros.push({ reserva, aula, inicio });
    porDia.set(dia, registros);
  }

  const proximosDias = [...porDia.keys()].filter(dia => dia >= hoje && porDia.get(dia)?.some(item => item.reserva.status === "confirmada")).sort();
  const primeiroDia = proximosDias[0] ?? hoje;
  const visualizacao = navegacao?.dia && navegacao.dia < hoje && !navegacao.historico ? null : navegacao;
  const mes = visualizacao?.mes ?? `${primeiroDia.slice(0, 7)}-01`;
  const dia = visualizacao ? visualizacao.dia : primeiroDia;
  const fimDoMes = avancarMes(mes, 1);
  const inicioDaGrade = somarDiasCt(mes, -dataCivil(mes).getUTCDay());
  const semanas = Math.ceil((Date.parse(fimDoMes) - Date.parse(inicioDaGrade)) / (7 * 86400000));
  const selecionadas = (dia ? porDia.get(dia) ?? [] : [])
    .filter(item => visualizacao || item.reserva.status === "confirmada")
    .sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));

  function selecionar(data: string) {
    navegar({ mes: `${data.slice(0, 7)}-01`, dia: data, historico: data < hoje });
  }

  function usarSetas(evento: KeyboardEvent<HTMLButtonElement>, data: string) {
    const deslocamento = deslocamentos[evento.key];
    if (deslocamento === undefined) return;
    evento.preventDefault();
    const destino = somarDiasCt(data, deslocamento);
    selecionar(destino);
    requestAnimationFrame(() => document.getElementById(`${id}-${destino}`)?.focus());
  }

  return <div className="ct-reservas-layout">
    <div className="ct-calendario">
      <div className="ct-calendario-toolbar">
        <h3 id={`${id}-mes`} aria-live="polite">{fmtMes.format(dataCivil(mes))}</h3>
        <div className="ct-calendario-nav">
          <button type="button" aria-label="Mês anterior" onClick={() => navegar({ mes: avancarMes(mes, -1) })}>‹</button>
          <button type="button" aria-label="Próximo mês" onClick={() => navegar({ mes: fimDoMes })}>›</button>
        </div>
      </div>
      <table className="ct-calendario-dias" aria-labelledby={`${id}-mes`}>
        <thead><tr>{semana.map(diaSemana => <th key={diaSemana} scope="col" aria-label={diaSemana}>{diaSemana.slice(0, 3)}</th>)}</tr></thead>
        <tbody>{Array.from({ length: semanas }, (_, linha) => <tr key={linha}>
          {semana.map((_, coluna) => {
            const data = somarDiasCt(inicioDaGrade, linha * 7 + coluna);
            if (data < mes || data >= fimDoMes) return <td key={data} aria-hidden="true" />;
            const total = data >= hoje ? porDia.get(data)?.filter(item => item.reserva.status === "confirmada").length ?? 0 : 0;
            const quantidade = total ? `, ${total} ${total === 1 ? "agendamento confirmado" : "agendamentos confirmados"}` : "";
            return <td key={data}><button type="button" id={`${id}-${data}`}
              aria-label={fmtDia.format(dataCivil(data)) + quantidade}
              aria-current={data === hoje ? "date" : undefined} aria-pressed={data === dia}
              aria-controls={`${id}-dia`} data-passado={data < hoje}
              tabIndex={data === (dia ?? mes) ? 0 : -1}
              onClick={() => selecionar(data)} onKeyDown={evento => usarSetas(evento, data)}>
              <span>{Number(data.slice(-2))}</span>
              {total > 0 && <span className="ct-calendario-total" aria-hidden="true">{total}</span>}
            </button></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <section className="ct-reservas-dia" id={`${id}-dia`} aria-labelledby={`${id}-titulo-dia`}>
      <div className="ct-reservas-dia-cabecalho">
        <h3 id={`${id}-titulo-dia`} aria-live="polite">{dia ? fmtDia.format(dataCivil(dia)) : "Agendamentos do dia"}</h3>
        {visualizacao && <button type="button" className="secondary" onClick={() => {
          navegar(null);
          requestAnimationFrame(() => document.getElementById(`${id}-${primeiroDia}`)?.focus());
        }}>Próximas aulas</button>}
      </div>
      {selecionadas.length === 0 ? <p className="ct-reservas-dia-vazio">
        {dia ? visualizacao ? "Nenhum agendamento neste dia." : "Nenhuma próxima aula agendada." : "Selecione um dia no calendário."}
      </p> : <ul className="ct-reservas-dia-lista" aria-label="Alunos deste dia" role="list">{selecionadas.map(({ reserva, aula, inicio }) =>
        <li key={reserva.id} className="ct-reserva-item">
          <time dateTime={inicio}>{fmtHora.format(new Date(inicio))}</time>
          <div className="ct-reserva-aluno">
            <strong>{reserva.nome}</strong>
            <span>{aula ? `${aula.modalidade} · ${aula.turma}` : "Aula"}</span>
            <small>{reserva.idade === null ? "Adulto" : `${reserva.idade} anos`}{reserva.responsavel && ` · Responsável: ${reserva.responsavel}`}</small>
            <small>{reserva.telefone}</small>
          </div>
          <div className="ct-reserva-acoes">
            <span className={`badge ${reserva.status === "confirmada" ? "green" : "neutral"}`}>{reserva.status === "confirmada" ? "Confirmada" : "Cancelada"}</span>
            {reserva.status === "confirmada" && <button type="button" className="secondary" onClick={() => aoCancelar(reserva)}>Cancelar</button>}
          </div>
        </li>
      )}</ul>}
    </section>
  </div>;
}
