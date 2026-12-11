output "ecr_repository_urls" {
  value = { for k, r in aws_ecr_repository.services : k => r.repository_url }
}
output "ecr_repository_arns" {
  value = values(aws_ecr_repository.services)[*].arn
}
output "ecr_registry" {
  value = split("/", values(aws_ecr_repository.services)[0].repository_url)[0]
}
output "codedeploy_app_name"              { value = aws_codedeploy_app.app.name }
output "codedeploy_production_group_name" { value = aws_codedeploy_deployment_group.app_production.deployment_group_name }
output "deployment_sns_arn"              { value = aws_sns_topic.deployments.arn }
