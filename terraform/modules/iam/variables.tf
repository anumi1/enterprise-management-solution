variable "name"                 { type = string }
variable "environment"          { type = string }
variable "secrets_kms_key_arn"  { type = string }
variable "sqs_queue_arns"       { type = list(string) }
variable "attachments_bucket_arn" { type = string }
variable "artifacts_bucket_arn" { type = string }
variable "ecr_repository_arns"  { type = list(string) }
variable "ses_sender_email"     { type = string }
variable "github_org"           { type = string }
variable "github_repo"          { type = string }
variable "tags"                 { type = map(string); default = {} }
