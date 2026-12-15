## AGENTS.md

## General Guidelines
0. Empty states must follow the diary entries empty-state convention: centered inline illustration, title and explanatory text, with a purple pill-shaped action when applicable. Do not place empty states in cards or bottom sheets. See `app/(tabs)/diary/entries.tsx`.

1. Always try to make optimistic updates and save data locally where possible to make UX feel snappy.

2. When integrating third-party expo packages and/or building new features, enxure compatibility of libraries involved on both iOS and Android. If a package works only for one platform, ensure to find an alternative package for the other platform.

### Calling Supabase Database
1. When making calls to the Supabase Database, use the `TABLES` object in `constants/supabase.ts` file. DO NOT write the table name as a plain string.

2. DO NOT use the `supabase` object directly. Use the `supabase` object from `lib/supabase.ts` file.

3. DO NOT call supabase tables inside of useEffect, ALWAYS use useQuery for fetching data from supabase, UNLESS you are using Supabase Realtime.

4. Before making any calls to supabase, perform input validation with zod to ensure data is valid.


### Creating Custom Hooks
1. Data already made available from another custom hook should NOT be passed as a parameter INSTEAD it should be called inside the new custom hook itself

2. ALL custom hooks created must have docstrings.

### Calling Backend APIs or Service Methods
1. All calls to backend APIs or service methods must use either `useQuery` for fetching data, or `useMutation` for updating/creating data. When updating data, favour optimistic updates over query invalidation.

2. When Calling backend APIs use the `apiFetch` helper (or `apiFetchStream` if streaming endpoint)

3. Before making any calls to backend APIs, perform input validation with zod to ensure data is valid. Keep all validations in the `lib/validations` directory, and group them by feature (eg. `lib/validations/auth.ts` for Auth, `lib/validation/entries.ts` for Entries)

### Code Style
1. Always evaulate negative conditions first eg.
```js
const friends = await getFriends();
if (friends) {
    doSomething(); // ❌ bad
}

if (!friends) return;
doSomething(); // ✅ good
```

2. Always removed unused imports

3. Format `app/(tabs)/calendar/index.tsx` and `app/(tabs)/calendar/progress.tsx` with Prettier using `frontend/.prettierrc` whenever they are changed. Keep JSX and style definitions readable; do not compress them onto single lines.
