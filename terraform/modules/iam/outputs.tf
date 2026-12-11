output "execution_role_arn"                  { value = aws_iam_role.ecs_execution.arn }
output "app_task_role_arn"                   { value = aws_iam_role.app_server.arn }
output "sla_worker_task_role_arn"            { value = aws_iam_role.sla_worker.arn }
output "notification_worker_task_role_arn"   { value = aws_iam_role.notification_worker.arn }
output "kb_indexer_task_role_arn"            { value = aws_iam_role.kb_indexer.arn }
output "github_deploy_role_arn"              { value = aws_iam_role.github_deploy.arn }
output "codedeploy_role_arn"                 { value = aws_iam_role.codedeploy.arn }
output "github_oidc_provider_arn"            { value = aws_iam_openid_connect_provider.github.arn }
