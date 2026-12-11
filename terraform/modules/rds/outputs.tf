output "primary_endpoint"     { value = aws_db_instance.primary.endpoint }
output "primary_address"      { value = aws_db_instance.primary.address }
output "replica_endpoints"    { value = aws_db_instance.replica[*].endpoint }
output "replica_addresses"    { value = aws_db_instance.replica[*].address }
output "db_name"              { value = aws_db_instance.primary.db_name }
output "port"                 { value = aws_db_instance.primary.port }
output "kms_key_arn"          { value = aws_kms_key.rds.arn }
output "primary_identifier"   { value = aws_db_instance.primary.identifier }
