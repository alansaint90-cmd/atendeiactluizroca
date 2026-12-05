ALTER TABLE "atendeia_agendamentos" DROP CONSTRAINT "atendeia_agendamentos_etapa_aula";
--> statement-breakpoint
ALTER TABLE "atendeia_agendamentos" ADD CONSTRAINT "atendeia_agendamentos_etapa_aula"
  CHECK ("etapa_aula" BETWEEN 0 AND 4);
