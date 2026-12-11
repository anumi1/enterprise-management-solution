variable "name"              { type = string }
variable "subnet_ids"        { type = list(string) }
variable "security_group_id" { type = string }
variable "auth_token"        { type = string; sensitive = true }
variable "alarm_sns_arns"    { type = list(string); default = [] }

variable "node_type" {
  type    = string
  default = "cache.t3.medium"
}

variable "num_node_groups" {
  description = "Number of shards (1 = no sharding, 2+ = cluster mode)"
  type        = number
  default     = 1
}

variable "replicas_per_shard" {
  type    = number
  default = 1
}

variable "multi_az" {
  type    = bool
  default = true
}

variable "snapshot_retention_days" {
  type    = number
  default = 3
}

variable "tags" {
  type    = map(string)
  default = {}
}
