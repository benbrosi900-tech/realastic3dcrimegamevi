# VI Launcher – Admin (live updates)

- `admin.key`   → the ADMIN KEY (keep it secret). Paste it in Launcher → Settings → Admin access.
- `public.json` → public key embedded in the launcher (clients verify every live patch with it).
- `publish.mjs` → CLI to publish live updates to all users:

    node admin/publish.mjs fetch
    node admin/publish.mjs set tuning.payoutMult=2 "announcement.text=Double cash weekend!" announcement.kind=event
    node admin/publish.mjs publish            # publishes admin/live.json
    node admin/publish.mjs clear              # back to defaults for everyone
