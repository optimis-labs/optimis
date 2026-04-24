# optimis-tags (Terraform module)

Drop-in Terraform module that wires the `optimis:commit_sha` tag into every
AWS resource your Terraform manages. This is what unlocks **Bucket A
(IaC-driven) attribution** — see
[docs/plans/attribution-engine.md §2](../../docs/plans/attribution-engine.md).

## Why

Without a commit SHA tag on the resource, AWS CUR rows can't be traced back
to the commit that caused them. Tagging at apply time is the cleanest way to
guarantee provenance.

## Usage

```hcl
module "optimis_tags" {
  source      = "../action/terraform-module"   # or registry path post-Sprint-2
  commit_sha  = var.optimis_commit_sha          # populated by GH Action
  environment = "prod"
  service     = "api"
}

provider "aws" {
  default_tags {
    tags = module.optimis_tags.tags
  }
}
```

Wire your GH workflow so it sets `TF_VAR_optimis_commit_sha=${{ github.sha }}`
before `terraform apply`. The Optimis action (record mode) does this automatically
when `inject_tags: true` (default).

## Sprint 2

This module will be split into its own repo `optimis-labs/terraform-optimis-tags`
and published to the Terraform Registry. Co-located here for now so Sprint 1
customers can consume it without another repo.
