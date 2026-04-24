/**
 * Optimis tag module — drop into your Terraform to tag every resource with the
 * commit SHA that applied it. Enables Bucket A (IaC) attribution per
 * docs/plans/attribution-engine.md §2.
 *
 * Usage:
 *
 *   module "optimis_tags" {
 *     source      = "optimis-labs/optimis-tags/aws"  # or local path pre-split
 *     version     = "~> 1.0"
 *     commit_sha  = var.optimis_commit_sha           # set by GH Action
 *     environment = "prod"
 *     service     = "api"                            # optional
 *   }
 *
 *   provider "aws" {
 *     default_tags {
 *       tags = module.optimis_tags.tags
 *     }
 *   }
 *
 * TODO (Sprint 2): split this into its own repo `optimis-labs/terraform-optimis-tags`
 * and publish to the Terraform registry. Keep co-located with the action until then.
 */

locals {
  optimis_tags = merge(
    {
      "optimis:commit_sha"              = var.commit_sha
      "optimis:last_modified_by_commit" = var.commit_sha
    },
    var.created_by_commit != null ? { "optimis:created_by_commit" = var.created_by_commit } : {},
    var.environment != null ? { "optimis:environment" = var.environment } : {},
    var.service != null ? { "optimis:service" = var.service } : {},
    var.extra_tags,
  )
}
