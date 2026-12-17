# Customize Acceso

Start with a working local demo, then change one layer at a time.

| Change                           | Files / interface                                                   |
| -------------------------------- | ------------------------------------------------------------------- |
| Product text and language        | `apps/web/src/i18n/dictionaries/` and `get-dictionary.ts`           |
| Branding                         | `BrandMark.tsx`, app layout, icons, web manifest, and global styles |
| Installation contact and notices | `apps/web/src/legal/`                                               |
| Community settings               | `/admin/settings` and organization policy validation                |
| Forms and request validation     | `packages/validation/src/`                                          |
| API contracts                    | `packages/types/src/`                                               |
| Features and data access         | `apps/api/src/<domain>/`                                            |
| Database model                   | `packages/database/prisma/schema.prisma` and a new migration        |
| Email delivery                   | Notification provider interface and module factory                  |

Both dictionaries must expose the same keys. Update notice version constants in
`packages/validation/src/legal.ts` whenever notice text changes. Replace operator
placeholders and specify retention and handling procedures before accepting real data.

For a single community, create it once with the installation administrator, then use
the community-admin portal day to day. You do not need to remove organization scoping.
It prevents accidental data mixing and makes future extensions easier.

Add a feature through validation → API service/controller → shared response type → UI.
Keep authorization in the server. Test cross-community and wrong-role requests,
not only the successful screen interaction. Add migrations rather than editing already
applied migration files.

The application currently signs users in with passwords. Replacing that with passkeys
or another identity system is a separate authentication project, not a branding change.
The setup removes shared/default credentials; it does not bypass authentication.
