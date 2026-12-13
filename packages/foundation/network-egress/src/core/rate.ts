/** Bound connection/DNS churn without imposing a lifetime task budget. */
export function connectionAdmission(
    rate: Readonly<{ perSecond: number; burst: number }> | undefined,
    now = () => performance.now(),
) {
    if (!rate) {
        return () => true;
    }
    const { perSecond, burst } = rate;
    if (
        !Number.isSafeInteger(perSecond) ||
        perSecond < 1 ||
        perSecond > 1024 ||
        !Number.isSafeInteger(burst) ||
        burst < 1 ||
        burst > 4096
    ) {
        throw new Error("Invalid execution connection rate");
    }
    let tokens = burst;
    let previous = now();
    return () => {
        const current = now();
        tokens = Math.min(burst, tokens + (Math.max(0, current - previous) * perSecond) / 1000);
        previous = current;
        if (tokens < 1) {
            return false;
        }
        tokens--;
        return true;
    };
}
