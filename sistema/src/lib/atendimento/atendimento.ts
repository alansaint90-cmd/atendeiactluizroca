import { sql } from "drizzle-orm";
import { z } from "zod";
import { linhas,type BancoSql,type TransacaoSql } from "../db/porta";
import { autorizar,auditar } from "./comum";
import type { SessaoAtiva } from "../auth/permissoes";
import { ErroDeNegocio } from "../acao";
import { effectiveSettings } from "../settings/repository";
import { sendReply } from "../agent/providers";
import { configurarCanalManual } from "./canal-manual";
import { enviarMidiaManual,midiaManualSchema,validarMidiaManual } from "./midia-manual";
import { messages } from "../db/schema";
import { marcaDeExclusao, travaDeColisao } from "../db/soft-delete";

export const alvoMensagemConversa = z.strictObject({ id: z.uuid(), conversaId: z.uuid(), atualizadoEm: z.iso.datetime({ offset: true }) });
export type AlvoMensagemConversa = z.infer<typeof alvoMensagemConversa>;
export type EscopoExclusaoMensagem = "painel" | "todos";

export async function excluirMensagemDoHistorico(banco: BancoSql, ator: SessaoAtiva, entrada: unknown) {
  const alvo = alvoMensagemConversa.parse(entrada);
  return banco.transaction(async tx => {
    const autor = await autorizar(tx, ator);
    await marcarMensagemExcluida(tx, autor, alvo);
  });
}

export async function marcarMensagemExcluida(tx: TransacaoSql, autor: string, alvo: AlvoMensagemConversa) {
  const exclusao = marcaDeExclusao(autor);
  // Preserva a precisão original de updated_at nas mensagens do schema legado.
  const trava = travaDeColisao({ id: messages.id, updated_at: messages.updatedAt, is_deleted: messages.isDeleted }, alvo.id, alvo.atualizadoEm);
  const [mensagem] = linhas<{ id: string }>(await tx.execute(sql`
      UPDATE ${messages} SET is_deleted=${exclusao.is_deleted}, deleted_at=${exclusao.deleted_at.toISOString()}::timestamptz,
        updated_at=${exclusao.updated_at.toISOString()}::timestamptz, modified_by=${exclusao.modified_by}, version=version+1
      WHERE ${trava} AND conversation_id=${alvo.conversaId}
        AND EXISTS (
          SELECT 1 FROM atendeia_conversations c JOIN atendeia_channels ch ON ch.id=c.channel_id
            JOIN atendeia_contacts p ON p.id=c.contact_id
          WHERE c.id=${alvo.conversaId} AND NOT c.is_deleted AND NOT ch.is_deleted AND NOT p.is_deleted
        )
      RETURNING id`));
  if (!mensagem) throw new ErroDeNegocio("A mensagem foi alterada ou já foi excluída. Atualize a conversa e tente novamente.");
  await tx.execute(sql`INSERT INTO atendeia_audit_logs(action,entity_type,entity_id,changed_fields,modified_by)
    VALUES ('mensagem_excluida','mensagem',${mensagem.id},'["is_deleted","deleted_at"]'::jsonb,${autor})`);
}

export async function atendimentoHumanoAtivo(banco:BancoSql,instancia:string,numero:string) {
  return linhas(await banco.execute(sql`SELECT c.id FROM atendeia_conversations c JOIN atendeia_channels ch ON ch.id=c.channel_id
    WHERE ch.instance_name=${instancia} AND c.remote_jid=${`${numero}@s.whatsapp.net`} AND c.human_takeover=true AND c.is_deleted=false AND ch.is_deleted=false AND c.status<>'closed'`)).length>0;
}
export async function assumirConversa(banco:BancoSql,ator:SessaoAtiva,entrada:unknown) {
  const v=z.strictObject({id:z.uuid(),assumir:z.boolean()}).parse(entrada);
  return banco.transaction(async tx=>{
    const autor=await autorizar(tx,ator);
    const rows=linhas(await tx.execute(sql`UPDATE atendeia_conversations SET human_takeover=${v.assumir},assigned_to=${v.assumir?autor:null},status='open',
      updated_at=clock_timestamp(),version=version+1,modified_by=${autor} WHERE id=${v.id} AND is_deleted=false AND status<>'closed' RETURNING id`));
    if(!rows.length)throw new ErroDeNegocio("Conversa indisponível.");await auditar(tx,autor,v.id,v.assumir?"conversa_assumida":"conversa_devolvida_ia");
  });
}
export async function enviarManual(banco:BancoSql,ator:SessaoAtiva,entrada:unknown,dependencias:{settings:typeof effectiveSettings;send:typeof sendReply;sendMidia?:typeof enviarMidiaManual}={settings:effectiveSettings,send:sendReply}) {
  const v=z.strictObject({id:z.uuid(),texto:z.string().trim().max(4000),chave:z.uuid(),midia:midiaManualSchema.optional()}).refine(v=>!!v.texto||!!v.midia,"Digite uma mensagem ou anexe um arquivo.").refine(v=>!v.midia||v.midia.tipo!=="audio"||!v.texto,"Envie o áudio separado do texto.").refine(v=>!v.midia||v.texto.length<=1024,"A legenda deve ter até 1024 caracteres.").parse(entrada);
  const midia=v.midia?validarMidiaManual(v.midia):undefined;
  const rotulos={audio:"Áudio",image:"Imagem",video:"Vídeo",document:"Documento"};
  const conteudo=midia?`[${rotulos[midia.tipo]} ${midia.tipo==="image"?"enviada":"enviado"}]${v.texto?` ${v.texto}`:""}`:v.texto;
  const settings=await dependencias.settings();
  const envio=await banco.transaction(async tx=>{
    const autor=await autorizar(tx,ator);
    const [c]=linhas<{id:string;instancia:string;numero:string;assigned_to:string|null;human_takeover:boolean}>(await tx.execute(sql`SELECT c.id,ch.instance_name instancia,p.phone numero,c.assigned_to,c.human_takeover
      FROM atendeia_conversations c JOIN atendeia_channels ch ON ch.id=c.channel_id JOIN atendeia_contacts p ON p.id=c.contact_id
      WHERE c.id=${v.id} AND c.is_deleted=false AND c.status<>'closed' AND ch.is_deleted=false AND p.is_deleted=false FOR UPDATE OF c`));
    if(!c||!c.human_takeover||c.assigned_to!==autor)throw new ErroDeNegocio("Assuma a conversa antes de enviar.");
    const canal=configurarCanalManual(settings,c.instancia,c.numero);
    const [anterior]=linhas<{status:string}>(await tx.execute(sql`SELECT status FROM atendeia_atendimento_envios WHERE chave=${v.chave} AND is_deleted=false`));
    if(anterior)throw new ErroDeNegocio(anterior.status==="enviado"?"Esta mensagem já foi enviada. Atualize o histórico.":"Entrega pendente ou incerta. Confira o WhatsApp antes de reenviar.");
    const [novo]=linhas<{id:string}>(await tx.execute(sql`INSERT INTO atendeia_atendimento_envios(conversa_id,chave,modified_by) VALUES (${c.id},${v.chave},${autor}) RETURNING id`));
    await auditar(tx,autor,novo.id,"mensagem_manual_reservada");return {id:novo.id,config:canal.config,numero:canal.numero,autor};
  });
  let provedorId:string;
  try{provedorId=midia?await (dependencias.sendMidia??enviarMidiaManual)(envio.config,envio.numero,midia,v.texto):await dependencias.send(envio.config,envio.numero,v.texto);}
  catch{
    await banco.transaction(async tx=>{await tx.execute(sql`UPDATE atendeia_atendimento_envios SET status='incerto',updated_at=clock_timestamp(),modified_by=${envio.autor} WHERE id=${envio.id} AND is_deleted=false`);await auditar(tx,envio.autor,envio.id,"mensagem_manual_incerta");});
    throw new ErroDeNegocio("Entrega incerta. Confira o WhatsApp antes de reenviar.");
  }
  await banco.transaction(async tx=>{
    await tx.execute(sql`INSERT INTO atendeia_messages(conversation_id,provider_message_id,direction,sender_type,content,message_type,delivery_status,modified_by)
      VALUES (${v.id},${provedorId},'outbound','agent',${conteudo},${midia?.tipo??"text"},'sent',${envio.autor})
      ON CONFLICT (conversation_id,provider_message_id) DO UPDATE SET sender_type='agent',content=${conteudo},message_type=${midia?.tipo??"text"},modified_by=${envio.autor},updated_at=clock_timestamp(),version=atendeia_messages.version+1 WHERE atendeia_messages.is_deleted=false`);
    await tx.execute(sql`UPDATE atendeia_atendimento_envios SET status='enviado',provedor_id=${provedorId},updated_at=clock_timestamp(),modified_by=${envio.autor} WHERE id=${envio.id} AND is_deleted=false`);
    await tx.execute(sql`UPDATE atendeia_conversations SET last_message_at=clock_timestamp(),updated_at=clock_timestamp(),version=version+1,modified_by=${envio.autor} WHERE id=${v.id} AND is_deleted=false`);
    await auditar(tx,envio.autor,envio.id,"mensagem_manual_enviada");
  });
}
