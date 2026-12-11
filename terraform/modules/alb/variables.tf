variable "name"                    { type = string }
variable "vpc_id"                  { type = string }
variable "public_subnet_ids"       { type = list(string) }
variable "alb_security_group_id"   { type = string }
variable "domain_name"             { type = string }
variable "alarm_sns_arns"          { type = list(string); default = [] }
variable "enable_deletion_protection" { type = bool; default = true }
variable "tags"                    { type = map(string); default = {} }
