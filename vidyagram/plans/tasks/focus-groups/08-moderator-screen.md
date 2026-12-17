# Moderator screen

Status: `done` (admin af47f0f1 on `feat/vg-focus-groups`; not pushed; browser check moved to task 10 step 3)
**Type**: AFK
**Blocked by**: 07
**Repo**: Admin (`quicktricks-admin`, branch `vidyagram-admin`)

## What to build

The Focus Groups screen in the VG admin panel. Spec § "Moderator screen (admin)". Read
`reference/coding-standards.md` (system-brain) first.

- Fresh worktree `~/Projects/worktrees/vg-focus-groups-admin`, branch `feat/vg-focus-groups` off
  `origin/vidyagram-admin`.
- `app/admin/focus-groups/page.tsx` → `components/admin/FocusGroupsDashboard.tsx`; hooks in
  `hooks/api/use-focus-groups.ts` (`useFocusGroups`, `useFocusGroup`, `useHideFocusGroup`, `useUnhideFocusGroup`,
  `useRenameFocusGroup`, `useDeleteFocusGroup`, plus `isPermissionDenied` as in `use-banned-users.ts`).
- Copy the Blocked Users screen (`components/admin/BannedUsersDashboard.tsx`): `DataTable`, debounced search
  ("Search by name or invite code"), filters (Visibility: All / Public / Private; Hidden: All / Hidden / Shown;
  Deleted: Hide deleted / Include / Only deleted), page size 20.
- Columns: Name (with badges Private, Hidden, Renamed by moderator, Deleted), Members, Group admin, Created,
  Actions.
- Actions: **View** (sheet: description, members with photo, name, role, joined; no focus numbers), **Hide** /
  **Unhide**, **Rename** (dialog with the server's error shown inline), **Delete** (confirm naming the group and its
  member count: members lose the group and this can't be undone here). Deleted rows show no actions.
- Register `focus-groups` in all three lists: `components/Sidebar.tsx` `navigationItems` ("Focus Groups"),
  `lib/permissions.ts` `ALL_SCREEN_KEYS`, `components/admin/AdminForm.tsx` `SCREEN_GROUPS`.

## Acceptance criteria

- [ ] With a local backend (07): list, search by name and by code, each filter, view, hide, unhide, rename (good and
      blocked word), delete with confirm — all work and the table refreshes.
- [ ] An admin without the screen doesn't see it in the sidebar and gets the house permission-denied state on the URL.
- [ ] The new key appears in the role form's checkboxes.
- [ ] Checked in a browser at desktop and phone width; dialogs don't overflow.
- [ ] `tsc` clean; the admin's tests show no new failures (`verify`).

## User stories covered

10
