# Optimis prod DB shapes — snapshot

All public tables (14): alembic_version, commit_attributions, commits, connected_aws_accounts, connected_repos, cost_records, deploys, org_members, organizations, pr_estimates, resource_costs, service_changes, services, waitlist

## commits
| column | type | null |
|---|---|---|
| `sha` | text | NO |
| `author` | text | NO |
| `repo` | text | NO |
| `branch` | text | NO |
| `pr_number` | integer | YES |
| `merged_at` | timestamp with time zone | YES |
| `message` | text | NO |
| `org_id` | text | YES |
| `deployed_at` | timestamp with time zone | YES |
| `author_email` | text | YES |

**Row count:** 68
**Acme rows:** 18

**Sample rows:**
```
sha: 546dae7fb7c2f0c1f580dcd3445786aa21410274
author: bsinek
repo: optimis-labs/acme-demo
branch: main
pr_number: None
merged_at: None
message: feat(ecs): expand to 3 services with 2 tasks each for Bucket B split allocation
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
deployed_at: 2026-04-26 20:28:10.152947+00:00
author_email: None
```
```
sha: 58c4042721ea787f1ae94720b472d02d573b5121
author: bsinek
repo: optimis-labs/acme-demo
branch: main
pr_number: None
merged_at: 2026-04-05 23:57:35+00:00
message: fix: handle Decimal JSON serialization in all Lambda
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
deployed_at: 2026-04-20 16:00:00+00:00
author_email: bsinek2024@gmail.com
```

## deploys
| column | type | null |
|---|---|---|
| `id` | text | NO |
| `org_id` | text | YES |
| `commit_sha` | text | NO |
| `repo` | text | NO |
| `branch` | text | NO |
| `pr_number` | integer | YES |
| `deployed_at` | timestamp with time zone | NO |
| `services_touched` | jsonb | YES |
| `iac_changes` | jsonb | YES |
| `deployed_resources` | jsonb | YES |
| `bucket_a_estimate_usd` | numeric | YES |
| `tags_applied` | boolean | NO |
| `created_at` | timestamp with time zone | NO |

**Row count:** 7
**Acme rows:** 6

**Sample rows:**
```
id: 17bce19d-6a12-4adf-b053-b679a7ac30d2
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
commit_sha: 6c9c49d8c12bdbb4b7572531483c0490ae826495
repo: optimis-labs/acme-demo
branch: main
pr_number: None
deployed_at: 2026-04-25 21:50:53.701506+00:00
services_touched: ['inventory-service', 'order-service', 'product-catalog']
iac_changes: [{'to': None, 'from': None, 'name': 'AWS679f53fac002430cb0da5b7982bd22872D164C4C', 'action': 'create', 'attribute': None...
deployed_resources: [{'id': 'AcmeStore-AWS679f53fac002430cb0da5b7982bd22872D164-pUdReR3cwKmf', 'type': 'lambda', 'region': 'us-east-1', 'acc...
bucket_a_estimate_usd: 0.00
tags_applied: True
created_at: 2026-04-25 21:50:54.895056+00:00
```
```
id: 73224194-ddc8-4e66-8db6-8b1e58c1783b
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
commit_sha: 6c9c49d8c12bdbb4b7572531483c0490ae826495
repo: optimis-labs/acme-demo
branch: main
pr_number: None
deployed_at: 2026-04-25 21:52:31.370584+00:00
services_touched: ['inventory-service', 'order-service', 'product-catalog']
iac_changes: [{'to': None, 'from': None, 'name': 'AWS679f53fac002430cb0da5b7982bd22872D164C4C', 'action': 'create', 'attribute': None...
deployed_resources: [{'id': 'AcmeStore-AWS679f53fac002430cb0da5b7982bd22872D164-pUdReR3cwKmf', 'type': 'lambda', 'region': 'us-east-1', 'acc...
bucket_a_estimate_usd: 0.00
tags_applied: True
created_at: 2026-04-25 21:52:31.869882+00:00
```

## commit_attributions
| column | type | null |
|---|---|---|
| `id` | text | NO |
| `org_id` | text | YES |
| `commit_sha` | text | YES |
| `resource_id` | text | NO |
| `hour` | timestamp with time zone | NO |
| `cost_delta_usd` | numeric | NO |
| `method` | text | NO |
| `confidence` | text | NO |
| `bucket` | text | NO |
| `plausible_candidates` | jsonb | YES |
| `created_at` | timestamp with time zone | NO |

**Row count:** 460
**Acme rows:** 460

**Sample rows:**
```
id: 5e6583b3-1626-4aa9-8bc4-1b57315fe1c3
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
commit_sha: None
resource_id: acme-store-cur
hour: 2026-04-23 23:00:00+00:00
cost_delta_usd: -0.000010
method: organic
confidence: N/A
bucket: C
plausible_candidates: []
created_at: 2026-04-26 20:38:52.058569+00:00
```
```
id: 85f358bf-f171-454d-a466-70ecb2f134e4
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
commit_sha: None
resource_id: acme-store-cur
hour: 2026-04-24 00:00:00+00:00
cost_delta_usd: 0.000010
method: organic
confidence: N/A
bucket: C
plausible_candidates: []
created_at: 2026-04-26 20:38:52.058569+00:00
```

## services
| column | type | null |
|---|---|---|
| `id` | text | NO |
| `name` | text | NO |
| `team` | text | NO |
| `repo_paths` | jsonb | YES |
| `aws_tags` | jsonb | YES |
| `cost_baseline` | numeric | YES |
| `created_at` | timestamp with time zone | NO |
| `org_id` | text | YES |

**Row count:** 43
**Acme rows:** 11

**Sample rows:**
```
id: demo::4eb37292-a2d4-4b24-ad53-8e27adedd2e3::acme--backend::payment-api
name: Payment API
team: Payments
repo_paths: ['backend/services/payments/', 'infra/modules/payments/']
aws_tags: [{'service': 'payments'}]
cost_baseline: 7819.74
created_at: 2026-04-20 20:04:56.225128+00:00
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
```
```
id: demo::4eb37292-a2d4-4b24-ad53-8e27adedd2e3::acme--backend::media-pipeline
name: Media Pipeline
team: Platform
repo_paths: ['backend/services/media/', 'infra/jobs/media/']
aws_tags: [{'service': 'media'}]
cost_baseline: 4725.66
created_at: 2026-04-20 20:04:56.225128+00:00
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
```

## service_changes
| column | type | null |
|---|---|---|
| `id` | integer | NO |
| `commit_sha` | text | NO |
| `service_id` | text | NO |
| `files_changed` | jsonb | YES |
| `change_type` | text | NO |
| `estimated_delta_usd` | numeric | YES |
| `estimation_method` | text | YES |
| `confidence` | text | YES |
| `created_at` | timestamp with time zone | NO |

**Row count:** 25

**Sample rows:**
```
id: 1191
commit_sha: 546dae7fb7c2f0c1f580dcd3445786aa21410274
service_id: inventory-service
files_changed: []
change_type: infra
estimated_delta_usd: None
estimation_method: iac_plan
confidence: high
created_at: 2026-04-26 20:28:10.987081+00:00
```
```
id: 1192
commit_sha: 546dae7fb7c2f0c1f580dcd3445786aa21410274
service_id: order-service
files_changed: []
change_type: infra
estimated_delta_usd: None
estimation_method: iac_plan
confidence: high
created_at: 2026-04-26 20:28:10.987081+00:00
```

## cost_records
| column | type | null |
|---|---|---|
| `id` | integer | NO |
| `service_id` | text | NO |
| `date` | date | NO |
| `amount_usd` | numeric | NO |
| `resource_type` | text | NO |
| `usage_qty` | numeric | YES |
| `unit_cost` | numeric | YES |

**Row count:** 13507

**Sample rows:**
```
id: 45901
service_id: demo::3f38fed3-f62a-4807-933f-37d656df5e32::facebook--react::auth-service
date: 2026-01-04
amount_usd: 74.7819
resource_type: EC2
usage_qty: 2991.2800
unit_cost: 0.025000
```
```
id: 45902
service_id: demo::3f38fed3-f62a-4807-933f-37d656df5e32::facebook--react::auth-service
date: 2026-01-04
amount_usd: 47.5885
resource_type: RDS
usage_qty: 1903.5400
unit_cost: 0.025000
```

## resource_costs
| column | type | null |
|---|---|---|
| `account_id` | text | NO |
| `region` | text | NO |
| `resource_id` | text | NO |
| `hour` | timestamp with time zone | NO |
| `usage_type` | text | NO |
| `service_code` | text | YES |
| `cost_usd` | numeric | NO |
| `usage_qty` | numeric | YES |
| `commit_sha` | text | YES |
| `service_tag` | text | YES |
| `split_cost_usd` | numeric | YES |
| `split_resource_id` | text | YES |
| `created_at` | timestamp with time zone | NO |

**Row count:** 990

**Sample rows:**
```
account_id: 160631388992
region: global
resource_id: arn:aws:s3:::acme-store-cur
hour: 2026-04-23 23:00:00+00:00
usage_type: Global-Bucket-Hrs-FreeTier
service_code: AmazonS3
cost_usd: 0.000000
usage_qty: 0.001389
commit_sha: None
service_tag: None
split_cost_usd: None
split_resource_id: None
created_at: 2026-04-25 19:29:13.454993+00:00
```
```
account_id: 160631388992
region: us-east-1
resource_id: cdk-hnb659fds-assets-160631388992-us-east-1
hour: 2026-04-17 02:00:00+00:00
usage_type: Requests-Tier2
service_code: AmazonS3
cost_usd: 0.000001
usage_qty: 2.000000
commit_sha: None
service_tag: None
split_cost_usd: None
split_resource_id: None
created_at: 2026-04-25 19:29:13.454993+00:00
```

## connected_repos
| column | type | null |
|---|---|---|
| `id` | integer | NO |
| `org_id` | text | NO |
| `github_full_name` | text | NO |
| `github_default_branch` | text | YES |
| `connected_at` | timestamp with time zone | NO |

**Row count:** 3
**Acme rows:** 1

**Sample rows:**
```
id: 82
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
github_full_name: optimis-labs/acme-demo
github_default_branch: main
connected_at: 2026-04-25 22:58:24.850069+00:00
```

## connected_aws_accounts
| column | type | null |
|---|---|---|
| `id` | text | NO |
| `org_id` | text | NO |
| `aws_account_id` | text | NO |
| `role_arn` | text | YES |
| `cur_bucket` | text | NO |
| `cur_prefix` | text | NO |
| `cur_format` | text | NO |
| `regions` | jsonb | YES |
| `split_cost_allocation_enabled` | boolean | NO |
| `last_ingest_cursor` | timestamp with time zone | YES |
| `last_ingest_at` | timestamp with time zone | YES |
| `status` | text | NO |
| `created_at` | timestamp with time zone | NO |

**Row count:** 1
**Acme rows:** 1

**Sample rows:**
```
id: aws-160631388992
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
aws_account_id: 160631388992
role_arn: None
cur_bucket: acme-store-cur
cur_prefix: cur2/acme-cur-v2/data/
cur_format: parquet
regions: ['us-east-1']
split_cost_allocation_enabled: True
last_ingest_cursor: 2026-04-26 20:38:40.447313+00:00
last_ingest_at: 2026-04-26 20:38:41.671530+00:00
status: active
created_at: 2026-04-25 20:28:32.173419+00:00
```

## commit_attributions — by bucket × method
- bucket=A method=iac_create confidence=HIGH count=10
- bucket=C method=organic confidence=N/A count=450

### Sample bucket=A
```
id: b23e7cb9-598f-485a-a4dd-4630520ae734
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
commit_sha: 6c9c49d8c12bdbb4b7572531483c0490ae826495
resource_id: acmestore-imagesbucket1e86afb2-8wipfxi6uyik
hour: 2026-04-25 22:00:00+00:00
cost_delta_usd: 0.000101
method: iac_create
confidence: HIGH
bucket: A
plausible_candidates: []
created_at: 2026-04-26 20:38:52.058569+00:00
```

### Sample bucket=C
```
id: 5e6583b3-1626-4aa9-8bc4-1b57315fe1c3
org_id: 4eb37292-a2d4-4b24-ad53-8e27adedd2e3
commit_sha: None
resource_id: acme-store-cur
hour: 2026-04-23 23:00:00+00:00
cost_delta_usd: -0.000010
method: organic
confidence: N/A
bucket: C
plausible_candidates: []
created_at: 2026-04-26 20:38:52.058569+00:00
```
