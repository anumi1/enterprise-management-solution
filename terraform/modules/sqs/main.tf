resource "aws_kms_key" "sqs" {
  description             = "${var.name} SQS encryption key"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  tags                    = merge(var.tags, { Name = "${var.name}-sqs-kms" })
}

resource "aws_kms_alias" "sqs" {
  name          = "alias/${var.name}-sqs"
  target_key_id = aws_kms_key.sqs.key_id
}

locals {
  queues = {
    sla-checks     = { delay = 0,   visibility = 300, retention = 345600 }
    notifications  = { delay = 0,   visibility = 60,  retention = 345600 }
    kb-indexing    = { delay = 5,   visibility = 120, retention = 345600 }
    escalations    = { delay = 0,   visibility = 300, retention = 86400  }
    audit-events   = { delay = 0,   visibility = 60,  retention = 1209600 }
    email-dispatch = { delay = 0,   visibility = 60,  retention = 345600  }
  }
}

# ── Dead Letter Queues ────────────────────────────────────────────────────────

resource "aws_sqs_queue" "dlq" {
  for_each = local.queues

  name                       = "${var.name}-${each.key}-dlq"
  message_retention_seconds  = 1209600  # 14 days in DLQ
  kms_master_key_id          = aws_kms_key.sqs.id
  tags                       = merge(var.tags, { QueueType = "dlq", Service = each.key })
}

# ── Main Queues ───────────────────────────────────────────────────────────────

resource "aws_sqs_queue" "main" {
  for_each = local.queues

  name                       = "${var.name}-${each.key}"
  delay_seconds              = each.value.delay
  visibility_timeout_seconds = each.value.visibility
  message_retention_seconds  = each.value.retention
  max_message_size           = 262144  # 256 KB
  receive_wait_time_seconds  = 20      # long polling — reduces API calls
  kms_master_key_id          = aws_kms_key.sqs.id

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq[each.key].arn
    maxReceiveCount     = 3  # 3 delivery attempts before DLQ
  })

  tags = merge(var.tags, { QueueType = "main", Service = each.key })
}

# ── Queue Access Policies ─────────────────────────────────────────────────────

resource "aws_sqs_queue_policy" "main" {
  for_each  = local.queues
  queue_url = aws_sqs_queue.main[each.key].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "DenyNonTLS"
        Effect = "Deny"
        Principal = { AWS = "*" }
        Action    = "sqs:*"
        Resource  = aws_sqs_queue.main[each.key].arn
        Condition = {
          Bool = { "aws:SecureTransport" = "false" }
        }
      },
      {
        Sid    = "AllowAccountAccess"
        Effect = "Allow"
        Principal = { AWS = "arn:aws:iam::${var.aws_account_id}:root" }
        Action   = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage",
                    "sqs:GetQueueAttributes", "sqs:GetQueueUrl", "sqs:ChangeMessageVisibility"]
        Resource = aws_sqs_queue.main[each.key].arn
      }
    ]
  })
}
