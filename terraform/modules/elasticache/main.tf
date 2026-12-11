resource "aws_elasticache_subnet_group" "main" {
  name       = "${var.name}-cache-subnet-group"
  subnet_ids = var.subnet_ids
  tags       = var.tags
}

resource "aws_elasticache_parameter_group" "main" {
  name   = "${var.name}-redis7"
  family = "redis7"

  parameter {
    name  = "maxmemory-policy"
    value = "allkeys-lru"
  }
  parameter {
    name  = "activerehashing"
    value = "yes"
  }

  tags = var.tags
}

resource "aws_kms_key" "cache" {
  description             = "${var.name} ElastiCache encryption key"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  tags                    = merge(var.tags, { Name = "${var.name}-cache-kms" })
}

resource "aws_kms_alias" "cache" {
  name          = "alias/${var.name}-cache"
  target_key_id = aws_kms_key.cache.key_id
}

# Auth token stored in Secrets Manager — not exposed as output
resource "aws_secretsmanager_secret" "redis_auth" {
  name                    = "${var.name}/redis/auth-token"
  recovery_window_in_days = 7
  kms_key_id              = aws_kms_key.cache.arn
  tags                    = var.tags
}

resource "aws_secretsmanager_secret_version" "redis_auth" {
  secret_id     = aws_secretsmanager_secret.redis_auth.id
  secret_string = var.auth_token
}

# ── Replication Group (cluster mode enabled for horizontal sharding) ───────────

resource "aws_elasticache_replication_group" "main" {
  replication_group_id = "${var.name}-redis"
  description          = "${var.name} Redis cluster"

  node_type            = var.node_type
  num_node_groups      = var.num_node_groups       # shards
  replicas_per_node_group = var.replicas_per_shard # replicas per shard

  engine_version        = "7.0"
  parameter_group_name  = aws_elasticache_parameter_group.main.name
  subnet_group_name     = aws_elasticache_subnet_group.main.name
  security_group_ids    = [var.security_group_id]

  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = var.auth_token
  kms_key_id                 = aws_kms_key.cache.arn

  automatic_failover_enabled = true
  multi_az_enabled           = var.multi_az

  maintenance_window       = "sun:05:00-sun:06:00"
  snapshot_window          = "04:00-05:00"
  snapshot_retention_limit = var.snapshot_retention_days

  apply_immediately          = false
  auto_minor_version_upgrade = true

  log_delivery_configuration {
    destination      = aws_cloudwatch_log_group.slow_log.name
    destination_type = "cloudwatch-logs"
    log_format       = "json"
    log_type         = "slow-log"
  }

  log_delivery_configuration {
    destination      = aws_cloudwatch_log_group.engine_log.name
    destination_type = "cloudwatch-logs"
    log_format       = "json"
    log_type         = "engine-log"
  }

  tags = merge(var.tags, { Name = "${var.name}-redis" })
}

resource "aws_cloudwatch_log_group" "slow_log" {
  name              = "/aws/elasticache/${var.name}/slow-log"
  retention_in_days = 30
  tags              = var.tags
}

resource "aws_cloudwatch_log_group" "engine_log" {
  name              = "/aws/elasticache/${var.name}/engine-log"
  retention_in_days = 30
  tags              = var.tags
}

# ── CloudWatch Alarms ─────────────────────────────────────────────────────────

resource "aws_cloudwatch_metric_alarm" "memory_high" {
  alarm_name          = "${var.name}-cache-memory-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "DatabaseMemoryUsagePercentage"
  namespace           = "AWS/ElastiCache"
  period              = 300
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "ElastiCache memory usage exceeds 80%"
  alarm_actions       = var.alarm_sns_arns

  dimensions = {
    ReplicationGroupId = aws_elasticache_replication_group.main.id
  }
  tags = var.tags
}

resource "aws_cloudwatch_metric_alarm" "cpu_high" {
  alarm_name          = "${var.name}-cache-cpu-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "EngineCPUUtilization"
  namespace           = "AWS/ElastiCache"
  period              = 300
  statistic           = "Average"
  threshold           = 70
  alarm_description   = "ElastiCache CPU exceeds 70%"
  alarm_actions       = var.alarm_sns_arns

  dimensions = {
    ReplicationGroupId = aws_elasticache_replication_group.main.id
  }
  tags = var.tags
}
