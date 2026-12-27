# Project setup
Date: 2026-12-24 · Phase: 02

## Why
Later phases need a running Worker, database and page shell that match OrkaAria.

## Gotchas
- `database_id` in `wrangler.jsonc` is a placeholder: create the production database and paste its ID before the first deploy.
- No address is set yet, and `workers_dev` is off, so a deploy is not reachable until one is added.
