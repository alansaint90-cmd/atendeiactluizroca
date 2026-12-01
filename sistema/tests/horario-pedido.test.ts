import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type Redis from "ioredis";
import { applyMigrations } from "../src/lib/db/migrate";
import { systemUserId } from "../src/lib/db/bootstrap";
import { agendaAulasDoAgente } from "../src/lib/aulas/agente";
import { consultarAulas, criarAula } from "../src/lib/aulas/repository";
import { interpretarHorarioPedido } from "../src/lib/aulas/horario-pedido";

test("reconhece o relógio pedido sem reinterpretar minutos, datas, idades ou recusas", () => {
  for (const texto of ["18:15 msm", "18h15", "Não...\n18:15", "Eu tinha dito que podia agendar pra hoje, 18:15"]) {
    assert.deepEqual(interpretarHorarioPedido(texto), { hora: 18, minuto: 15, aceitaDozeHoras: false, escolher: true }, texto);
  }
  assert.deepEqual(interpretarHorarioPedido("18 horas"), { hora: 18, minuto: 0, aceitaDozeHoras: false, escolher: true });
  assert.deepEqual(interpretarHorarioPedido("tem às 15h45?"), { hora: 15, minuto: 45, aceitaDozeHoras: false, escolher: false });
  for (const texto of ["1", "30/11", "18 anos", "às 18 anos", "não consigo às 18h15", "18:15 não funciona", "18:90", "24h15"]) {
    assert.equal(interpretarHorarioPedido(texto), null, texto);
  }
  assert.equal(interpretarHorarioPedido("18h15 ou 15h45"), "ambiguo");
});

test("busca 18h15 fora das opções já oferecidas e reserva só o horário realmente escolhido", async () => {
  const clock = Date.now;
  Date.now = () => Date.parse("2026-11-30T09:33:00-03:00");
  const cliente = new PGlite(), banco = drizzle(cliente), cache = new Map<string,string>();
  const redis = {
    get: async (k:string) => cache.get(k) ?? null,
    eval: async (_s:string,_n:number,_l:string,k:string,_t:string,v:string) => { cache.set(k,v); return 1; },
  } as unknown as Redis;
  const chave = "atendeia:{evolution}:cadastro-aula:horario-pedido";
  const atender = agendaAulasDoAgente(banco,redis,"lease","horario-pedido","15555550123",async()=>true);
  try {
    await applyMigrations(banco);
    await atender("É pra mim");
    const oferta = await atender("Quero Muay Thai hoje à tarde");
    assert.match(oferta!, /15:45/);
    assert.doesNotMatch(oferta!, /18:15/);
    const antigo = cache.get(chave)!;

    for (const texto of ["18:15 msm", "Não...\n18:15", "Oi, minhas mensagens não estão chegando?\n18:15",
      "Eu tinha dito que podia agendar pra hoje, 18:15", "Pode ser às 18h15 mesmo"]) {
      cache.set(chave, antigo);
      const resposta = await atender(texto);
      assert.match(resposta!, /Boa! Vamos de 18:15\.[\s\S]*qual o nome completo/iu, texto);
      assert.doesNotMatch(resposta!, /15:45|qual dos horários|e a idade/iu, texto);
      const estado = JSON.parse(cache.get(chave)!);
      assert.equal(estado.opcoes[estado.opcaoEscolhida - 1].inicio, "2026-11-30T21:15:00.000Z");
      assert.equal(estado.turnoSolicitado, null);
    }

    cache.set(chave, antigo);
    assert.match((await atender("15h45"))!, /Boa! Vamos de 15:45/);
    cache.set(chave, antigo);
    const alternativa = await atender("18 horas");
    assert.match(alternativa!, /não temos turma de Muay Thai disponível às 18:00[\s\S]*18:15/);
    assert.equal(JSON.parse(cache.get(chave)!).opcaoEscolhida, undefined);
    assert.equal((await consultarAulas(banco)).reservas.length,0);

    cache.set(chave, antigo);
    const grade = await atender("Qual horário que tem aula?");
    assert.match(grade!, /Segunda e quarta: 15:45, 18:15 e 21:15/);
    assert.match(grade!, /Terça e quinta: 06:00, 08:00, 09:00 e 20:15/);
    assert.doesNotMatch(grade!, /Taekwondo|nome completo/);
    const soConsulta = await atender("Tem aula hoje às 18h15?");
    assert.match(soConsulta!, /Segunda: 18:15/);
    assert.doesNotMatch(soConsulta!, /15:45|nome completo/);
    assert.equal(JSON.parse(cache.get(chave)!).opcaoEscolhida, undefined);

    await atender("Qual horário que tem aula?");
    const dias = await atender("Quero às 18:15");
    assert.match(dias!, /30\/11\/2026 às 18:15[\s\S]*02\/12\/2026 às 18:15/);
    assert.match((await atender("Quarta é bom"))!, /Boa! Vamos de 18:15/);
    const quarta = JSON.parse(cache.get(chave)!);
    assert.equal(quarta.opcoes[quarta.opcaoEscolhida - 1].inicio, "2026-12-02T21:15:00.000Z");

    Date.now = () => Date.parse("2026-11-30T20:00:00-03:00");
    cache.set(chave, antigo);
    const passou = await atender("Hoje às 18:15");
    assert.match(passou!, /não temos turma de Muay Thai disponível às 18:15[\s\S]*02\/12\/2026 às 18:15/);
    assert.equal(JSON.parse(cache.get(chave)!).opcaoEscolhida, undefined);
    Date.now = () => Date.parse("2026-11-30T09:33:00-03:00");

    cache.set(chave, antigo);
    assert.match((await atender("Domingo tem aula?"))!, /Não temos aula de Muay Thai programada para esse domingo/);
    await criarAula(banco, { modalidade:"Muay Thai", turma:"Aula extra", professor:"Equipe de teste", inicio:"2026-12-06T10:00:00-03:00",
      duracao:60, capacidade:null, idadeMinima:18, idadeMaxima:120 }, systemUserId);
    assert.match((await atender("Domingo tem aula?"))!, /Aula extra.*06\/12\/2026 às 10:00/);

    cache.delete(chave);
    assert.match((await atender("Quero agendar Muay Thai hoje às 18:15"))!, /para você ou para outra pessoa/);
    assert.match((await atender("Pra mim"))!, /Boa! Vamos de 18:15/);
    const confirmada = await atender("Aluno Exemplo", { acao:"preparar", opcao:2, nome:"Aluno Exemplo", idade:null, responsavel:"" });
    assert.match(confirmada!, /experimental de Muay Thai está agendada/);
    const [reserva] = (await consultarAulas(banco)).reservas;
    assert.equal(reserva.inicio, "2026-11-30T21:15:00.000Z");
  } finally {
    Date.now = clock;
    await cliente.close();
  }
});
