output "secrets_kms_key_arn"        { value = aws_kms_key.secrets.arn }
output "s3_kms_key_arn"             { value = aws_kms_key.s3.arn }
output "attachments_bucket_arn"     { value = aws_s3_bucket.attachments.arn }
output "attachments_bucket_name"    { value = aws_s3_bucket.attachments.bucket }
output "artifacts_bucket_arn"       { value = aws_s3_bucket.artifacts.arn }
output "artifacts_bucket_name"      { value = aws_s3_bucket.artifacts.bucket }
output "secrets_arn_prefix" {
  value = "arn:aws:secretsmanager:${data.aws_region.current.name}:${var.aws_account_id}:secret:${var.name}"
}

data "aws_region" "current" {}
