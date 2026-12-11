variable "name"        { type = string }
variable "alb_arn"     { type = string }
variable "aws_region"  { type = string }
variable "alarm_sns_arns" { type = list(string); default = [] }

variable "rate_limit_per_ip_per_5min" {
  type    = number
  default = 2000
}

variable "rate_limit_per_user_per_5min" {
  type    = number
  default = 500
}

variable "blocked_country_codes" {
  type    = list(string)
  default = []
}

variable "blocked_requests_alarm_threshold" {
  type    = number
  default = 500
}

variable "tags" { type = map(string); default = {} }
