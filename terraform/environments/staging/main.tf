data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  name       = "casemanager-staging"
  account_id = data.aws_caller_identity.current.account_id
  region     = data.aws_region.current.name

  common_tags = {
    Project     = "CaseManager"
    Environment = "staging"
    ManagedBy   = "Terraform"
  }
}

# ── Networking ────────────────────────────────────────────────────────────────

module "vpc" {
  source = "../../modules/vpc"

  name               = local.name
  vpc_cidr           = "10.1.0.0/16"
  az_count           = 2  # 2 AZs sufficient for staging
  log_retention_days = 30
  tags               = local.common_tags
}

# ── Secrets & Storage ─────────────────────────────────────────────────────────

module "secrets" {
  source = "../../modules/secrets"

  name                       = local.name
  aws_account_id             = local.account_id
  recovery_window_days       = 0  # allow immediate deletion in staging
  enable_deletion_protection = false
  tags                       = local.common_tags
}

# ── Message Queues ────────────────────────────────────────────────────────────

module "sqs" {
  source = "../../modules/sqs"

  name           = local.name
  aws_account_id = local.account_id
  tags           = local.common_tags
}

# ── Database ──────────────────────────────────────────────────────────────────

module "rds" {
  source = "../../modules/rds"

  name              = local.name
  subnet_ids        = module.vpc.database_subnet_ids
  security_group_id = module.vpc.database_sg_id
  db_password       = var.db_password
  alarm_sns_arns    = module.monitoring.alarm_sns_arns

  instance_class           = "db.t3.medium"
  replica_instance_class   = "db.t3.medium"
  allocated_storage_gb     = 20
  max_allocated_storage_gb = 100
  replica_count            = 1
  multi_az                 = false  # single-AZ for staging cost savings
  deletion_protection      = false
  backup_retention_days    = 3
  tags                     = local.common_tags
}

# ── Cache ─────────────────────────────────────────────────────────────────────

module "elasticache" {
  source = "../../modules/elasticache"

  name              = local.name
  subnet_ids        = module.vpc.database_subnet_ids
  security_group_id = module.vpc.cache_sg_id
  auth_token        = var.redis_auth_token
  alarm_sns_arns    = module.monitoring.alarm_sns_arns

  node_type               = "cache.t3.micro"
  num_node_groups         = 1
  replicas_per_shard      = 1
  multi_az                = false
  snapshot_retention_days = 1
  tags                    = local.common_tags
}

# ── Load Balancer ─────────────────────────────────────────────────────────────

module "alb" {
  source = "../../modules/alb"

  name                       = local.name
  vpc_id                     = module.vpc.vpc_id
  public_subnet_ids          = module.vpc.public_subnet_ids
  alb_security_group_id      = module.vpc.alb_sg_id
  domain_name                = "staging.${var.root_domain}"
  alarm_sns_arns             = module.monitoring.alarm_sns_arns
  enable_deletion_protection = false
  tags                       = local.common_tags
}

# ── WAF ───────────────────────────────────────────────────────────────────────

module "waf" {
  source = "../../modules/waf"

  name        = local.name
  alb_arn     = module.alb.alb_arn
  aws_region  = local.region
  alarm_sns_arns = module.monitoring.alarm_sns_arns

  rate_limit_per_ip_per_5min  = 5000  # more permissive in staging for testing
  rate_limit_per_user_per_5min = 2000
  tags                         = local.common_tags
}

# ── IAM ───────────────────────────────────────────────────────────────────────

module "iam" {
  source = "../../modules/iam"

  name                  = local.name
  environment           = "staging"
  secrets_kms_key_arn   = module.secrets.secrets_kms_key_arn
  sqs_queue_arns        = module.sqs.all_queue_arns
  attachments_bucket_arn = module.secrets.attachments_bucket_arn
  artifacts_bucket_arn  = module.secrets.artifacts_bucket_arn
  ecr_repository_arns   = module.cicd.ecr_repository_arns
  ses_sender_email      = var.ses_sender_email
  github_org            = var.github_org
  github_repo           = var.github_repo
  tags                  = local.common_tags
}

# ── CI/CD ─────────────────────────────────────────────────────────────────────

module "cicd" {
  source = "../../modules/cicd"

  name               = local.name
  kms_key_arn        = module.secrets.secrets_kms_key_arn
  codedeploy_role_arn = module.iam.codedeploy_role_arn
  ecs_cluster_name   = module.ecs.cluster_name
  app_service_name   = module.ecs.app_service_name

  https_listener_arn      = module.alb.https_listener_arn
  https_test_listener_arn = module.alb.https_test_listener_arn
  blue_target_group_name  = "casemanager-staging-tg-blue"
  green_target_group_name = "casemanager-staging-tg-green"

  rollback_alarm_names              = ["${local.name}-alb-5xx-high", "${local.name}-app-cpu-high"]
  deployment_notification_emails    = var.alert_emails
  create_staging_deployment_group   = true
  tags                              = local.common_tags
}

# ── ECS ───────────────────────────────────────────────────────────────────────

module "ecs" {
  source = "../../modules/ecs"

  name        = local.name
  environment = "staging"

  ecr_registry     = module.cicd.ecr_registry
  app_image_tag    = var.app_image_tag
  worker_image_tag = var.app_image_tag
  secrets_arn_prefix = module.secrets.secrets_arn_prefix

  execution_role_arn                 = module.iam.execution_role_arn
  app_task_role_arn                  = module.iam.app_task_role_arn
  sla_worker_task_role_arn           = module.iam.sla_worker_task_role_arn
  notification_worker_task_role_arn  = module.iam.notification_worker_task_role_arn
  kb_indexer_task_role_arn           = module.iam.kb_indexer_task_role_arn

  private_subnet_ids        = module.vpc.private_subnet_ids
  app_security_group_id     = module.vpc.app_sg_id
  workers_security_group_id = module.vpc.workers_sg_id
  app_target_group_arn      = module.alb.blue_target_group_arn

  app_cpu    = 512
  app_memory = 1024
  worker_cpu    = 256
  worker_memory = 512

  app_desired_count    = 1  # minimal for staging
  worker_desired_count = 1

  log_retention_days = 14
  tags               = local.common_tags
}

# ── Auto Scaling ──────────────────────────────────────────────────────────────

module "autoscaling" {
  source = "../../modules/autoscaling"

  name                              = local.name
  ecs_cluster_name                  = module.ecs.cluster_name
  app_service_name                  = module.ecs.app_service_name
  sla_worker_service_name           = module.ecs.sla_worker_service_name
  notification_worker_service_name  = module.ecs.notification_worker_service_name

  alb_arn_suffix          = module.alb.alb_arn_suffix
  target_group_arn_suffix = split(":", module.alb.blue_target_group_arn)[5]
  sla_queue_name          = module.sqs.queue_names["sla-checks"]
  notification_queue_name = module.sqs.queue_names["notifications"]

  app_min_capacity    = 0  # scale to zero at night
  app_max_capacity    = 4
  worker_min_capacity = 0
  worker_max_capacity = 2

  enable_scheduled_scaling = true  # scale-to-zero evenings/weekends
  tags                     = local.common_tags
}

# ── Monitoring ────────────────────────────────────────────────────────────────

module "monitoring" {
  source = "../../modules/monitoring"

  name        = local.name
  environment = "staging"

  alert_emails    = var.alert_emails
  alb_arn_suffix  = module.alb.alb_arn_suffix
  ecs_cluster_name = module.ecs.cluster_name
  app_service_name = module.ecs.app_service_name
  sla_worker_service_name = module.ecs.sla_worker_service_name
  rds_primary_id  = module.rds.primary_identifier
  redis_replication_group_id = module.elasticache.replication_group_id

  sqs_queue_names = values(module.sqs.queue_names)
  sqs_dlq_names   = [for k, v in module.sqs.dlq_names : v]

  sla_breach_alarm_threshold          = 10  # more tolerant in staging
  human_review_queue_alarm_threshold  = 50
  tags                                = local.common_tags
}
