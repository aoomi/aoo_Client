/** Rubber-band curve: distance grows monotonically while its slope continuously decreases. */
export function resistedOverscroll(rawDistance: number, viewportExtent: number,
    minimumLimit: number, limitRatio: number, followRatio = 1): number {
    if (!Number.isFinite(rawDistance) || !Number.isFinite(viewportExtent) || viewportExtent <= 0) return 0;
    const safeMinimum = Number.isFinite(minimumLimit) ? Math.max(0, minimumLimit) : 0;
    const safeRatio = Number.isFinite(limitRatio) ? Math.max(0, limitRatio) : 0;
    const safeFollow = Number.isFinite(followRatio) ? Math.max(0, followRatio) : 0;
    const limit = Math.max(safeMinimum, viewportExtent * safeRatio);
    if (limit <= 0) return 0;
    const magnitude = Math.abs(rawDistance) * safeFollow;
    return Math.sign(rawDistance) * limit * (1 - Math.exp(-magnitude / limit));
}
