data "aws_region" "current"  {}
data "aws_caller_identity" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
  region     = data.aws_region.current.name
}

# ── ECS Task Execution Role (shared — pulls images, reads secrets, writes logs) ─

resource "aws_iam_role" "ecs_execution" {
  name = "${var.name}-ecs-execution"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "ecs_execution_managed" {
  role       = aws_iam_role.ecs_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# Allow execution role to read secrets from Secrets Manager
resource "aws_iam_role_policy" "ecs_execution_secrets" {
  name   = "read-task-secrets"
  role   = aws_iam_role.ecs_execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = "arn:aws:secretsmanager:${local.region}:${local.account_id}:secret:${var.name}/*"
    }, {
      Effect   = "Allow"
      Action   = ["kms:Decrypt"]
      Resource = var.secrets_kms_key_arn
    }]
  })
}

# ── App Server Task Role ───────────────────────────────────────────────────────
# Scoped: SQS publish, S3 read/write (attachments), SSM params, X-Ray

resource "aws_iam_role" "app_server" {
  name = "${var.name}-app-server-task"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy" "app_server" {
  name   = "app-server-permissions"
  role   = aws_iam_role.app_server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "SQSPublish"
        Effect   = "Allow"
        Action   = ["sqs:SendMessage", "sqs:GetQueueUrl", "sqs:GetQueueAttributes"]
        Resource = var.sqs_queue_arns
      },
      {
        Sid      = "S3Attachments"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:GetObjectVersion"]
        Resource = "${var.attachments_bucket_arn}/*"
      },
      {
        Sid      = "S3ListBucket"
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = var.attachments_bucket_arn
      },
      {
        Sid      = "XRayTracing"
        Effect   = "Allow"
        Action   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
        Resource = "*"
      },
      {
        Sid      = "CloudWatchMetrics"
        Effect   = "Allow"
        Action   = ["cloudwatch:PutMetricData"]
        Resource = "*"
        Condition = {
          StringEquals = { "cloudwatch:namespace" = "CaseManager/${var.environment}" }
        }
      }
    ]
  })
}

# ── SLA Worker Task Role ──────────────────────────────────────────────────────
# Scoped: SQS consume + publish, no DB direct, no S3

resource "aws_iam_role" "sla_worker" {
  name = "${var.name}-sla-worker-task"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy" "sla_worker" {
  name   = "sla-worker-permissions"
  role   = aws_iam_role.sla_worker.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "SQSConsumeAndPublish"
      Effect = "Allow"
      Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:SendMessage",
                "sqs:GetQueueUrl", "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"]
      Resource = var.sqs_queue_arns
    }, {
      Sid      = "XRayTracing"
      Effect   = "Allow"
      Action   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
      Resource = "*"
    }]
  })
}

# ── Notification Worker Task Role ─────────────────────────────────────────────
# Scoped: SQS consume, SES send, no DB direct

resource "aws_iam_role" "notification_worker" {
  name = "${var.name}-notification-worker-task"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy" "notification_worker" {
  name   = "notification-worker-permissions"
  role   = aws_iam_role.notification_worker.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "SQSConsume"
      Effect = "Allow"
      Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueUrl",
                "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"]
      Resource = var.sqs_queue_arns
    }, {
      Sid      = "SESEmailSend"
      Effect   = "Allow"
      Action   = ["ses:SendEmail", "ses:SendRawEmail", "ses:SendTemplatedEmail"]
      Resource = "*"
      Condition = {
        StringEquals = { "ses:FromAddress" = var.ses_sender_email }
      }
    }, {
      Sid      = "XRayTracing"
      Effect   = "Allow"
      Action   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
      Resource = "*"
    }]
  })
}

# ── KB Indexer Task Role ──────────────────────────────────────────────────────
# Scoped: SQS consume only

resource "aws_iam_role" "kb_indexer" {
  name = "${var.name}-kb-indexer-task"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy" "kb_indexer" {
  name   = "kb-indexer-permissions"
  role   = aws_iam_role.kb_indexer.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "SQSConsume"
      Effect = "Allow"
      Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueUrl",
                "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"]
      Resource = var.sqs_queue_arns
    }]
  })
}

# ── GitHub Actions OIDC Role ──────────────────────────────────────────────────
# Keyless auth — no long-lived AWS credentials in GitHub

resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
  tags            = var.tags
}

resource "aws_iam_role" "github_deploy" {
  name = "${var.name}-github-deploy"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringLike = {
          "token.actions.githubusercontent.com:sub" = "repo:${var.github_org}/${var.github_repo}:*"
        }
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        }
      }
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy" "github_deploy" {
  name   = "deploy-permissions"
  role   = aws_iam_role.github_deploy.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "ECRAuth"
        Effect = "Allow"
        Action = ["ecr:GetAuthorizationToken"]
        Resource = "*"
      },
      {
        Sid    = "ECRPush"
        Effect = "Allow"
        Action = ["ecr:BatchCheckLayerAvailability", "ecr:CompleteLayerUpload",
                  "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart",
                  "ecr:DescribeImages", "ecr:BatchGetImage"]
        Resource = var.ecr_repository_arns
      },
      {
        Sid    = "ECSDeployRead"
        Effect = "Allow"
        Action = ["ecs:DescribeServices", "ecs:DescribeTaskDefinition",
                  "ecs:DescribeTasks", "ecs:ListTasks"]
        Resource = "*"
      },
      {
        Sid    = "CodeDeployDeploy"
        Effect = "Allow"
        Action = ["codedeploy:CreateDeployment", "codedeploy:GetDeployment",
                  "codedeploy:GetDeploymentConfig", "codedeploy:GetApplicationRevision",
                  "codedeploy:RegisterApplicationRevision"]
        Resource = "*"
      },
      {
        Sid    = "S3ArtifactBucket"
        Effect = "Allow"
        Action = ["s3:GetObject", "s3:PutObject", "s3:GetObjectVersion"]
        Resource = "${var.artifacts_bucket_arn}/*"
      }
    ]
  })
}

# ── CodeDeploy Role ───────────────────────────────────────────────────────────

resource "aws_iam_role" "codedeploy" {
  name = "${var.name}-codedeploy"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "codedeploy.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "codedeploy" {
  role       = aws_iam_role.codedeploy.name
  policy_arn = "arn:aws:iam::aws:policy/AWSCodeDeployRoleForECS"
}
