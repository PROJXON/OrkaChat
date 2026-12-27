# Phases

| # | Phase | Status | Depends on |
|---|---|---|---|
| 01 | [Technical choices and security design](done/phase-01-technical-choices/README.md) | Done | none |
| 02 | [Project setup](done/phase-02-project-setup/README.md) | Done | 01 |
| 03 | [Sign-in and people](done/phase-03-sign-in-and-people/README.md) | Done | 02 |
| 04 | [Message service](done/phase-04-message-service/README.md) | Done | 03 |
| 05 | [Encryption core](done/phase-05-encryption-core/README.md) | Done | 04 |
| 06 | [Direct message screens](done/phase-06-direct-messages/README.md) | Done | 05 |
| 07 | [Widget and docked bar](done/phase-07-widget/README.md) | Done | 06 |
| 08 | [Conversation windows](done/phase-08-conversation-windows/README.md) | Done | 07 |
| 09 | [New devices and recovery](done/phase-09-new-device-and-recovery/README.md) | Done | 06 |
| 10 | [Devices and verification](done/phase-10-devices-and-verification/README.md) | Done | 09 |
| 11 | [Group chats](done/phase-11-group-chats/README.md) | Done | 08, 10 |
| 12 | [Channel service](done/phase-12-channel-service/README.md) | Done | 11 |
| 13 | [Channel screens](done/phase-13-channel-screens/README.md) | Done | 12 |
| 14 | [Turn encryption on or off](done/phase-14-encryption-switch/README.md) | Done | 13 |
| 15 | [Rich messages](done/phase-15-rich-messages/README.md) | Done | 14 |
| 16 | [Live status](done/phase-16-live-status/README.md) | Done | 13 |
| 17 | [Message search](done/phase-17-message-search/README.md) | Done | 15 |
| 18 | [File storage and encrypted files](done/phase-18-encrypted-files/README.md) | Done | 14 |
| 19 | [Files in unencrypted chats](done/phase-19-shared-drive-files/README.md) | Done | 18 |
| 20 | [Tag Drive files](done/phase-20-drive-tagging/README.md) | Done | 18 |
| 21 | [Notifications](done/phase-21-notifications/README.md) | Done | 15 |
| 22 | [Safety and reports](done/phase-22-safety-and-reports/README.md) | Done | 15, 20 |
| 22a | [Server cleanup](done/phase-22a-server-cleanup/README.md) | Done | 22 |
| 22b | [Screen cleanup](done/phase-22b-screen-cleanup/README.md) | Done | 22 |
| 22c | [Immediate sign-out](done/phase-22c-immediate-sign-out/README.md) | Done | 22a, 22b |
| 22d | [Caching and speed](done/phase-22d-caching/README.md) | Done | 22c |
| 22e | [Fit Cloudflare's free plan](done/phase-22e-free-deployment/README.md) | Done | 22d |
| 23 | [Security review](done/phase-23-security-review/README.md) | Done | 16, 17, 19, 21, 22, 22e |
| 24 | [Connect the Orka apps](done/phase-24-connect-orka-apps/README.md) | Done | 23 |
| 25 | [Remove OrkaHR's team chat (move skipped)](done/phase-25-orkahr-chat-move/README.md) | Done | 24 |
| 25a | [UI audit and OrkaChat sweep](done/phase-25a-ui-standard/README.md) | Done | 25 |
| 25b | [Help, FAQs and developer docs](done/phase-25b-help-and-docs/README.md) | Done | 25a |
| 25c | [UI sweep of OrkaAria and OrkaAuth](done/phase-25c-ui-aria-auth/README.md) | Done | 25a |
| 25d | [UI sweep of OrkaHR](done/phase-25d-ui-hr/README.md) | Done | 25c |
| 25e | [UI sweep of OrkaVault](done/phase-25e-ui-vault/README.md) | Done | 25b, 25d |
| 25f | [Repository README](done/phase-25f-readme/README.md) | Done | 25b |
| 26 | [Go live on Cloudflare](phase-26-go-live/README.md) | In progress | all others |

Status: Planned, In progress, Built (awaiting verify), Done.
Folders: `phase-NN-<slug>/README.md`; inserted phases get a letter (`phase-03a-<slug>`), never a renumber. Verified phases move to `done/`.
