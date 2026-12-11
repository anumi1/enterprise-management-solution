variable "name"              { type = string }
variable "subnet_ids"        { type = list(string) }
variable "security_group_id" { type = string }
variable "db_name"           { type = string; default = "casemanager" }
variable "db_username"       { type = string; default = "caseadmin" }
variable "db_password"       { type = string; sensitive = true }
variable "alarm_sns_arns"    { type = list(string); default = [] }

variable "instance_class" {
  type    = string
  default = "db.t3.medium"
}

variable "replica_instance_class" {
  type    = string
  default = "db.t3.medium"
}

variable "allocated_storage_gb" {
  type    = number
  default = 50
}

variable "max_allocated_storage_gb" {
  type    = number
  default = 200
}

variable "replica_count" {
  type    = number
  default = 1
}

variable "multi_az" {
  type    = bool
  default = true
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "backup_retention_days" {
  type    = number
  default = 14
}

variable "tags" {
  type    = map(string)
  default = {}
}
