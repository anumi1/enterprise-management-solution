data "aws_region"       "current" {}
data "aws_caller_identity" "current" {}

# ── SNS Topics ────────────────────────────────────────────────────────────────

resource "aws_sns_topic" "critical" {
  name              = "${var.name}-alerts-critical"
  kms_master_key_id = "alias/aws/sns"
  tags              = merge(var.tags, { Severity = "critical" })
}

resource "aws_sns_topic" "warning" {
  name              = "${var.name}-alerts-warning"
  kms_master_key_id = "alias/aws/sns"
  tags              = merge(var.tags, { Severity = "warning" })
}

resource "aws_sns_topic_subscription" "critical_email" {
  for_each  = toset(var.alert_emails)
  topic_arn = aws_sns_topic.critical.arn
  protocol  = "email"
  endpoint  = each.value
}

resource "aws_sns_topic_subscription" "warning_email" {
  for_each  = toset(var.alert_emails)
  topic_arn = aws_sns_topic.warning.arn
  protocol  = "email"
  endpoint  = each.value
}

# ── CloudWatch Dashboard ──────────────────────────────────────────────────────

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "${var.name}-operations"

  dashboard_body = jsonencode({
    widgets = [
      # ── Row 1: System Health
      {
        type   = "metric"
        x = 0; y = 0; width = 8; height = 6
        properties = {
          title  = "ALB Request Rate & 5xx Errors"
          region = data.aws_region.current.name
          metrics = [
            ["AWS/ApplicationELB", "RequestCount",          "LoadBalancer", var.alb_arn_suffix, { stat = "Sum", period = 60, label = "Total Requests" }],
            ["AWS/ApplicationELB", "HTTPCode_Target_5XX_Count", "LoadBalancer", var.alb_arn_suffix, { stat = "Sum", period = 60, color = "#d62728", label = "5xx Errors" }],
            ["AWS/ApplicationELB", "HTTPCode_Target_4XX_Count", "LoadBalancer", var.alb_arn_suffix, { stat = "Sum", period = 60, color = "#ff7f0e", label = "4xx Errors" }]
          ]
          yAxis = { left = { min = 0 } }
        }
      },
      {
        type   = "metric"
        x = 8; y = 0; width = 8; height = 6
        properties = {
          title  = "ALB Response Time (p50/p95/p99)"
          region = data.aws_region.current.name
          metrics = [
            ["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", var.alb_arn_suffix, { stat = "p50",  period = 60, label = "p50" }],
            ["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", var.alb_arn_suffix, { stat = "p95",  period = 60, label = "p95", color = "#ff7f0e" }],
            ["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", var.alb_arn_suffix, { stat = "p99",  period = 60, label = "p99", color = "#d62728" }]
          ]
          yAxis = { left = { min = 0, max = 5 } }
        }
      },
      {
        type   = "metric"
        x = 16; y = 0; width = 8; height = 6
        properties = {
          title  = "ECS CPU & Memory Utilization"
          region = data.aws_region.current.name
          metrics = [
            ["AWS/ECS", "CPUUtilization",    "ClusterName", var.ecs_cluster_name, "ServiceName", var.app_service_name,    { stat = "Average", label = "App CPU%" }],
            ["AWS/ECS", "MemoryUtilization", "ClusterName", var.ecs_cluster_name, "ServiceName", var.app_service_name,    { stat = "Average", label = "App Mem%", color = "#1f77b4" }],
            ["AWS/ECS", "CPUUtilization",    "ClusterName", var.ecs_cluster_name, "ServiceName", var.sla_worker_service_name, { stat = "Average", label = "SLA CPU%", color = "#2ca02c" }]
          ]
          yAxis = { left = { min = 0, max = 100 } }
        }
      },
      # ── Row 2: Database & Cache
      {
        type   = "metric"
        x = 0; y = 6; width = 8; height = 6
        properties = {
          title  = "RDS CPU & Connections"
          region = data.aws_region.current.name
          metrics = [
            ["AWS/RDS", "CPUUtilization",        "DBInstanceIdentifier", var.rds_primary_id, { stat = "Average", label = "CPU%" }],
            ["AWS/RDS", "DatabaseConnections",   "DBInstanceIdentifier", var.rds_primary_id, { stat = "Average", label = "Connections", yAxis = "right" }]
          ]
        }
      },
      {
        type   = "metric"
        x = 8; y = 6; width = 8; height = 6
        properties = {
          title  = "Redis Hit Rate & Memory"
          region = data.aws_region.current.name
          metrics = [
            ["AWS/ElastiCache", "CacheHitRate",                "ReplicationGroupId", var.redis_replication_group_id, { stat = "Average", label = "Hit Rate %" }],
            ["AWS/ElastiCache", "DatabaseMemoryUsagePercentage", "ReplicationGroupId", var.redis_replication_group_id, { stat = "Average", label = "Memory %", color = "#ff7f0e" }]
          ]
          yAxis = { left = { min = 0, max = 100 } }
        }
      },
      {
        type   = "metric"
        x = 16; y = 6; width = 8; height = 6
        properties = {
          title  = "SQS Queue Depth & DLQ"
          region = data.aws_region.current.name
          metrics = concat([
            for q in var.sqs_queue_names : ["AWS/SQS", "ApproximateNumberOfMessagesVisible", "QueueName", q, { stat = "Maximum", label = q }]
          ], [
            for q in var.sqs_dlq_names : ["AWS/SQS", "ApproximateNumberOfMessagesVisible", "QueueName", q, { stat = "Maximum", label = "${q} (DLQ)", color = "#d62728" }]
          ])
        }
      },
      # ── Row 3: Business Metrics (custom namespace)
      {
        type   = "metric"
        x = 0; y = 12; width = 8; height = 6
        properties = {
          title  = "Cases Created & Resolved (hourly)"
          region = data.aws_region.current.name
          metrics = [
            ["CaseManager/${var.environment}", "CasesCreated",  { stat = "Sum", period = 3600, label = "Created" }],
            ["CaseManager/${var.environment}", "CasesResolved", { stat = "Sum", period = 3600, label = "Resolved", color = "#2ca02c" }]
          ]
        }
      },
      {
        type   = "metric"
        x = 8; y = 12; width = 8; height = 6
        properties = {
          title  = "SLA Compliance & Breaches"
          region = data.aws_region.current.name
          metrics = [
            ["CaseManager/${var.environment}", "SLABreaches",        { stat = "Sum",     period = 3600, label = "Breaches",    color = "#d62728" }],
            ["CaseManager/${var.environment}", "SLAComplianceRate",  { stat = "Average", period = 3600, label = "Compliance %", color = "#2ca02c" }]
          ]
        }
      },
      {
        type   = "metric"
        x = 16; y = 12; width = 8; height = 6
        properties = {
          title  = "AI Routing: Confidence & Override Rate"
          region = data.aws_region.current.name
          metrics = [
            ["CaseManager/${var.environment}", "AIRoutingConfidenceAvg",   { stat = "Average", period = 3600, label = "Avg Confidence Score" }],
            ["CaseManager/${var.environment}", "AIRoutingOverrideRate",     { stat = "Average", period = 3600, label = "Override Rate %",  color = "#ff7f0e" }],
            ["CaseManager/${var.environment}", "HumanReviewQueueDepth",     { stat = "Maximum", period = 300,  label = "Pending Human Review", color = "#d62728" }]
          ]
        }
      }
    ]
  })
}

# ── ECS-level CloudWatch Alarms ───────────────────────────────────────────────

resource "aws_cloudwatch_metric_alarm" "ecs_cpu_high" {
  alarm_name          = "${var.name}-app-cpu-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  metric_name         = "CPUUtilization"
  namespace           = "AWS/ECS"
  period              = 60
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "App server CPU exceeds 80% — scale-out may be needed"
  alarm_actions       = [aws_sns_topic.warning.arn]
  ok_actions          = [aws_sns_topic.warning.arn]

  dimensions = {
    ClusterName = var.ecs_cluster_name
    ServiceName = var.app_service_name
  }
  tags = var.tags
}

resource "aws_cloudwatch_metric_alarm" "ecs_memory_high" {
  alarm_name          = "${var.name}-app-memory-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  metric_name         = "MemoryUtilization"
  namespace           = "AWS/ECS"
  period              = 60
  statistic           = "Average"
  threshold           = 85
  alarm_description   = "App server memory exceeds 85%"
  alarm_actions       = [aws_sns_topic.warning.arn]

  dimensions = {
    ClusterName = var.ecs_cluster_name
    ServiceName = var.app_service_name
  }
  tags = var.tags
}

# ── SQS Dead-Letter Queue Alarms ──────────────────────────────────────────────

resource "aws_cloudwatch_metric_alarm" "dlq_messages" {
  for_each = toset(var.sqs_dlq_names)

  alarm_name          = "${var.name}-dlq-${each.key}-has-messages"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "ApproximateNumberOfMessagesVisible"
  namespace           = "AWS/SQS"
  period              = 60
  statistic           = "Maximum"
  threshold           = 0
  alarm_description   = "Dead-letter queue ${each.key} has messages — investigate failed jobs"
  alarm_actions       = [aws_sns_topic.critical.arn]

  dimensions = { QueueName = each.key }
  tags       = var.tags
}

# ── Business-level Alarms ─────────────────────────────────────────────────────

resource "aws_cloudwatch_metric_alarm" "sla_breach_spike" {
  alarm_name          = "${var.name}-sla-breach-spike"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "SLABreaches"
  namespace           = "CaseManager/${var.environment}"
  period              = 3600
  statistic           = "Sum"
  threshold           = var.sla_breach_alarm_threshold
  alarm_description   = "SLA breaches in last hour exceeded threshold — operations review required"
  alarm_actions       = [aws_sns_topic.critical.arn]
  treat_missing_data  = "notBreaching"
  tags                = var.tags
}

resource "aws_cloudwatch_metric_alarm" "ai_override_rate_high" {
  alarm_name          = "${var.name}-ai-override-rate-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "AIRoutingOverrideRate"
  namespace           = "CaseManager/${var.environment}"
  period              = 86400  # daily check
  statistic           = "Average"
  threshold           = 15     # >15% override rate triggers model review
  alarm_description   = "AI routing override rate >15% — routing model accuracy review required"
  alarm_actions       = [aws_sns_topic.warning.arn]
  treat_missing_data  = "notBreaching"
  tags                = var.tags
}

resource "aws_cloudwatch_metric_alarm" "human_review_queue_growing" {
  alarm_name          = "${var.name}-human-review-queue-growing"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "HumanReviewQueueDepth"
  namespace           = "CaseManager/${var.environment}"
  period              = 300
  statistic           = "Maximum"
  threshold           = var.human_review_queue_alarm_threshold
  alarm_description   = "Human review queue depth exceeded — reviewers may be overloaded"
  alarm_actions       = [aws_sns_topic.warning.arn]
  treat_missing_data  = "notBreaching"
  tags                = var.tags
}

# ── Log Metric Filters ────────────────────────────────────────────────────────

resource "aws_cloudwatch_log_metric_filter" "error_count" {
  name           = "${var.name}-app-errors"
  log_group_name = "/ecs/${var.name}/app-server"
  pattern        = "{ $.level = \"error\" }"

  metric_transformation {
    name          = "ApplicationErrors"
    namespace     = "CaseManager/${var.environment}"
    value         = "1"
    default_value = "0"
    unit          = "Count"
  }
}

resource "aws_cloudwatch_metric_alarm" "application_errors" {
  alarm_name          = "${var.name}-application-error-spike"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "ApplicationErrors"
  namespace           = "CaseManager/${var.environment}"
  period              = 60
  statistic           = "Sum"
  threshold           = 10
  alarm_description   = "Application error log rate >10/min"
  alarm_actions       = [aws_sns_topic.critical.arn]
  treat_missing_data  = "notBreaching"
  tags                = var.tags
}
