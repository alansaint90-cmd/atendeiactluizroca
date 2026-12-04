import { numerosDaFala } from "../consultas/linguagem";
import { perguntaIdadeMinimaCt } from "../ct/idade-minima";

export function idadesNegadas(texto: string) {
  return [...numerosDaFala(texto).matchAll(/\bnao\s+(?:tenho|tem|possuo|possui|e|sao)\s+(\d{1,3})(?![.,/:]\d)(?=\s*(?:anos?\b|aninhos\b|[,;.!?]|$))/g)].map(m=>Number(m[1]));
}

const listaDeIdades = /(?:^|\n|\b(?:de|tem|com|idades(?: sao| de)?)\s+|\b(?:filh[oa]s|net[oa]s|criancas),\s*)(\d{1,2}(?:(?:\s+(?:anos?|aninhos))?(?:\s*[,e]\s*|\s+)\d{1,2})+)\s*(?:anos?|aninhos)\b/u;

/** Idades de participantes diferentes, sem confundir faixa, data ou horário com idade. */
export function idadesDeCriancasInformadas(texto: string): number[] {
  const t = numerosDaFala(texto);
  if (/\b(?:ou|nao|idade minima|por exemplo|tivesse[m]?)\b|\d+\s*(?:a|ate|-)\s*\d+\s*(?:anos?|aninhos)\b/.test(t)) return [];
  const lista = t.match(listaDeIdades);
  const individuais = [...t.matchAll(/\b(?:filh[oa]|net[oa]|crianca|bebe)\s+(?:(?:que\s+)?tem|de|com)\s+(\d{1,2})(?=\s*(?:anos?\b|aninhos\b|[,;.!?]|e\b|$))/g)];
  const idades = lista ? [...lista[1].matchAll(/\d+/g)].map(v => Number(v[0])) : individuais.map(v => Number(v[1]));
  return idades.length >= 2 && idades.every(idade => idade < 18) ? idades : [];
}

/** Número isolado só é idade quando a etapa anterior aguardava esse dado. */
export function idadeParticipanteInformada(texto: string, aguardandoIdade=false): [string,string]|null {
  const t=numerosDaFala(texto),negadas=idadesNegadas(texto);
  if (listaDeIdades.test(t)) return null;
  const dependente=/\b(?:filh[oa]|net[oa]|crianca|bebe)\s+(?:(?:que\s+)?tem\s+|de\s+|com\s+)\d{1,3}\b/.test(t);
  const paraDependente=dependente && /^(?:e\s+)?se for\s+(?:para|pra|pro|pros|pras)\b/.test(t);
  if(/^(?:qual|quais|quanto|quantos|a partir|posso)|\b(?:ou|idade minima|por exemplo|se (?:eu|ele|ela))\b|\d+\s*(?:a|ate|-)\s*\d+\s*(?:anos?|aninhos)\b/.test(t) || /^(?:e\s+)?se\b/.test(t) && !paraDependente)return null;
  const candidatos:RegExpMatchArray[]=[...t.matchAll(/\b(\d{1,3})\s*(?:anos?|aninhos)\b/g),
    ...t.matchAll(/\b(?:tenho|tem|possuo|possui|estou com|esta com|idade(?: e| de|:)?)[ :]+(\d{1,3})(?![.,/:]\d)(?=\s*(?:anos?\b|aninhos\b|[,;.!?]|e\b|$))/g),
    ...t.matchAll(/\b(?:filh[oa]|net[oa]|crianca|bebe)\s+(?:de|com)\s+(\d{1,3})(?![.,/:]\d)(?=\s*(?:anos?\b|aninhos\b|[,;.!?]|e\b|$))/g)];
  if(aguardandoIdade) {
    const isolada=t.match(/^(?:(?:ele|ela|eu)\s+)?(?:de\s+)?(\d{1,3})\s*(?:a|anos?|aninhos)?[.!\s]*$/);
    if(isolada)candidatos.push(isolada);
  }
  const valores=[...new Set(candidatos.filter(m=>!(/^\d/.test(m[0]) && /\d[/:.,-]\s*$/.test(t.slice(0,m.index))) && !negadas.includes(Number(m[1])))
    .map(m=>Number(m[1])).filter(n=>n>=0 && n<=120))];
  return valores.length===1?[texto,String(valores[0])]:null;
}

export function idadePropriaInformada(texto:string) {
  return /\b(?:eu\s+)?(?:tenho|possuo|estou com)\b|\bminha idade\b/.test(numerosDaFala(texto));
}

export function idadeEmConsultaCt(texto: string, aguardandoIdade: boolean) {
  const idade = idadeParticipanteInformada(texto, aguardandoIdade);
  if (idade || !perguntaIdadeMinimaCt(texto)) return idade;
  const respostas = texto.split(/[?\n]+/u).map(trecho => idadeParticipanteInformada(trecho.trim()));
  const idades = new Set(respostas.flatMap(resposta => resposta ? [resposta[1]] : []));
  return idades.size === 1 ? respostas.find(resposta => resposta !== null) ?? null : null;
}

/** Só acrescenta contexto interno; a mensagem original continua no histórico. */
export function contextualizarRespostaIdade(texto:string,historico:{role:string;content:string}[]) {
  if(idadesDeCriancasInformadas(texto).length || idadeParticipanteInformada(texto))return texto;
  const pergunta=historico.findLast(t=>t.role==='assistant')?.content ?? '';
  if(!/(?:qual|que)\s+(?:(?:é|e|a|sua)\s+)*idade|quantos\s+anos|nome.{0,35}\be\s+(?:a\s+)?idade/iu.test(pergunta))return texto;
  const idade=idadeParticipanteInformada(texto,true);
  return idade ? `${texto}\nIdade informada: ${idade[1]} anos.` : texto;
}

export const ORIENTACAO_LINGUAGEM_CT="IDADE E DATA — 22/11/2026: aceite variações naturais como 'eu tenho 23', 'tenho vinte e três', '23 anos' e, após perguntar a idade, '23' ou 'vinte e três'. “Se for para meu filho de nove” já informa participante e idade, sem repetir essa pergunta. Idade explícita da própria pessoa identifica o participante; não repetir a pergunta nem perder a modalidade conhecida. Número isolado só é idade na etapa que aguardava esse dado, nunca número de opção, horário ou dia do mês. Preserve a idade real e a exigência de responsável para menores; não invente idade ou nascimento. Datas podem vir por extenso, com barras, pontos, hífens ou expressões relativas; use o calendário atual do CT e consulte a data real antes de reservar. Dia sem mês usa o mês atual; se já passou ou não existe, peça esclarecimento. Idades ou datas ambíguas pedem esclarecimento, sem adivinhar nem criar reserva.";
