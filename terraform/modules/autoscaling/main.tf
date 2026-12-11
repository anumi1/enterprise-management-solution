# ── App Server Auto Scaling ───────────────────────────────────────────────────

resource "aws_appautoscaling_target" "app" {
  max_capacity       = var.app_max_capacity
  min_capacity       = var.app_min_capacity
  resource_id        = "service/${var.ecs_cluster_name}/${var.app_service_name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

# CPU-based scale-out
resource "aws_appautoscaling_policy" "app_cpu" {
  name               = "${var.name}-app-cpu-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 60.0  # scale before hitting 100%
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

# Request-count-based scale-out (RPS per task)
resource "aws_appautoscaling_policy" "app_requests" {
  name               = "${var.name}-app-request-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = var.requests_per_task_target
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${var.alb_arn_suffix}/${var.target_group_arn_suffix}"
    }
  }
}

# Memory-based scale-out
resource "aws_appautoscaling_policy" "app_memory" {
  name               = "${var.name}-app-memory-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 70.0
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageMemoryUtilization"
    }
  }
}

# ── SLA Worker Auto Scaling (queue-depth based) ───────────────────────────────

resource "aws_appautoscaling_target" "sla_worker" {
  max_capacity       = var.worker_max_capacity
  min_capacity       = var.worker_min_capacity
  resource_id        = "service/${var.ecs_cluster_name}/${var.sla_worker_service_name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "sla_worker_queue" {
  name               = "${var.name}-sla-worker-queue-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.sla_worker.resource_id
  scalable_dimension = aws_appautoscaling_target.sla_worker.scalable_dimension
  service_namespace  = aws_appautoscaling_target.sla_worker.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 10.0  # 10 messages per worker task
    scale_in_cooldown  = 120
    scale_out_cooldown = 30

    customized_metric_specification {
      metric_name = "ApproximateNumberOfMessagesVisible"
      namespace   = "AWS/SQS"
      statistic   = "Average"
      dimensions {
        name  = "QueueName"
        value = var.sla_queue_name
      }
    }
  }
}

# ── Notification Worker Auto Scaling ─────────────────────────────────────────

resource "aws_appautoscaling_target" "notification_worker" {
  max_capacity       = var.worker_max_capacity
  min_capacity       = var.worker_min_capacity
  resource_id        = "service/${var.ecs_cluster_name}/${var.notification_worker_service_name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace  = "ecs"
}

resource "aws_appautoscaling_policy" "notification_worker_queue" {
  name               = "${var.name}-notification-worker-queue-scaling"
  policy_type        = "TargetTrackingScaling"
  resource_id        = aws_appautoscaling_target.notification_worker.resource_id
  scalable_dimension = aws_appautoscaling_target.notification_worker.scalable_dimension
  service_namespace  = aws_appautoscaling_target.notification_worker.service_namespace

  target_tracking_scaling_policy_configuration {
    target_value       = 10.0
    scale_in_cooldown  = 120
    scale_out_cooldown = 30

    customized_metric_specification {
      metric_name = "ApproximateNumberOfMessagesVisible"
      namespace   = "AWS/SQS"
      statistic   = "Average"
      dimensions {
        name  = "QueueName"
        value = var.notification_queue_name
      }
    }
  }
}

# ── Scheduled Scale-to-Zero for Staging ──────────────────────────────────────
# Cost optimization: shut down staging outside business hours

resource "aws_appautoscaling_scheduled_action" "staging_scale_down" {
  count = var.enable_scheduled_scaling ? 1 : 0

  name               = "${var.name}-staging-scale-down"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  schedule           = "cron(0 20 ? * MON-FRI *)"  # 8pm weekdays

  scalable_target_action {
    min_capacity = 0
    max_capacity = 0
  }
}

resource "aws_appautoscaling_scheduled_action" "staging_scale_up" {
  count = var.enable_scheduled_scaling ? 1 : 0

  name               = "${var.name}-staging-scale-up"
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  schedule           = "cron(0 7 ? * MON-FRI *)"   # 7am weekdays

  scalable_target_action {
    min_capacity = var.app_min_capacity
    max_capacity = var.app_max_capacity
  }
}
