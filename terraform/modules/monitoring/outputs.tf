output "critical_sns_arn"  { value = aws_sns_topic.critical.arn }
output "warning_sns_arn"   { value = aws_sns_topic.warning.arn }
output "dashboard_name"    { value = aws_cloudwatch_dashboard.main.dashboard_name }
output "alarm_sns_arns"    { value = [aws_sns_topic.critical.arn, aws_sns_topic.warning.arn] }
