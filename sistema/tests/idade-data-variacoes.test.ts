import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import type Redis from 'ioredis';
import {applyMigrations} from '../src/lib/db/migrate';
import {idadeParticipanteInformada,idadesDeCriancasInformadas,idadesNegadas,contextualizarRespostaIdade} from '../src/lib/aulas/idade-informada';
import {identificarParticipante} from '../src/lib/aulas/participante';
import {interpretarDataCt,dataLocalCt} from '../src/lib/aulas/calendario';
import {agendaAulasDoAgente} from '../src/lib/aulas/agente';
import {consultarAulas} from '../src/lib/aulas/repository';
import {elegivelParaExperimental} from '../src/lib/aulas/schema';
import {ABERTURA_CT} from '../src/lib/ct/recepcao';
import {processMessage,type DeliveryState,type ProcessingPort} from '../src/lib/agent/processor';
import type {AgentConfig} from '../src/lib/agent/config';

test('idade com e sem anos, por extenso e número isolado somente na etapa de idade',()=>{
 for(const texto of ['Eu tenho 23','tenho vinte e três','23 anos','vinte e três anos','minha idade é 23','estou com 23','Nome Sobrenome, 23 anos'])assert.equal(idadeParticipanteInformada(texto)?.[1],'23',texto);
 for(const texto of ['23','vinte e três','23!']){assert.equal(idadeParticipanteInformada(texto),null);assert.equal(idadeParticipanteInformada(texto,true)?.[1],'23',texto);}
 for(const texto of ['ele tem 8','meu filho tem oito','8 aninhos','ela está com oito anos'])assert.equal(idadeParticipanteInformada(texto)?.[1],'8',texto);
 for(const texto of ['23/11','dia 23','às 23h','23:00','tenho 23 reais','tenho 2 filhos','Não tenho 23','não tenho vinte e três anos','ele tem 8 ou 9 anos','tenho 121 anos','23.5 anos','Qual idade mínima, 23 anos?'])assert.equal(idadeParticipanteInformada(texto,true),null,texto);
 assert.deepEqual(idadesNegadas('não tenho quinze, tenho vinte e três'),[15]);
 assert.equal(idadeParticipanteInformada('Não tenho 15, tenho 23')?.[1],'23');
 assert.equal(identificarParticipante('Eu tenho 23'),'adulto');
 assert.equal(identificarParticipante('Eu tenho quinze'),'crianca');
 assert.match(contextualizarRespostaIdade('23',[{role:'assistant',content:'Qual é a idade de quem vai fazer a aula?'}]),/23 anos/);
 assert.equal(contextualizarRespostaIdade('1',[{role:'assistant',content:'Qual opção você prefere?'}]),'1');
 assert.equal(contextualizarRespostaIdade('23/11',[{role:'assistant',content:'Qual é a idade?'}]),'23/11');
 for(const texto of ['Se for para o meu filho de 9?','Se for pro meu filho de nove','Se for para meu filho que tem nove','É para minha filha de nove anos','minha neta com nove','para criança de 9'])assert.equal(idadeParticipanteInformada(texto)?.[1],'9',texto);
 for(const texto of ['Se meu filho tivesse 9 anos','Se eu tivesse 9 anos','Se for para meu filho de 9/11','Meu filho de 9 meses','Ele tem de 9 a 10 anos','Meu filho de 9 e minha filha de 7'])assert.equal(idadeParticipanteInformada(texto),null,texto);
});

test('idades de crianças diferentes são lidas separadamente, inclusive por extenso',()=>{
 for(const texto of ['6 e 10 anos','6 anos e 10 anos','6 anos\n10 anos','Sobre turmas Kids\n6 e 10 anos','Tenho filhos de seis e dez anos','Meu filho de 6 e minha filha de 10']) {
  assert.deepEqual(idadesDeCriancasInformadas(texto),[6,10],texto);
  assert.equal(idadeParticipanteInformada(texto),null,texto);
 }
 for(const texto of ['Ele tem 6 ou 10 anos','De 6 a 10 anos','Se eles tivessem 6 e 10 anos','Às 06:10','23/11 e 24/11','Ele tem 10 anos']) {
  assert.deepEqual(idadesDeCriancasInformadas(texto),[],texto);
 }
});

test('datas numéricas, por extenso e relativas usam o calendário atual sem confundir idade',()=>{
 const agora=Date.parse('2026-11-22T21:00:00-03:00');
 for(const texto of ['23/11','23 / 11 / 2026','23.11.26','23-11-2026','23 de novembro','dia vinte e três de novembro de dois mil e vinte e seis','dia 23','amanhã','daqui a um dia','segunda-feira'])assert.deepEqual(interpretarDataCt(texto,agora),{tipo:'data',data:'2026-11-23'},texto);
 assert.deepEqual(interpretarDataCt('dia 23/12/2026',agora),{tipo:'data',data:'2026-12-23'});
 assert.deepEqual(interpretarDataCt('daqui a dois dias',agora),{tipo:'data',data:'2026-11-24'});
 assert.equal(interpretarDataCt('31 de fevereiro de 2027',agora)?.tipo,'invalida');
 assert.equal(interpretarDataCt('31.02.27',agora)?.tipo,'invalida');
 assert.equal(interpretarDataCt('dia 10',agora)?.tipo,'invalida');
 assert.equal(interpretarDataCt('23 de novembro ou 24 de novembro',agora)?.tipo,'ambigua');
 for(const texto of ['Eu tenho 23','23','23 anos','primeira opção'])assert.equal(interpretarDataCt(texto,agora),null,texto);
});

test('resposta curta de idade avança sem repetir pergunta nem perder Muay Thai; números de opções não viram idade',async()=>{
 const clock=Date.now;Date.now=()=>Date.parse('2026-11-22T12:00:00-03:00');
 const cliente=new PGlite(),banco=drizzle(cliente),cache=new Map<string,string>(),chave='atendeia:{evolution}:cadastro-aula:variacoes';
 const redis={get:async(k:string)=>cache.get(k)??null,eval:async(_s:string,_n:number,_l:string,k:string,_t:string,v:string)=>{cache.set(k,v);return 1;}} as unknown as Redis;
 const atender=agendaAulasDoAgente(banco,redis,'lease','variacoes','5571000000001',async()=>true);
 try {
  await applyMigrations(banco);const antes=JSON.stringify(await consultarAulas(banco));
  for(const texto of ['Eu tenho 23','tenho vinte e três','23','vinte e três','23 anos']) {
   cache.set(chave,JSON.stringify({participante:'crianca',opcoes:[],consulta:{modalidade:'Muay Thai',idade:null,mostradas:[]}}));
   const resposta=await atender(texto),estado=JSON.parse(cache.get(chave)!);
   assert.match(resposta!,/Muay Thai/,texto);assert.doesNotMatch(resposta!,/Qual.*idade|Qual modalidade|para você ou para outra pessoa/iu,texto);
   assert.equal(estado.consulta.idade,23,texto);assert.equal(estado.consulta.modalidade,'Muay Thai');assert.equal(estado.adultoSemIdade,false);
   assert.ok(estado.opcoes.length);
  }
  const estado=JSON.parse(cache.get(chave)!);
  for(const texto of ['Se for para o meu filho de 9?','Se for para meu filho de nove anos','É para minha filha de nove']) {
   cache.set(chave,JSON.stringify({...estado,participante:'adulto',participanteProprio:true,modalidadePendente:undefined,modalidadePreferida:'Muay Thai',consulta:{...estado.consulta,idade:23}}));
   const resposta=await atender(texto),infantil=JSON.parse(cache.get(chave)!);
   assert.equal(infantil.consulta.idade,9,texto);assert.equal(infantil.participante,'crianca');
   assert.match(resposta!,/Taekwondo/,texto);assert.doesNotMatch(resposta!,/Qual.*idade|nome completo/iu,texto);
   assert.ok(infantil.opcoes.length);assert.equal(infantil.adultoSemIdade,false);
  }
  cache.set(chave,JSON.stringify(estado));
  await atender('1');assert.equal(JSON.parse(cache.get(chave)!).consulta.idade,23,'opção não sobrescreve idade');
  assert.equal((await consultarAulas(banco)).reservas.length,0);
  cache.set(chave,JSON.stringify({...estado,opcoes:[],opcaoEscolhida:undefined}));
  const respostaData=await atender('dia vinte e quatro de novembro');
  assert.ok(respostaData);const atualizado=JSON.parse(cache.get(chave)!);
  assert.equal(atualizado.consulta.idade,23);assert.equal(atualizado.dataSolicitada,'2026-11-24');
  assert.ok(atualizado.opcoes.every((o:{inicio:string})=>dataLocalCt(Date.parse(o.inicio))==='2026-11-24'));
  assert.equal(JSON.stringify(await consultarAulas(banco)),antes,'consulta preserva grade e reservas');

  const consultaKids=agendaAulasDoAgente(banco,redis,'lease','criancas','5571000000002',async()=>true);
  const anuncio='Olá! Tenho interesse e queria mais informações, por favor.';
  let entrega:DeliveryState|null=null;
  const baloes:string[]=[];
  const config:AgentConfig={AI_ENABLED:'true',AI_SYSTEM_PROMPT:'Atenda no CT.',OPENAI_API_KEY:'teste',OPENAI_MODEL:'modelo',
   EVOLUTION_API_KEY:'teste',EVOLUTION_API_URL:'https://example.invalid',EVOLUTION_INSTANCE_NAME:'luizroca',REDIS_URL:'redis://localhost:6379',agendaAulas:true};
  assert.equal(await processMessage({identity:'anuncio-kids',conversation:'criancas',number:'5571000000002',text:`${anuncio}\nSobre turmas Kids\n6 e 10 anos`,timestamp:Date.now()/1000},config,{
   read:async()=>entrega,write:async s=>{entrega=s;},complete:async s=>{entrega=s;},enabled:async()=>true,
   history:async()=>[{role:'user',content:anuncio},{role:'user',content:'Sobre turmas Kids'}],aulaExperimental:consultaKids,
   generate:async()=>{throw Error('Os horários devem vir da agenda.');},send:async(_c,_n,parte)=>{baloes.push(parte);return `teste-${baloes.length}`;},
  }),'enviada');
  assert.deepEqual(baloes.slice(0,2),ABERTURA_CT);
  assert.equal(baloes.length,4);
  const doisHorarios = /1\. Para a criança de 6 anos, temos Taekwondo.+\n2\. Para a criança de 10 anos, temos Taekwondo/;
  assert.match(baloes[2],doisHorarios);
  assert.equal(baloes[3],'Qual o melhor horário pra vocês?');
  const {aulas}=await consultarAulas(banco);
  const lerOpcoes=()=>JSON.parse(cache.get('atendeia:{evolution}:cadastro-aula:criancas')!).opcoes;
  const opcoesKids=lerOpcoes();
  for (const opcao of opcoesKids) {
   assert.ok(elegivelParaExperimental(aulas.find(a=>a.id===opcao.aulaId)!,opcao.idadeParticipante));
   assert.ok(Date.parse(opcao.inicio)>Date.now());
  }
  const consultaEmTurnos = agendaAulasDoAgente(banco,redis,'lease','criancas-turnos','5571000000003',async()=>true);
  const historico: Awaited<ReturnType<ProcessingPort['history']>> = [];
  async function processarTurno(texto:string) {
   let data: DeliveryState | null = null;
   const enviados: string[] = [];
   const resultado = await processMessage({
    identity:`turno-${historico.length}`,conversation:'criancas-turnos',number:'5571000000003',text:texto,timestamp:Date.now()/1000,
   },config,{
    read:async()=>data,write:async s=>{data=s;},complete:async(s,turnos)=>{data=s;historico.push(...turnos);},enabled:async()=>true,
    history:async()=>historico,aulaExperimental:consultaEmTurnos,
    generate:async()=>{throw Error('O fluxo deve se apoiar na agenda.');},
    send:async(_c,_n,parte)=>{enviados.push(parte);return `teste-${enviados.length}`;},
   });
   assert.equal(resultado,'enviada');
   return enviados;
  }
  assert.deepEqual(await processarTurno(anuncio),ABERTURA_CT);
  assert.deepEqual(await processarTurno('Sobre turmas Kids'),['Qual é a idade de quem vai fazer a aula?']);
  const [horarios,pergunta,...resto] = await processarTurno('6 e 10 anos');
  assert.match(horarios,doisHorarios);
  assert.equal(pergunta,'Qual o melhor horário pra vocês?');
  assert.deepEqual(resto,[]);
  assert.match((await consultaKids('Outros horários'))!,/6 anos[\s\S]*10 anos/);
  assert.ok(lerOpcoes().every((o:{inicio:string;idadeParticipante:number})=>!opcoesKids.some((a:typeof o)=>a.idadeParticipante===o.idadeParticipante && a.inicio===o.inicio)));
  assert.match((await consultaKids('1'))!,/nome completo da criança de 6 anos/);
  assert.match((await consultaKids('Aluno Exemplo',{acao:'preparar',opcao:1,nome:'Aluno Exemplo',idade:10,responsavel:'Responsável Teste'}))!,/horário foi oferecido para a criança de 6 anos/);
  assert.equal((await consultarAulas(banco)).reservas.length,0);
  assert.match((await consultaKids('Aluno Exemplo',{acao:'preparar',opcao:1,nome:'Aluno Exemplo',idade:null,responsavel:'Responsável Teste'}))!,/está agendada/);
  assert.match((await consultaKids('2'))!,/nome completo da criança de 10 anos/);
  const reservasKids=(await consultarAulas(banco)).reservas;
  assert.equal(reservasKids.length,1);
  assert.equal(reservasKids[0].idade,6);
 }finally{Date.now=clock;await cliente.close();}
});
