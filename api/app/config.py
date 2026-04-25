from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    supabase_url: str
    supabase_service_key: str
    supabase_jwt_secret: str = ""
    github_token: str = ""
    api_key: str = "dev-secret-key"
    environment: str = "development"

    # M4 — CUR ingestion. Optimis-side IAM user with read-only access to the
    # Acme CUR S3 bucket. Empty defaults so dev/test envs don't crash on import.
    optimis_acme_aws_access_key_id: str = ""
    optimis_acme_aws_secret_access_key: str = ""
    optimis_acme_aws_region: str = "us-east-1"
    cron_secret: str = ""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
