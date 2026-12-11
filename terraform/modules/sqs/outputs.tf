output "queue_urls" {
  value = { for k, q in aws_sqs_queue.main : k => q.url }
}
output "queue_arns" {
  value = { for k, q in aws_sqs_queue.main : k => q.arn }
}
output "dlq_arns" {
  value = { for k, q in aws_sqs_queue.dlq : k => q.arn }
}
output "all_queue_arns" {
  value = values(aws_sqs_queue.main)[*].arn
}
output "queue_names" {
  value = { for k, q in aws_sqs_queue.main : k => q.name }
}
output "dlq_names" {
  value = { for k, q in aws_sqs_queue.dlq : k => q.name }
}
output "kms_key_arn" {
  value = aws_kms_key.sqs.arn
}
