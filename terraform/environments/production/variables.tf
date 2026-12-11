variable "aws_region"  { type = string; default = "us-east-1" }
variable "root_domain" { type = string }
variable "github_org"  { type = string }
variable "github_repo" { type = string }

variable "db_password"       { type = string; sensitive = true }
variable "redis_auth_token"  { type = string; sensitive = true }

variable "ses_sender_email" { type = string }
variable "alert_emails"     { type = list(string) }

variable "app_image_tag" {
  description = "Docker image tag to deploy — set by CI/CD pipeline"
  type        = string
}
