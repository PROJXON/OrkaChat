# Screen cleanup
Date: 2026-12-26 · Phase: 22b

## Why
The browser files had grown past 300 lines and repeated the same dialog, error and loading code. Caching goes on top of them next, so they were simplified first.

## Gotchas
The parts of the chat store refer to each other before they are all created, so they only do so inside functions. Calling one while the store is being set up breaks the page.
