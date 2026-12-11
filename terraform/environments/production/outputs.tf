output "alb_dns_name"     { value = module.alb.alb_dns_name }
output "ecr_repositories" { value = module.cicd.ecr_repository_urls }
output "ecs_cluster_name" { value = module.ecs.cluster_name }
output "dashboard_name"   { value = module.monitoring.dashboard_name }
output "github_deploy_role_arn" { value = module.iam.github_deploy_role_arn }
output "codedeploy_app_name"    { value = module.cicd.codedeploy_app_name }
output "rds_primary_endpoint"   { value = module.rds.primary_endpoint; sensitive = true }
output "attachments_bucket"     { value = module.secrets.attachments_bucket_name }
