variable "name"        { type = string }
variable "environment" { type = string }

variable "services" {
  type    = list(string)
  default = ["app-server", "sla-worker", "notification-worker", "kb-indexer"]
}

variable "ecr_registry"      { type = string }
variable "app_image_tag"     { type = string; default = "latest" }
variable "worker_image_tag"  { type = string; default = "latest" }
variable "secrets_arn_prefix" { type = string }

variable "execution_role_arn"                  { type = string }
variable "app_task_role_arn"                   { type = string }
variable "sla_worker_task_role_arn"            { type = string }
variable "notification_worker_task_role_arn"   { type = string }
variable "kb_indexer_task_role_arn"            { type = string }

variable "private_subnet_ids"       { type = list(string) }
variable "app_security_group_id"    { type = string }
variable "workers_security_group_id" { type = string }
variable "app_target_group_arn"     { type = string }

variable "app_cpu"     { type = number; default = 1024 }
variable "app_memory"  { type = number; default = 2048 }
variable "worker_cpu"  { type = number; default = 512 }
variable "worker_memory" { type = number; default = 1024 }

variable "app_desired_count"    { type = number; default = 2 }
variable "worker_desired_count" { type = number; default = 1 }

variable "log_retention_days" { type = number; default = 30 }
variable "tags"               { type = map(string); default = {} }
