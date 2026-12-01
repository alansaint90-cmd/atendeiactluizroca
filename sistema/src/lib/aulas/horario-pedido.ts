import { numerosDaFala } from "../consultas/linguagem";
import { dataLocalCt, formatarOcorrenciaCt, fusoCt, rotuloDataCt } from "./calendario";
import type { OpcaoAula } from "./oferta-experimental";

export interface HorarioPedido {
  hora: number;
  minuto: number;
  aceitaDozeHoras: boolean;
  escolher: boolean;
}

const relogio = /(?<![\d/:.-])\b(?:(as|das)\s+)?(\d{1,2})(?:(?:\s*[:h]\s*(\d{2})\b)|\s*(h|horas?)\b|(?![\d:/])(?=[\s.!?,]|$))(?:\s+(?:da|de|pela)\s+(manha|tarde|noite))?/g;
const formatoHora = new Intl.DateTimeFormat("pt-BR", { timeZone: fusoCt, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Só trata números com indicação de hora. Idades, datas e opções numeradas seguem seus próprios fluxos. */
export function interpretarHorarioPedido(texto: string): HorarioPedido | "ambiguo" | null {
  const pedidos = new Map<string, HorarioPedido>();
  for (const trecho of numerosDaFala(texto).split(/[\n;!?]+/u)) {
    for (const hora of trecho.matchAll(relogio)) {
      const [, preposicao, horas, minutos, unidade, periodo] = hora;
      if (!preposicao && !minutos && !unidade) continue;
      if (/\b(?:nao|nem)(?:\s+\w+){0,5}\s*$/u.test(trecho.slice(0, hora.index))) continue;
      const h = Number(horas), m = Number(minutos ?? 0);
      const depois = trecho.slice(hora.index + hora[0].length);
      if (h > 23 || m > 59 || /^(?:\d|\s+(?:anos?|aninhos|nao\s+(?:da|funciona|serve|consigo|posso))\b)/u.test(depois)) continue;
      const p = { hora: periodo && periodo !== "manha" && h > 0 && h < 12 ? h + 12 : h, minuto: m,
        aceitaDozeHoras: !periodo && !minutos && !unidade && h > 0 && h < 12,
        escolher: !/\b(?:tem|temos|ha|existe|qual|quais|saber|consultar|verificar)\b/u.test(trecho) };
      pedidos.set(`${p.hora}:${m}`, p);
    }
  }
  return pedidos.size > 1 ? "ambiguo" : pedidos.values().next().value ?? null;
}

export function correspondeHorario(inicio: string, pedido: HorarioPedido) {
  const [hora, minuto] = formatoHora.format(new Date(inicio)).split(":").map(Number);
  return minuto === pedido.minuto && (hora === pedido.hora || pedido.aceitaDozeHoras && hora === pedido.hora + 12);
}

export function rotuloHorario(pedido: HorarioPedido) {
  return [pedido.hora, pedido.minuto].map(valor => String(valor).padStart(2, "0")).join(":");
}

export function opcoesParaHorario(pedido: HorarioPedido, disponiveis: OpcaoAula[], anteriores: OpcaoAula[], data: string | null, modalidade: string | null) {
  const dia = (opcao: OpcaoAula) => dataLocalCt(Date.parse(opcao.inicio));
  const ordenadas = [...disponiveis].sort((a,b) => a.inicio.localeCompare(b.inicio));
  const noDia = data ? ordenadas.filter(opcao => dia(opcao) === data) : ordenadas;
  const exatas = noDia.filter(opcao => correspondeHorario(opcao.inicio, pedido));
  const jaOferecidas = exatas.filter(opcao => anteriores.some(a => !a.agendada && a.aulaId === opcao.aulaId && Date.parse(a.inicio) === Date.parse(opcao.inicio)));
  const oferta = jaOferecidas.length ? jaOferecidas : exatas;
  if (oferta.length) return { opcoes: oferta.slice(0, 2), selecionar: pedido.escolher && oferta.length === 1,
    abertura: `Temos esse horário${modalidade ? ` de ${modalidade}` : ""}!` };

  const futurasNoHorario = ordenadas.filter(opcao => correspondeHorario(opcao.inicio, pedido));
  const minutosDoDia = (opcao: OpcaoAula) => {
    const [h,m] = formatoHora.format(new Date(opcao.inicio)).split(":").map(Number);
    return h * 60 + m;
  };
  const distancia = (opcao: OpcaoAula) => Math.abs(minutosDoDia(opcao) - (pedido.hora * 60 + pedido.minuto));
  const alternativas = data && noDia.length ? [...noDia].sort((a,b) => distancia(a) - distancia(b)) : ordenadas;
  const opcoes = (futurasNoHorario.length ? futurasNoHorario : alternativas).slice(0, 2);
  const quando = data ? ` (${rotuloDataCt(data)})` : "";
  const motivo = `Poxa, não temos turma${modalidade ? ` de ${modalidade}` : ""} disponível às ${rotuloHorario(pedido)}${quando}.`;
  return { opcoes, selecionar: false, abertura: opcoes.length ? `${motivo} Olha estas opções:` : motivo };
}

export function apresentarOpcoesHorario(abertura: string, opcoes: OpcaoAula[]) {
  if (!opcoes.length) return `${abertura} Qual outro dia ou horário funciona pra você?`;
  const lista = opcoes.map((opcao, i) => `${i+1}. ${opcao.modalidade} · ${opcao.turma} · ${formatarOcorrenciaCt(opcao.inicio)}`);
  return `${abertura}\n\n${lista.join("\n")}\n\n${opcoes.length === 1 ? "Esse horário funciona pra você?" : "Qual fica melhor pra você?"}`;
}
