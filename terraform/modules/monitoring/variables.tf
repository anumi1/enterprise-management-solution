variable "name"                   { type = string }
variable "environment"            { type = string }
variable "alert_emails"           { type = list(string) }
variable "alb_arn_suffix"         { type = string }
variable "ecs_cluster_name"       { type = string }
variable "app_service_name"       { type = string }
variable "sla_worker_service_name" { type = string }
variable "rds_primary_id"         { type = string }
variable "redis_replication_group_id" { type = string }
variable "sqs_queue_names"        { type = list(string); default = [] }
variable "sqs_dlq_names"          { type = list(string); default = [] }

variable "sla_breach_alarm_threshold" {
  description = "SLA breaches per hour before alerting"
  type        = number
  default     = 5
}

variable "human_review_queue_alarm_threshold" {
  description = "Number of pending human reviews before alerting"
  type        = number
  default     = 20
}

variable "tags" { type = map(string); default = {} }
