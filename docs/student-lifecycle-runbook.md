# Student academic lifecycle operations

The authenticated Control Center exposes lifecycle commands only to staff assigned the separate `student.manage` permission within the student's college/department scope. The server repeats the permission and scope check inside the transaction. Every successful command appends a `student_academic_events` record and an audit event; the client cannot directly set academic status or year.

## Supported commands

| Event | Required current state | Result |
|---|---|---|
| ADMITTED | PENDING, identity verified, cohort assigned | ACTIVE, year 1, admission date recorded |
| PROMOTED | ACTIVE, below programme duration | Advances one year only after all core courses for the current year are completed and no registrations remain outstanding |
| REPEATED | ACTIVE, academic year present | Keeps the current year and records the approved repeat decision |
| FROZEN | ACTIVE | SUSPENDED |
| REACTIVATED | SUSPENDED | ACTIVE |
| TRANSFERRED | ACTIVE | Moves to an active cohort in the same programme and curriculum only; cross-programme or curriculum changes require credit mapping and are blocked |
| WITHDRAWN | ACTIVE or SUSPENDED | WITHDRAWN; currently registered courses are dropped in the same transaction |
| GRADUATED | ACTIVE, final programme year reached | GRADUATED only after all core curriculum courses are recorded COMPLETED and no registrations remain outstanding |

Every command requires an effective date, reason code and administrative reason. The event history is append-only through this workflow.

## Operational boundaries

- Admission requires the identity profile to have a verified timestamp. This does not itself perform identity verification.
- Promotion and graduation depend on approved curriculum mappings and course registrations being complete and accurate.
- Graduation currently checks core courses in the assigned curriculum; it does not calculate credit-hour awards, elective requirements, GPA, internship or external accreditation conditions. The university must complete those clearance rules before relying on this as a final degree-award workflow.
- Transfer is intentionally limited to the same programme and curriculum. Cross-programme transfer requires a separate credit-mapping and approval workflow.
- The event reason is stored for authorized administrative review; plaintext identity documents and national identifiers are not included.
- The `student.manage` permission is not automatically granted to roles. A university role administrator must assign it deliberately.
