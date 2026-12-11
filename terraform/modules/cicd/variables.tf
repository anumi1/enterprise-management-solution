variable "name"              { type = string }
variable "kms_key_arn"       { type = string }
variable "codedeploy_role_arn" { type = string }
variable "ecs_cluster_name"  { type = string }
variable "app_service_name"  { type = string }
variable "https_listener_arn"      { type = string }
variable "https_test_listener_arn" { type = string }
variable "blue_target_group_name"  { type = string }
variable "green_target_group_name" { type = string }
variable "rollback_alarm_names"    { type = list(string); default = [] }
variable "deployment_notification_emails" { type = list(string); default = [] }

variable "service_names" {
  type    = list(string)
  default = ["app-server", "sla-worker", "notification-worker", "kb-indexer"]
}

variable "create_staging_deployment_group" {
  type    = bool
  default = true
}

variable "tags" { type = map(string); default = {} }
