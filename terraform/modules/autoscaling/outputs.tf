output "app_scaling_target_arn"          { value = aws_appautoscaling_target.app.id }
output "sla_worker_scaling_target_arn"   { value = aws_appautoscaling_target.sla_worker.id }
output "notification_scaling_target_arn" { value = aws_appautoscaling_target.notification_worker.id }
