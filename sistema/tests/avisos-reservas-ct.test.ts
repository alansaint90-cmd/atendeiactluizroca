import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { listarFilaSql, modificarFilaSql } from "../src/lib/agendamentos/fila-repository";
import { listarAgendamentos } from "../src/lib/agendamentos/repository";
import { processarAgendamento } from "../src/lib/agendamentos/worker";
import { AVISO_EQUIPE, CONFIRMACAO_TITULAR, sincronizarAvisosReservaCt } from "../src/lib/aulas/avisos-reserva";
import { formatarOcorrenciaCt } from "../src/lib/aulas/calendario";
import { criarAula, reservarAula } from "../src/lib/aulas/repository";
import { systemUserId } from "../src/lib/db/bootstrap";
import { applyMigrations } from "../src/lib/db/migrate";

test("envia uma vez para a equipe e confirma ao titular das reservas futuras do lote inicial", async () => {
  const client = new PGlite();
  const banco = drizzle(client);
  const settings = {
    EVOLUTION_API_URL: "https://evolution.example.invalid", EVOLUTION_API_KEY: "teste",
    EVOLUTION_INSTANCE_NAME: "luizroca", EVOLUTION_SECOND_INSTANCE_NAME: "outro",
    AI_HUMAN_ALERT_PHONE: "+5571000000050",
  };
  const inicio = new Date(Date.now() + 3 * 86_400_000).toISOString();
  try {
    await applyMigrations(banco);
    const aula = await criarAula(banco, {
      modalidade: "Taekwondo", turma: "Geral", professor: "Professor Teste", inicio,
      duracao: 60, capacidade: null, idadeMinima: 18, idadeMaxima: 120,
    }, systemUserId);
    const reservar = (nome: string, telefone: string) => reservarAula(banco, {
      aulaId: aula.id, inicio, aluno: { nome, telefone, idade: null, adultoSemIdade: true, responsavel: "" },
      solicitacaoId: randomUUID(), conferido: true,
    }, systemUserId);
    const retroativa = await reservar("Aluna Antiga", "+5571000000051");
    await client.query("UPDATE atendeia_aulas_reservas SET created_at=now()-interval '1 day' WHERE id=$1", [retroativa.id]);
    const nova = await reservar("Aluno Novo", "+5571000000052");
    const cancelada = await reservar("Aluna Cancelada", "+5571000000053");
    const passada = await reservar("Aluno Passado", "+5571000000054");
    await client.query("UPDATE atendeia_aulas_reservas SET inicio=now()-interval '1 minute' WHERE id=$1", [passada.id]);
    await client.query("UPDATE atendeia_aulas_reservas SET status='cancelada' WHERE id=$1", [cancelada.id]);

    await sincronizarAvisosReservaCt(banco, { ...settings, EVOLUTION_INSTANCE_NAME: "clinica" });
    assert.deepEqual(await listarAgendamentos(banco), []);
    await sincronizarAvisosReservaCt(banco, settings);
    await sincronizarAvisosReservaCt(banco, settings);
    const jobs = await listarAgendamentos(banco);
    assert.equal(jobs.length, 3);
    assert.equal(jobs.filter(j => j.reservaAulaId === nova.id)[0]?.etapaAula, AVISO_EQUIPE);
    const cliente = jobs.find(j => j.etapaAula === CONFIRMACAO_TITULAR)!;
    assert.equal(cliente.reservaAulaId, retroativa.id);
    assert.equal(cliente.telefone, "+5571000000051");
    assert.equal(jobs.filter(j => j.etapaAula === AVISO_EQUIPE && j.telefone === settings.AI_HUMAN_ALERT_PHONE).length, 2);
    assert.ok(jobs.every(j => j.mensagem.includes(formatarOcorrenciaCt(inicio)) && j.mensagem.includes("Taekwondo")));
    assert.match(cliente.mensagem, /Aluna Antiga/);

    const fila = await listarFilaSql(banco);
    const avisoNova = fila.find(item => item.mensagem.includes("Aluno Novo"))!;
    assert.match(avisoNova.origemNome, /aviso à equipe/);
    assert.equal(avisoNova.cicloFollowup, null);
    const envios: { destino: string; texto: string }[] = [];
    const enviar = async (_config: unknown, destino: string, texto: string) => {
      envios.push({ destino, texto });
      return `simulado-${envios.length}`;
    };
    await modificarFilaSql(banco, { id: avisoNova.id, versao: avisoNova.versao, origem: "aula" }, "cancelar", systemUserId);
    for (let tentativa = 0; tentativa < 3; tentativa++) await processarAgendamento(banco, async () => settings, enviar);
    assert.deepEqual(envios.map(e => e.destino).sort(), ["5571000000050", "5571000000051"]);
    await sincronizarAvisosReservaCt(banco, settings);
    await processarAgendamento(banco, async () => settings, enviar);
    assert.equal(envios.length, 2);

    const mudouTelefone = await reservar("Aluno Configuração", "+5571000000055");
    await sincronizarAvisosReservaCt(banco, settings);
    await processarAgendamento(banco, async () => ({ ...settings, AI_HUMAN_ALERT_PHONE: "+5571000000056" }), enviar);
    const erro = (await listarAgendamentos(banco)).find(j => j.reservaAulaId === mudouTelefone.id);
    assert.equal(erro?.codigoErro, "aviso_reserva_indisponivel");
    assert.equal(envios.length, 2, "nunca envia ao número antigo da equipe");
  } finally {
    await client.close();
  }
});
