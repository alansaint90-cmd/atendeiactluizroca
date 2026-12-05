import { sql } from "drizzle-orm";
import { telefoneAlertaHumano } from "../agent/falha-humana";
import { INSTANCIA_CT, instanciaDoCt } from "../ct/recepcao";
import { systemUserId } from "../db/bootstrap";
import { linhas, type BancoSql } from "../db/porta";
import { instanciasConfiguradas } from "../evolution/instancias";
import type { IntegrationSettings } from "../settings/schema";
import { formatarOcorrenciaCt } from "./calendario";

export const AVISO_EQUIPE = 3;
export const CONFIRMACAO_TITULAR = 4;
const marcoRetroativo = "0025_avisos_reservas_ct";

function chipDosAvisos(settings: IntegrationSettings) {
  const chips = instanciasConfiguradas(settings);
  return chips.includes(INSTANCIA_CT) ? INSTANCIA_CT : chips.find(instanciaDoCt);
}

function instrucoesAviso(settings: IntegrationSettings) {
  const instancia = chipDosAvisos(settings);
  if (!instancia) return null;
  const equipe = telefoneAlertaHumano({ ...settings, EVOLUTION_INSTANCE_NAME: instancia });
  return equipe ? { instancia, equipe } : null;
}

// Etapas 3 e 4 são avisos de uma reserva futura, independentes dos lembretes 1 e 2.
export const condicaoAvisoReserva = sql`(atendeia_agendamentos.etapa_aula IN (${AVISO_EQUIPE},${CONFIRMACAO_TITULAR}) AND EXISTS (
  SELECT 1 FROM atendeia_aulas_reservas r JOIN atendeia_aulas a ON a.id=r.aula_id
  WHERE r.id=atendeia_agendamentos.reserva_aula_id AND r.status='confirmada' AND r.is_deleted=false AND a.is_deleted=false
    AND coalesce(r.inicio,a.inicio)>now()
    AND (atendeia_agendamentos.etapa_aula=${AVISO_EQUIPE} OR r.telefone=atendeia_agendamentos.telefone)))`;

interface AvisoPendente {
  id: string;
  nome: string;
  modalidade: string;
  inicio: string;
  telefone: string;
  etapa: number;
}

export async function sincronizarAvisosReservaCt(banco: BancoSql, settings: IntegrationSettings) {
  const config = instrucoesAviso(settings);
  if (!config) return;
  await banco.transaction(async tx => {
    const cancelados = linhas<{id: string}>(await tx.execute(sql`UPDATE atendeia_agendamentos
      SET status='cancelado',codigo_erro='reserva_indisponivel',version=version+1,updated_at=now(),modified_by=${systemUserId}
      WHERE etapa_aula IN (${AVISO_EQUIPE},${CONFIRMACAO_TITULAR}) AND status='pendente' AND is_deleted=false
        AND NOT ${condicaoAvisoReserva} RETURNING id`));
    for (const item of cancelados) await tx.execute(sql`INSERT INTO atendeia_audit_logs(action,entity_type,entity_id,changed_fields,modified_by)
      VALUES ('aviso_reserva_cancelado','agendamento',${item.id},'["status"]'::jsonb,${systemUserId})`);

    // A data em que a migração chegou ao banco separa o lote retroativo das novas reservas.
    const reservas = linhas<AvisoPendente>(await tx.execute(sql`SELECT r.id,r.nome,r.telefone,a.modalidade,coalesce(r.inicio,a.inicio) inicio,passo.etapa
      FROM atendeia_aulas_reservas r JOIN atendeia_aulas a ON a.id=r.aula_id
      CROSS JOIN (VALUES (${AVISO_EQUIPE}::integer),(${CONFIRMACAO_TITULAR}::integer)) AS passo(etapa)
      WHERE r.status='confirmada' AND r.is_deleted=false AND a.is_deleted=false AND coalesce(r.inicio,a.inicio)>now()
        AND (passo.etapa=${AVISO_EQUIPE} OR r.created_at <= (SELECT created_at FROM atendeia_migrations WHERE id=${marcoRetroativo} AND is_deleted=false))
        AND NOT EXISTS (SELECT 1 FROM atendeia_agendamentos g WHERE g.reserva_aula_id=r.id AND g.etapa_aula=passo.etapa)
      ORDER BY inicio,r.id,passo.etapa LIMIT 100`));
    for (const reserva of reservas) {
      const equipe = reserva.etapa === AVISO_EQUIPE;
      const cabecalho = equipe ? "Aula experimental agendada no CT Luís Roca."
        : "Olá! Passando para confirmar a aula experimental no CT Luís Roca.";
      const texto = `${cabecalho}\n\nAluno(a): ${reserva.nome}\nModalidade: ${reserva.modalidade}\n${formatarOcorrenciaCt(new Date(reserva.inicio).toISOString())}`;
      const [item] = linhas<{id: string}>(await tx.execute(sql`INSERT INTO atendeia_agendamentos
        (reserva_aula_id,etapa_aula,telefone,instancia,mensagem,agendado_para,modified_by)
        VALUES (${reserva.id},${reserva.etapa},${equipe ? config.equipe : reserva.telefone},${config.instancia},${texto},clock_timestamp(),${systemUserId})
        ON CONFLICT (reserva_aula_id,etapa_aula) DO NOTHING RETURNING id`));
      if (item) await tx.execute(sql`INSERT INTO atendeia_audit_logs(action,entity_type,entity_id,changed_fields,modified_by)
        VALUES ('aviso_reserva_programado','agendamento',${item.id},'[]'::jsonb,${systemUserId})`);
    }
  });
}

export async function revalidarAvisoReserva(banco: BancoSql, id: string, settings: IntegrationSettings) {
  const config = instrucoesAviso(settings);
  if (!config) return false;
  return linhas(await banco.execute(sql`SELECT id FROM atendeia_agendamentos
    WHERE id=${id} AND status='enviando' AND is_deleted=false AND instancia=${config.instancia}
      AND (etapa_aula<>${AVISO_EQUIPE} OR telefone=${config.equipe}) AND ${condicaoAvisoReserva}`)).length === 1;
}
