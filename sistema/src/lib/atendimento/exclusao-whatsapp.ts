import { sql } from "drizzle-orm";
import { z } from "zod";
import { ErroDeNegocio } from "../acao";
import type { SessaoAtiva } from "../auth/permissoes";
import { linhas, type BancoSql } from "../db/porta";
import { effectiveSettings } from "../settings/repository";
import { alvoMensagemConversa, marcarMensagemExcluida } from "./atendimento";
import { configurarCanalManual } from "./canal-manual";
import { autorizar } from "./comum";

const chaveRevogada = z.object({ message: z.object({ protocolMessage: z.object({
  key: z.object({ id: z.string() }),
}) }) });

const solicitada = "exclusao_whatsapp_solicitada";
const recusada = "exclusao_whatsapp_recusada";
const incerta = "A Evolution não confirmou a exclusão. Confira no WhatsApp antes de tomar outra ação.";

export async function excluirMensagemNoWhatsApp(
  banco: BancoSql, ator: SessaoAtiva, entrada: unknown,
  dependencias = { settings: effectiveSettings, request: fetch },
) {
  const alvo = alvoMensagemConversa.parse(entrada);
  const settings = await dependencias.settings();
  const { autor, mensagem, config, pedido } = await banco.transaction(async tx => {
    const autor = await autorizar(tx, ator);
    const [mensagem] = linhas<{ instancia: string; jid: string; anterior: string }>(await tx.execute(sql`
      SELECT ch.instance_name instancia, c.remote_jid jid, m.provider_message_id anterior
      FROM atendeia_messages m JOIN atendeia_conversations c ON c.id=m.conversation_id
        JOIN atendeia_channels ch ON ch.id=c.channel_id JOIN atendeia_contacts p ON p.id=c.contact_id
      WHERE m.id=${alvo.id} AND c.id=${alvo.conversaId} AND m.updated_at=${alvo.atualizadoEm}::timestamptz
        AND NOT m.is_deleted AND NOT c.is_deleted AND NOT ch.is_deleted AND NOT p.is_deleted
        AND m.direction='outbound' AND m.delivery_status IN ('sent','delivered','read')
        AND length(m.provider_message_id) BETWEEN 1 AND 256
        AND c.remote_jid ~ '^[1-9][0-9]{6,14}@s[.]whatsapp[.]net$'
      FOR UPDATE OF m`));
    if (!mensagem) throw new ErroDeNegocio("Esta mensagem não está disponível para excluir no WhatsApp. Atualize a conversa.");
    const { config } = configurarCanalManual(settings, mensagem.instancia, mensagem.jid.split("@")[0]);
    // A solicitação é gravada antes da chamada. Uma falha incerta continua bloqueando reenvios.
    const [pendente] = linhas(await tx.execute(sql`
      SELECT 1 FROM atendeia_audit_logs a
      WHERE a.action=${solicitada} AND a.entity_type='mensagem' AND a.entity_id=${alvo.id}
        AND NOT EXISTS(SELECT 1 FROM atendeia_audit_logs r
          WHERE r.entity_id=a.id AND r.entity_type='exclusao_whatsapp' AND r.action=${recusada})
      LIMIT 1`));
    if (pendente) throw new ErroDeNegocio("Já existe um pedido de exclusão para esta mensagem. Confira no WhatsApp.");
    const [pedido] = linhas<{ id: string }>(await tx.execute(sql`
      INSERT INTO atendeia_audit_logs(action,entity_type,entity_id,changed_fields,modified_by)
      VALUES (${solicitada},'mensagem',${alvo.id},'[]'::jsonb,${autor}) RETURNING id`));
    return { autor, mensagem, config, pedido };
  });

  const url = config.EVOLUTION_API_URL.replace(/\/$/, "");
  let resposta: Response;
  try {
    resposta = await dependencias.request(`${url}/chat/deleteMessageForEveryone/${encodeURIComponent(config.EVOLUTION_INSTANCE_NAME)}`, {
      method: "DELETE",
      headers: { apikey: config.EVOLUTION_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ id: mensagem.anterior, remoteJid: mensagem.jid, fromMe: true }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new ErroDeNegocio(incerta);
  }
  if ([400, 401, 403, 404, 405, 422].includes(resposta.status)) {
    await banco.execute(sql`INSERT INTO atendeia_audit_logs(action,entity_type,entity_id,changed_fields,modified_by)
      VALUES (${recusada},'exclusao_whatsapp',${pedido.id},'[]'::jsonb,${autor})`);
    throw new ErroDeNegocio("A Evolution recusou a exclusão. Confira se o chip está conectado e a mensagem ainda pode ser excluída.");
  }
  const dados = chaveRevogada.safeParse(resposta.ok ? await resposta.json().catch(() => null) : null);
  if (!dados.success || dados.data.message.protocolMessage.key.id !== mensagem.anterior) throw new ErroDeNegocio(incerta);

  try {
    await banco.transaction(async tx => {
      const [atual] = linhas<{ atualizadoEm: string; excluida: boolean }>(await tx.execute(sql`
        SELECT is_deleted excluida, to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') "atualizadoEm"
        FROM atendeia_messages WHERE id=${alvo.id} AND conversation_id=${alvo.conversaId}
          AND provider_message_id=${mensagem.anterior} FOR UPDATE`));
      if (!atual) throw new ErroDeNegocio("Mensagem alterada.");
      if (!atual.excluida) await marcarMensagemExcluida(tx, autor, { ...alvo, atualizadoEm: atual.atualizadoEm });
      await tx.execute(sql`INSERT INTO atendeia_audit_logs(action,entity_type,entity_id,changed_fields,modified_by)
        VALUES ('exclusao_whatsapp_aceita','exclusao_whatsapp',${pedido.id},'[]'::jsonb,${autor})`);
    });
  } catch {
    throw new ErroDeNegocio("A Evolution aceitou o pedido. Atualize a conversa para conferir se a mensagem saiu do painel.");
  }
}
