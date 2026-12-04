/** Perguntar se só há aquele dia não significa escolhê-lo ou restringir a agenda. */
export function pediuOutrosDias(texto: string) {
  const t=texto.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
  if (/\bnao (?:quero|posso|consigo|aceito)\b.*\boutr[oa]s? (?:dias?|datas?)\b/.test(t)) return false;
  return /\boutr[oa]s? (?:dias?|datas?)\b/.test(t) ||
    /^(?:e\s+)?(?:so|somente|apenas)\s+(?:(?:na|no|nas|nos|as|aos)\s+)?(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:[ -]feira)?(?:\s+mesmo)?[?!.\s]*$/.test(t);
}

export const ORIENTACAO_OUTROS_DIAS = "OUTROS DIAS: expressões como 'às terças ela tem compromisso', 'na quarta eu tenho um compromisso', 'esse dia está ruim pra mim' e 'não vai dar' recusam o dia citado ou a opção em discussão. Consulte a agenda e ofereça horários em outros dias, sem reapresentar o dia recusado. Perguntas como 'só segunda?', 'não tem outro dia?' e 'tem outro dia à tarde?' também pedem alternativas. Preserve modalidade, idade e turno pedido. 'Só posso segunda' continua sendo uma restrição, e 'segunda é bom' continua sendo escolha de dia. Nunca grave uma reserva só porque a pessoa rejeitou outra opção.";
import { dataLocalCt, interpretarDataCt } from "./calendario";

export interface DiasIndisponiveis {
  semana: number[];
  datas: string[];
}

const dias = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const padraoDia = /\b(domingos?|segundas?|tercas?|quartas?|quintas?|sextas?|sabados?)(?:[ -]feiras?)?\b/g;
const impedimento = /\b(?:(?:tenho|tem|temos|terei|teremos) (?:um |outro )?compromissos?|(?:esta|ta|fica|e) ruim|nao (?:vai dar|da|serve|funciona|posso|consigo|vou (?:conseguir|poder)|podemos|conseguimos)|estou ocupad[oa]|estarei ocupad[oa])\b/;

export function recusaDeDia(texto: string, agora = Date.now()) {
  const normal = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/\bnao (?:posso|consigo|podemos|conseguimos)(?: (?:ir|em))? outr[oa]s? (?:dias?|datas?)\b/.test(normal)) return null;
  const trechos = normal.split(/\s*(?:[;!?\n]+|\.(?!\d))\s*|[,\s]+\b(?:mas|porem|so que)\b\s*|,\s*(?=(?:pode|posso|consigo|prefiro|tem aula)\b)/).filter(Boolean);
  const recusados = trechos.filter(trecho => impedimento.test(trecho));
  if (!recusados.length) return null;
  const bloqueios: DiasIndisponiveis = { semana: [], datas: [] };
  for (const trecho of recusados) {
    const relativo = /\b(?:hoje|amanha|proxim[ao]|que vem|dia \d)\b|\b\d{1,2}[/-]\d{1,2}\b/.test(trecho);
    const data = relativo ? interpretarDataCt(trecho, agora) : null;
    if (data?.tipo === "data") bloqueios.datas.push(data.data);
    else for (const dia of trecho.matchAll(padraoDia)) bloqueios.semana.push(dias.indexOf(dia[1].replace(/s$/, "")));
  }
  return { bloqueios, alternativa: trechos.filter(trecho => !impedimento.test(trecho)).join(" ") };
}

export function diaDisponivel(inicio: string, bloqueios?: DiasIndisponiveis, pedidoExplicito?: string) {
  if (!bloqueios) return true;
  const data = dataLocalCt(Date.parse(inicio));
  return data === pedidoExplicito || !bloqueios.datas.includes(data) && !bloqueios.semana.includes(new Date(`${data}T12:00:00Z`).getUTCDay());
}
