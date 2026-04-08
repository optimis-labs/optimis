# Optimis Teaching Note For Future AI

This note is not a product spec. It is a teaching-oriented explanation for future AI assistants so they can explain the Optimis pipeline back to Carl clearly and without collapsing important distinctions.

## The main confusion to avoid

Do not blur these into one thing:
- AWS services
- AWS resource tags
- Optimis internal service IDs
- repo path ownership

They are different layers.

## The shortest correct explanation

Optimis joins two worlds at the service layer:

1. **AWS billing world**
   AWS CUR gives billing rows and AWS product/resource information.

2. **Code-change world**
   GitHub/CI gives commits, PRs, and changed files.

Optimis maps both of those to the same internal `service_id`.

That shared `service_id` is the bridge.

## Definitions

### 1. AWS service

These are AWS product names like:
- `AWSLambda`
- `AmazonRDS`
- `AmazonS3`
- `AmazonApiGateway`

AWS gives these automatically in billing data.

They answer:
- "What AWS product generated this cost?"

They do **not** answer:
- "Which app/service in the customer's architecture owns this cost?"

### 2. AWS resource tag

This is a custom key/value label attached to an AWS resource by the user or by infrastructure code.

Example:

```text
costcast:service = product-catalog
```

This is **not** an AWS product name.
This is **custom organizational metadata**.

It answers:
- "Which internal service does this resource belong to?"

AWS supports tagging natively, but AWS does not invent business meanings like `product-catalog` or `auth`. The user defines those values.

### 3. Optimis internal `service_id`

This is Optimis's own identifier for a service.

Examples:
- `product-catalog`
- `order-service`
- `inventory-service`
- `auth-service`

This is the ID stored in Optimis tables like `cost_records.service_id`.

It is not an AWS service.
It is not automatically discovered from nowhere.
It is Optimis's internal service model.

### 4. `repo_paths`

This is the code-ownership mapping.

Example:

```json
{
  "service_id": "product-catalog",
  "repo_paths": ["lambdas/products/"]
}
```

Meaning:
- if a commit changes files under `lambdas/products/`
- Optimis maps that commit to `service_id = product-catalog`

This is for the **code side**, not the AWS billing side.

### 5. `aws_tags`

This is the billing-ownership mapping.

Example:

```json
{
  "service_id": "product-catalog",
  "aws_tags": {
    "costcast:service": "product-catalog"
  }
}
```

Meaning:
- if a CUR row contains a matching tag value
- Optimis maps that billing row to `service_id = product-catalog`

This is for the **AWS billing side**, not the code side.

## The core contract

The service contract is a lookup table that says:

- when AWS billing shows this tag, map it to this service
- when GitHub/CI shows files in these paths, map them to this service

Example:

```json
[
  {
    "service_id": "product-catalog",
    "display_name": "Product Catalog",
    "aws_tags": { "costcast:service": "product-catalog" },
    "repo_paths": ["lambdas/products/"]
  },
  {
    "service_id": "order-service",
    "display_name": "Order Service",
    "aws_tags": { "costcast:service": "order-service" },
    "repo_paths": ["lambdas/orders/"]
  },
  {
    "service_id": "inventory-service",
    "display_name": "Inventory Service",
    "aws_tags": { "costcast:service": "inventory-service" },
    "repo_paths": ["lambdas/inventory/"]
  }
]
```

This contract is the bridge between AWS billing and git history.

## What Optimis does not do

Future AI should explain this clearly:

Optimis does **not** magically know what to tag.

Optimis does **not** infer raw AWS resource ownership from nothing.

Some upstream system has to define ownership first:
- manual AWS tagging
- infra-defined tagging in Terraform/CDK
- a mapping file maintained by the user

Optimis then **reads and uses** that ownership model consistently.

## Where ownership should live

For the Acme demo:

- the **AWS-side ownership model** should live in `acme-demo`, because that repo owns the deployed AWS resources
- the **Optimis-side service registry** should mirror that ownership model so the dashboard/API can use it

That means:
- `acme-demo` is the right place to apply real AWS tags
- Optimis is the right place to ingest, normalize, store, and render the resulting cost data

## The two pipelines

### Billing pipeline

```text
AWS resources
  -> CUR rows
  -> map row to internal service_id
  -> write normalized cost_records
  -> dashboard shows service costs
```

### Code-change pipeline

```text
GitHub/CI commit or PR
  -> changed files
  -> map files to internal service_id using repo_paths
  -> write service_changes / commits
  -> dashboard shows commits touching that service
```

### The join

Both pipelines meet at the same `service_id`.

Then Optimis can say:
- this cost belongs to Product Catalog
- this commit touched Product Catalog
- therefore this commit is a candidate explanation for Product Catalog cost movement

## Concrete example

### Example CUR row

```json
{
  "lineItem/ProductCode": "AWSLambda",
  "lineItem/UnblendedCost": "0.0021",
  "resourceTags/user:costcast:service": "product-catalog"
}
```

Optimis reads:
- AWS product = `AWSLambda`
- service ownership tag = `product-catalog`

It maps that row to:

```json
{
  "service_id": "product-catalog",
  "resource_type": "AWSLambda",
  "amount_usd": 0.0021
}
```

### Example commit

Changed files:

```json
[
  "lambdas/products/handler.py"
]
```

Optimis checks `repo_paths` and maps the commit to:

```json
{
  "service_id": "product-catalog"
}
```

That is the connection.

## Shared resources caveat

Future AI must not oversimplify this:

simple tag matching works best for **directly owned resources**.

It does not fully solve **shared resources** such as:
- shared RDS
- shared API Gateway
- shared VPC/NAT/networking
- shared S3 bucket

For shared resources, Optimis needs either:
- a shared bucket/category
- a manual split
- or a more advanced allocation rule

For demo v1, it is acceptable to:
- attribute clearly owned costs directly
- and treat ambiguous shared costs separately

## Current state as of 2026-04-08

Future AI should know the current state:

- Optimis has a real dashboard/API shell
- Optimis currently lacks a real CUR parser / importer path
- `acme-demo` documents intended `costcast:service` tags
- `acme-demo` does **not yet actually apply those AWS tags in CDK**
- the downloaded CUR is real, but the sampled file has near-zero net cost and no usable service tags

Therefore the immediate plan is:

1. manually transform the current CUR according to the Acme service contract
2. ingest the transformed data into Optimis
3. in parallel, add real AWS tags in `acme-demo`
4. later replace the manual transform with real tagged CUR ingestion

## How to explain this to Carl later

If Carl asks again, future AI should explain it like this:

1. AWS gives raw billing truth.
2. GitHub/CI gives raw code-change truth.
3. Optimis must map both to the same internal service registry.
4. AWS tags are custom labels defined by the user, not AWS product names.
5. `repo_paths` maps commits to services.
6. `aws_tags` maps billing rows to services.
7. Both land on `service_id`.
8. That is how Optimis connects cost to code.

Keep the explanation concrete and example-driven. Do not answer at a vague marketing level.
