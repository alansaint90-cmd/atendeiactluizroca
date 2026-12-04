import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type Redis from "ioredis";
import { agendaAulasDoAgente } from "../src/lib/aulas/agente";
import { consultarAulas, reservarAula } from "../src/lib/aulas/repository";
import { ocorrenciasDisponiveis } from "../src/lib/aulas/oferta-experimental";
import { mensagensDaAula } from "../src/lib/agent/blocos";
import { applyMigrations } from "../src/lib/db/migrate";
import { systemUserId } from "../src/lib/db/bootstrap";
import { PERGUNTA_AJUDA_IDADE_CT, RESPOSTA_IDADE_MINIMA_CT } from "../src/lib/ct/idade-minima";
import { ABERTURA_CT } from "../src/lib/ct/recepcao";

test("explica o limite de idade e não oferece outro horário a menores de 5 anos", async () => {
  const dataOriginal = Date.now;
  Date.now = () => Date.parse("2026-11-20T13:00:00-03:00");
  const cliente = new PGlite(), banco = drizzle(cliente);
  const memoria = new Map<string, string>();
  const redis = { get: async (chave: string) => memoria.get(chave) ?? null,
    eval: async (_script: string, _n: number, _lock: string, chave: string, _token: string, valor: string) => { memoria.set(chave, valor); return 1; },
  } as unknown as Redis;
  const numero = "5571000000009";
  const atendimento = () => agendaAulasDoAgente(banco, redis, "lease", randomUUID(), numero, async () => true);
  try {
    await applyMigrations(banco);
    const atender = atendimento();
    await atender("Taekwondo para a minha neta à tarde");
    for (const texto of [
      "Olá, boa tarde!\nQueria informações na verdade.\nA partir de que idade pode-se iniciar? Seria para minha neta.\nEla tem 3 anos.",
      "Como assim outro horário?",
      "Como assim?",
      "E se tiver uma turma às 16h?",
      "Ela na verdade tem 4 anos.",
    ]) {
      const resposta = await atender(texto);
      assert.deepEqual(mensagensDaAula(resposta!), [RESPOSTA_IDADE_MINIMA_CT, PERGUNTA_AJUDA_IDADE_CT], texto);
    }
    const correcao = await atender("Na verdade ela tem 12 anos. Quero Taekwondo à tarde.");
    assert.match(correcao!, /1\. Taekwondo/);
    assert.doesNotMatch(correcao!, /a partir de [34] anos/);
    const semContexto = await atendimento()("A partir de qual idade posso começar? Minha neta tem três anos.");
    assert.deepEqual(mensagensDaAula(semContexto!), [RESPOSTA_IDADE_MINIMA_CT, PERGUNTA_AJUDA_IDADE_CT]);
    const idadeGeral = await atendimento()("A partir de que idade pode-se iniciar?");
    assert.equal(idadeGeral, `${RESPOSTA_IDADE_MINIMA_CT}\n\n${PERGUNTA_AJUDA_IDADE_CT}`);
    const varios = await atendimento()("Para meus filhos, 3 e 12 anos");
    assert.match(varios!, /Para a criança de 3 anos, as turmas do CT começam aos 5 anos/);
    assert.match(varios!, /Para a criança de 12 anos, temos/);

    const agenda = await consultarAulas(banco);
    assert.ok(agenda.aulas.some(a => a.turma.includes("a partir de 4 anos")), "preserva o cadastro de turmas");
    assert.deepEqual(ocorrenciasDisponiveis(agenda, 4, null), []);
    const opcao = ocorrenciasDisponiveis(agenda, 5, null).find(a => a.modalidade === "Taekwondo")!;
    assert.match(opcao.turma, /a partir de 5 anos/);
    const aluno = { nome: "Aluno de Teste", idade: 4, telefone: `+${numero}`, responsavel: "Responsável de Teste" };
    await assert.rejects(reservarAula(banco, { aulaId: opcao.aulaId, inicio: opcao.inicio, aluno,
      conferido:true, solicitacaoId:randomUUID() }, systemUserId), /a partir de 5 anos/);
    assert.equal((await consultarAulas(banco)).reservas.length, 0);
  } finally {
    Date.now = dataOriginal;
    await cliente.close();
  }
});

test("abertura e resposta usam Luís com S", () => {
  assert.match(ABERTURA_CT[0], /CT Luís Roca/);
  assert.match(RESPOSTA_IDADE_MINIMA_CT, /CT Luís Roca/);
});
