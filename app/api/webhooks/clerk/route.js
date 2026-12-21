// Historical deletion notifications must never erase migrated accounts.
export function POST() {
    return new Response(null, {status: 410});
}
