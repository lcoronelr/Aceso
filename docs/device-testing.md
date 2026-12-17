# Device testing

Run on actual target phones using HTTPS and synthetic data. Browser emulation alone does
not verify a physical camera, focus, permissions, or performance at a gate.

- Try resident invitation creation, sharing, and revocation on small screens.
- Open registration links in a fresh browser with no account; verify readable forms and QR.
- Allow and deny camera permission. Confirm recovery instructions and manual lookup remain usable.
- Scan in bright and dim light; try small screens, printed passes, and repeated scans.
- Confirm scanning alone never admits, and double confirmation cannot consume a single-use pass twice.
- Test revoked, expired, blocked, and wrong-community passes.
- Disconnect network access; confirm errors do not imply admission. Follow the manual gate procedure.
- Switch applications, lock/unlock the phone, and reopen the scanner. Check session recovery.
- Test keyboard navigation, readable contrast, validation errors, and touch targets.

Record device/browser versions, test outcomes, and reproducible problems without including
real visitor data, raw pass links, or credentials in public reports.
