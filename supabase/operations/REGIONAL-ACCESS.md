# TaskFlow 1.9 regional access

The [regional list](../../TaskFlow-Administrator-Plan.md#accounts-and-first-sign-in) has ten accounts. Use either `R13 dev` or `R13dev` for Region XIII, for example. On the website or Android 1.9, choose **Activate account or reset password**. Enter the account ID, private code and a new passphrase with at least 15 characters. Sign in again. Entering the initial value `password` with a regional ID opens the same activation screen. It never authenticates the user.

## Handing over an account

The agency operator verifies the person and their assigned region. From the repository root on the release Mac, use the production Supabase CLI session and Node to issue a code. Keep the files private. The operator script targets the TaskFlow production project and sends only the digest.

| Situation | Command |
| --- | --- |
| First release, once, while all ten accounts have never been activated | `node supabase/operations/issue-account-code.mjs --initial` |
| Expired or lost code for an unactivated region | `node supabase/operations/issue-account-code.mjs R13dev` |
| Approved handover of an activated region, immediately signs out its existing operator | `node supabase/operations/issue-account-code.mjs R13dev --recover-admin` |
| Staff recovery after the regional Administrator has started the reset | `node supabase/operations/issue-account-code.mjs EMPLOYEE_ID` |

Replace the example ID with the intended account. Open `~/Library/Application Support/TaskFlow Production/Access codes/` on the release Mac. Give only that person’s file to the verified recipient in private. A code expires in 30 minutes, after five incorrect attempts, when replaced or when used. Delete the file after handoff. Keep the entire directory off shared drives and out of Git.

## Staff management

In **Users**, filter by status or search for the person. Open **Actions → Edit User** for name, role, unit, office, email, designation, signatory, availability and photo. Select **Save changes** and enter your own password. Users confirm proposed email changes under **My profile** within 24 hours using their existing sign-in. The ID and region preserve account history. Assigning the Administrator role through the editor is disabled.

Use **Reset password** in the editor only after verifying the owner. It ends existing TaskFlow sessions and immediately disables their old password. Contact the agency operator to issue the code within 24 hours. If that window expires, request a new reset. The owner sets the new password. Google-only accounts recover through Google. **Sign out all devices** revokes TaskFlow sessions without changing a password.

Use **My profile → Settings → Developer tools** for regional activity and delivery checks. The exported summary excludes the activity log and identifying fields. A delivery acceptance count does not confirm that the alert appeared on a device.

## Release recovery

If access must be suspended, use a trusted database session to deactivate the affected Administrator rows and invalidate their codes and sessions together. This example suspends all ten accounts. Reissue codes individually after resolution.

```sql
begin;
update public."Users" set "AccountStatus"='Deactivated' where "Role"='Administrator';
delete from taskflow_private.recovery where staff in (select staff from taskflow_private.regional_admins);
delete from taskflow_private.sessions where staff in (select staff from taskflow_private.regional_admins);
commit;
```

Keep the additive schema and audit history. Restore the previous web deployment, unpublish Android build 10, then deliver a higher signed build to installed clients. Never roll back passwords or overwrite staff records with fixtures.
