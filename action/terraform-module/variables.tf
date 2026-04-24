variable "commit_sha" {
  description = "Commit SHA that applied this Terraform. Populated by the Optimis GitHub Action."
  type        = string
}

variable "created_by_commit" {
  description = "Commit SHA that originally created the resource. Optional; only set on first create."
  type        = string
  default     = null
}

variable "environment" {
  description = "Deploy environment (prod, staging, etc.)."
  type        = string
  default     = null
}

variable "service" {
  description = "Logical service name (matches `.optimis.yml`). Optional."
  type        = string
  default     = null
}

variable "extra_tags" {
  description = "Additional tags to merge in, e.g. { Team = \"payments\" }."
  type        = map(string)
  default     = {}
}
