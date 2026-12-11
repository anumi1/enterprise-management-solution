output "primary_endpoint_address" {
  value = aws_elasticache_replication_group.main.primary_endpoint_address
}
output "reader_endpoint_address" {
  value = aws_elasticache_replication_group.main.reader_endpoint_address
}
output "replication_group_id" {
  value = aws_elasticache_replication_group.main.id
}
output "port" {
  value = 6379
}
output "auth_token_secret_arn" {
  value = aws_secretsmanager_secret.redis_auth.arn
}
output "kms_key_arn" {
  value = aws_kms_key.cache.arn
}
