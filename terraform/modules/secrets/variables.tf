variable "name"                      { type = string }
variable "aws_account_id"            { type = string }
variable "recovery_window_days"      { type = number; default = 7 }
variable "enable_deletion_protection" { type = bool; default = true }
variable "tags"                      { type = map(string); default = {} }
