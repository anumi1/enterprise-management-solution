data "aws_region"       "current" {}
data "aws_caller_identity" "current" {}

# ── ECR Repositories ──────────────────────────────────────────────────────────

resource "aws_ecr_repository" "services" {
  for_each = toset(var.service_names)

  name                 = "${var.name}/${each.key}"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true  # auto-scan on every push
  }

  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = var.kms_key_arn
  }

  tags = merge(var.tags, { Service = each.key })
}

resource "aws_ecr_lifecycle_policy" "services" {
  for_each   = toset(var.service_names)
  repository = aws_ecr_repository.services[each.key].name

  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Keep last 10 tagged production images"
        selection = {
          tagStatus      = "tagged"
          tagPrefixList  = ["v"]
          countType      = "imageCountMoreThan"
          countNumber    = 10
        }
        action = { type = "expire" }
      },
      {
        rulePriority = 2
        description  = "Remove untagged images after 7 days"
        selection = {
          tagStatus   = "untagged"
          countType   = "sinceImagePushed"
          countUnit   = "days"
          countNumber = 7
        }
        action = { type = "expire" }
      }
    ]
  })
}

# ── CodeDeploy for Blue/Green ECS ─────────────────────────────────────────────

resource "aws_codedeploy_app" "app" {
  name             = "${var.name}-app-server"
  compute_platform = "ECS"
  tags             = var.tags
}

resource "aws_codedeploy_deployment_group" "app_staging" {
  count = var.create_staging_deployment_group ? 1 : 0

  app_name               = aws_codedeploy_app.app.name
  deployment_group_name  = "${var.name}-staging"
  service_role_arn       = var.codedeploy_role_arn
  deployment_config_name = "CodeDeployDefault.ECSAllAtOnce"

  auto_rollback_configuration {
    enabled = true
    events  = ["DEPLOYMENT_FAILURE", "DEPLOYMENT_STOP_ON_ALARM"]
  }

  blue_green_deployment_config {
    deployment_ready_option {
      action_on_timeout    = "CONTINUE_DEPLOYMENT"
      wait_time_in_minutes = 0
    }
    terminate_blue_instances_on_deployment_success {
      action                           = "TERMINATE"
      termination_wait_time_in_minutes = 5
    }
  }

  deployment_style {
    deployment_option = "WITH_TRAFFIC_CONTROL"
    deployment_type   = "BLUE_GREEN"
  }

  ecs_service {
    cluster_name = var.ecs_cluster_name
    service_name = var.app_service_name
  }

  load_balancer_info {
    target_group_pair_info {
      prod_traffic_route { listener_arns = [var.https_listener_arn] }
      test_traffic_route { listener_arns = [var.https_test_listener_arn] }

      target_group { name = var.blue_target_group_name }
      target_group { name = var.green_target_group_name }
    }
  }

  alarm_configuration {
    alarms  = var.rollback_alarm_names
    enabled = true
  }

  tags = var.tags
}

resource "aws_codedeploy_deployment_group" "app_production" {
  app_name               = aws_codedeploy_app.app.name
  deployment_group_name  = "${var.name}-production"
  service_role_arn       = var.codedeploy_role_arn
  deployment_config_name = "CodeDeployDefault.ECSCanary10Percent5Minutes"

  auto_rollback_configuration {
    enabled = true
    events  = ["DEPLOYMENT_FAILURE", "DEPLOYMENT_STOP_ON_ALARM"]
  }

  blue_green_deployment_config {
    deployment_ready_option {
      action_on_timeout    = "STOP_DEPLOYMENT"
      wait_time_in_minutes = 60  # 1-hour window for canary validation before full cut-over
    }
    terminate_blue_instances_on_deployment_success {
      action                           = "TERMINATE"
      termination_wait_time_in_minutes = 60  # keep blue running 1hr post-deploy for rollback
    }
  }

  deployment_style {
    deployment_option = "WITH_TRAFFIC_CONTROL"
    deployment_type   = "BLUE_GREEN"
  }

  ecs_service {
    cluster_name = var.ecs_cluster_name
    service_name = var.app_service_name
  }

  load_balancer_info {
    target_group_pair_info {
      prod_traffic_route { listener_arns = [var.https_listener_arn] }
      test_traffic_route { listener_arns = [var.https_test_listener_arn] }

      target_group { name = var.blue_target_group_name }
      target_group { name = var.green_target_group_name }
    }
  }

  alarm_configuration {
    alarms  = var.rollback_alarm_names
    enabled = true
    # halt deployment automatically if any alarm fires during canary window
  }

  tags = var.tags
}

# ── SNS for Deployment Notifications ─────────────────────────────────────────

resource "aws_sns_topic" "deployments" {
  name = "${var.name}-deployment-notifications"
  tags = var.tags
}

resource "aws_sns_topic_subscription" "deployment_emails" {
  for_each  = toset(var.deployment_notification_emails)
  topic_arn = aws_sns_topic.deployments.arn
  protocol  = "email"
  endpoint  = each.value
}

# ── CodeDeploy CloudWatch Events → SNS ───────────────────────────────────────

resource "aws_cloudwatch_event_rule" "codedeploy_state_change" {
  name        = "${var.name}-codedeploy-state-change"
  description = "Capture CodeDeploy deployment state changes"

  event_pattern = jsonencode({
    source      = ["aws.codedeploy"]
    detail-type = ["CodeDeploy Deployment State-change Notification"]
    detail = {
      application = [aws_codedeploy_app.app.name]
      state       = ["FAILURE", "SUCCESS", "ROLLBACK"]
    }
  })

  tags = var.tags
}

resource "aws_cloudwatch_event_target" "codedeploy_sns" {
  rule      = aws_cloudwatch_event_rule.codedeploy_state_change.name
  target_id = "DeploymentNotificationSNS"
  arn       = aws_sns_topic.deployments.arn
}
