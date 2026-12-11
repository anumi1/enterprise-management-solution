resource "aws_ecs_cluster" "main" {
  name = "${var.name}-cluster"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = merge(var.tags, { Name = "${var.name}-cluster" })
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 1  # always keep 1 task on FARGATE (not SPOT)
  }
}

# ── CloudWatch Log Groups ─────────────────────────────────────────────────────

resource "aws_cloudwatch_log_group" "services" {
  for_each = toset(var.services)

  name              = "/ecs/${var.name}/${each.key}"
  retention_in_days = var.log_retention_days
  tags              = var.tags
}

# ── ECS Services ──────────────────────────────────────────────────────────────

resource "aws_ecs_task_definition" "app" {
  family                   = "${var.name}-app-server"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.app_cpu
  memory                   = var.app_memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.app_task_role_arn

  container_definitions = jsonencode([{
    name      = "app-server"
    image     = "${var.ecr_registry}/app-server:${var.app_image_tag}"
    essential = true

    portMappings = [{
      containerPort = 3000
      protocol      = "tcp"
    }]

    environment = [
      { name = "NODE_ENV",  value = var.environment },
      { name = "PORT",      value = "3000" },
      { name = "LOG_LEVEL", value = var.environment == "production" ? "info" : "debug" }
    ]

    secrets = [
      { name = "DATABASE_URL",        valueFrom = "${var.secrets_arn_prefix}/database-url" },
      { name = "REDIS_URL",           valueFrom = "${var.secrets_arn_prefix}/redis-url" },
      { name = "NEXTAUTH_SECRET",     valueFrom = "${var.secrets_arn_prefix}/nextauth-secret" },
      { name = "SMTP_PASS",           valueFrom = "${var.secrets_arn_prefix}/smtp-password" }
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.services["app-server"].name
        "awslogs-region"        = data.aws_region.current.name
        "awslogs-stream-prefix" = "ecs"
      }
    }

    healthCheck = {
      command     = ["CMD-SHELL", "curl -f http://localhost:3000/api/health/live || exit 1"]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }
  }])

  tags = var.tags
}

resource "aws_ecs_task_definition" "sla_worker" {
  family                   = "${var.name}-sla-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.worker_cpu
  memory                   = var.worker_memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.sla_worker_task_role_arn

  container_definitions = jsonencode([{
    name      = "sla-worker"
    image     = "${var.ecr_registry}/sla-worker:${var.worker_image_tag}"
    essential = true

    environment = [
      { name = "NODE_ENV",  value = var.environment },
      { name = "LOG_LEVEL", value = var.environment == "production" ? "info" : "debug" }
    ]

    secrets = [
      { name = "DATABASE_URL", valueFrom = "${var.secrets_arn_prefix}/database-url" },
      { name = "REDIS_URL",    valueFrom = "${var.secrets_arn_prefix}/redis-url" },
      { name = "SQS_QUEUE_URL", valueFrom = "${var.secrets_arn_prefix}/sla-queue-url" }
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.services["sla-worker"].name
        "awslogs-region"        = data.aws_region.current.name
        "awslogs-stream-prefix" = "ecs"
      }
    }
  }])

  tags = var.tags
}

resource "aws_ecs_task_definition" "notification_worker" {
  family                   = "${var.name}-notification-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.worker_cpu
  memory                   = var.worker_memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.notification_worker_task_role_arn

  container_definitions = jsonencode([{
    name      = "notification-worker"
    image     = "${var.ecr_registry}/notification-worker:${var.worker_image_tag}"
    essential = true

    environment = [
      { name = "NODE_ENV",  value = var.environment },
      { name = "LOG_LEVEL", value = var.environment == "production" ? "info" : "debug" }
    ]

    secrets = [
      { name = "DATABASE_URL",    valueFrom = "${var.secrets_arn_prefix}/database-url" },
      { name = "REDIS_URL",       valueFrom = "${var.secrets_arn_prefix}/redis-url" },
      { name = "SQS_QUEUE_URL",   valueFrom = "${var.secrets_arn_prefix}/notification-queue-url" },
      { name = "SMTP_HOST",       valueFrom = "${var.secrets_arn_prefix}/smtp-host" },
      { name = "SMTP_PASS",       valueFrom = "${var.secrets_arn_prefix}/smtp-password" }
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.services["notification-worker"].name
        "awslogs-region"        = data.aws_region.current.name
        "awslogs-stream-prefix" = "ecs"
      }
    }
  }])

  tags = var.tags
}

resource "aws_ecs_task_definition" "kb_indexer" {
  family                   = "${var.name}-kb-indexer"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.worker_cpu
  memory                   = var.worker_memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.kb_indexer_task_role_arn

  container_definitions = jsonencode([{
    name      = "kb-indexer"
    image     = "${var.ecr_registry}/kb-indexer:${var.worker_image_tag}"
    essential = true

    environment = [
      { name = "NODE_ENV", value = var.environment }
    ]

    secrets = [
      { name = "DATABASE_URL",  valueFrom = "${var.secrets_arn_prefix}/database-url" },
      { name = "SQS_QUEUE_URL", valueFrom = "${var.secrets_arn_prefix}/kb-queue-url" }
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.services["kb-indexer"].name
        "awslogs-region"        = data.aws_region.current.name
        "awslogs-stream-prefix" = "ecs"
      }
    }
  }])

  tags = var.tags
}

# ── ECS Services ──────────────────────────────────────────────────────────────

resource "aws_ecs_service" "app" {
  name            = "${var.name}-app-server"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = var.app_desired_count
  launch_type     = "FARGATE"

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60

  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [var.app_security_group_id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = var.app_target_group_arn
    container_name   = "app-server"
    container_port   = 3000
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true  # auto-rollback on deployment failure
  }

  deployment_controller {
    type = "CODE_DEPLOY"  # enables blue/green via CodeDeploy
  }

  lifecycle {
    ignore_changes = [task_definition, load_balancer]  # CodeDeploy manages these
  }

  tags = merge(var.tags, { Name = "${var.name}-app-server" })
}

resource "aws_ecs_service" "sla_worker" {
  name            = "${var.name}-sla-worker"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.sla_worker.arn
  desired_count   = var.worker_desired_count

  capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 3
  }
  capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 1
  }

  deployment_minimum_healthy_percent = 50
  deployment_maximum_percent         = 200

  network_configuration {
    subnets         = var.private_subnet_ids
    security_groups = [var.workers_security_group_id]
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  tags = merge(var.tags, { Name = "${var.name}-sla-worker" })
}

resource "aws_ecs_service" "notification_worker" {
  name            = "${var.name}-notification-worker"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.notification_worker.arn
  desired_count   = var.worker_desired_count

  capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 3
  }
  capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
    base              = 1
  }

  deployment_minimum_healthy_percent = 50
  deployment_maximum_percent         = 200

  network_configuration {
    subnets         = var.private_subnet_ids
    security_groups = [var.workers_security_group_id]
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  tags = merge(var.tags, { Name = "${var.name}-notification-worker" })
}

resource "aws_ecs_service" "kb_indexer" {
  name            = "${var.name}-kb-indexer"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.kb_indexer.arn
  desired_count   = 1

  capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 1
  }

  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100

  network_configuration {
    subnets         = var.private_subnet_ids
    security_groups = [var.workers_security_group_id]
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  tags = merge(var.tags, { Name = "${var.name}-kb-indexer" })
}

data "aws_region" "current" {}
