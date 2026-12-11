aws_region  = "us-east-1"
root_domain = "example.com"        # replace with actual domain
github_org  = "your-org"           # replace with GitHub org
github_repo = "case-management"    # replace with repo name

ses_sender_email = "notifications@staging.example.com"
alert_emails     = ["platform-team@example.com"]

# db_password and redis_auth_token supplied via CI/CD environment secrets
# Never commit secrets to this file
