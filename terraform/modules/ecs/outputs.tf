output "cluster_id"                  { value = aws_ecs_cluster.main.id }
output "cluster_arn"                 { value = aws_ecs_cluster.main.arn }
output "cluster_name"                { value = aws_ecs_cluster.main.name }
output "app_service_name"            { value = aws_ecs_service.app.name }
output "sla_worker_service_name"     { value = aws_ecs_service.sla_worker.name }
output "notification_worker_service_name" { value = aws_ecs_service.notification_worker.name }
output "kb_indexer_service_name"     { value = aws_ecs_service.kb_indexer.name }
output "app_task_definition_arn"     { value = aws_ecs_task_definition.app.arn }
