variable "optimis_commit_sha" {
  type        = string
  description = "Set by the Optimis GitHub Action via TF_VAR_optimis_commit_sha. Locally: pass any string for plan/test."
}

variable "optimis_created_by_commit" {
  type        = string
  description = "Commit that originally created these resources. Set on first apply, lock thereafter (terraform import or manual state edit if changed)."
  default     = null
}

variable "image_tag" {
  type        = string
  description = "nginx image tag — bumped per deploy to exercise Bucket B (Split Cost Allocation Data)."
  default     = "1.27-alpine"
}
