# Tag Drive files
Date: 2026-12-26 · Phase: 20

## Why
People need to point to existing Drive files without copying them or showing their details to the wrong people.

## Gotchas
- Drive's `in parents` search covers direct children only, so subfolders are listed first.
- Searching inside a folder the service account can't open fails the whole request, so each listed folder is looked up first.
- Files in a Shared Drive have no owner; cards show "Shared drive" instead.

## Follow-ups
- Search found nothing in an added Shared Drive: Google's default search covers only files the account has opened or been given, so each Shared Drive is now searched by its ID.
- Opening a dialog to tag was slow: typing @ now finds files and folders too, with an animated wait because Drive answers slowly.
- The picker for who can see a folder was empty: groups were only known through synced people, so OrkaAuth got a list of all org groups (its migration `20270116000000` and `external` function must be deployed).
- `npm run dev` never runs the scheduled sync: open `/cdn-cgi/handler/scheduled` after group changes.
- The picker was tedious, and leaving it empty silently meant everyone: admins now search one list and must choose Everyone or Specific people for something new.
- These follow-ups were not type-checked when written.
