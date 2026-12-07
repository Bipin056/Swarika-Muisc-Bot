/**
 * Swarika Music Bot — Request Coalescing & Deduplication Engine
 * 
 * Prevents duplicate upstream searches/resolutions when multiple users
 * or concurrent operations request the same query or mirror simultaneously.
 */

class RequestDeduper {
    constructor() {
        this.inFlight = new Map();
        this.metrics = {
            totalRequests: 0,
            coalescedRequests: 0
        };
    }

    /**
     * Executes or coalesces an asynchronous task under a unique key.
     * If an identical task is already executing, returns the pending Promise.
     * 
     * @param {string} key Unique deduplication key (e.g. "spotify:search:timeless")
     * @param {() => Promise<any>} asyncFn Async factory function to execute
     * @returns {Promise<any>}
     */
    async getOrCreate(key, asyncFn) {
        if (!key || typeof asyncFn !== 'function') {
            return typeof asyncFn === 'function' ? asyncFn() : null;
        }

        this.metrics.totalRequests++;

        if (this.inFlight.has(key)) {
            this.metrics.coalescedRequests++;
            return await this.inFlight.get(key);
        }

        const promise = Promise.resolve().then(asyncFn).finally(() => {
            if (this.inFlight.get(key) === promise) this.inFlight.delete(key);
        });
        this.inFlight.set(key, promise);
        return await promise;
    }

    /**
     * Checks if a key currently has an in-flight operation.
     * @param {string} key
     * @returns {boolean}
     */
    isInFlight(key) {
        return this.inFlight.has(key);
    }

    /**
     * Clears all in-flight references.
     */
    clear() {
        this.inFlight.clear();
    }

    /**
     * Returns deduplication telemetry metrics.
     */
    getMetrics() {
        return {
            ...this.metrics,
            currentlyInFlight: this.inFlight.size,
            coalesceRate: this.metrics.totalRequests > 0
                ? ((this.metrics.coalescedRequests / this.metrics.totalRequests) * 100).toFixed(1) + '%'
                : '0.0%'
        };
    }
}

// Export singleton instance
module.exports = new RequestDeduper();
