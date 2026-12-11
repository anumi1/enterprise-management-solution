variable "name"                          { type = string }
variable "ecs_cluster_name"              { type = string }
variable "app_service_name"              { type = string }
variable "sla_worker_service_name"       { type = string }
variable "notification_worker_service_name" { type = string }
variable "alb_arn_suffix"                { type = string }
variable "target_group_arn_suffix"       { type = string }
variable "sla_queue_name"                { type = string }
variable "notification_queue_name"       { type = string }

variable "app_min_capacity"    { type = number; default = 2 }
variable "app_max_capacity"    { type = number; default = 20 }
variable "worker_min_capacity" { type = number; default = 1 }
variable "worker_max_capacity" { type = number; default = 10 }

variable "requests_per_task_target" {
  description = "Target ALB requests per ECS task for scaling"
  type        = number
  default     = 1000
}

variable "enable_scheduled_scaling" {
  description = "Enable scale-to-zero schedule (use for staging only)"
  type        = bool
  default     = false
}

variable "tags" { type = map(string); default = {} }
