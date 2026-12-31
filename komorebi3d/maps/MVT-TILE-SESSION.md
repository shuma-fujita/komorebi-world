# MVT tile residency session

Create with createMvtTileSession({snapshot,onChange}) and call updatePosition(latitude,longitude) on movement. The session updates only when XYZ center changes. Defaults: visible radius 1 (3x3), prefetch radius 2 (5x5), retention radius 2, at most two simultaneous fetch/decode requests. These are provisional configurable values, not measured performance optima.

Near tiles are queued first. Ready tiles within retention range are reused; obsolete requests are aborted, stale results discarded, and out-of-range decoded data removed from session ownership. Empty and unlisted tiles are distinct and never fetched. Errors are exposed and retryFailed() explicitly retries. dispose() cancels requests and clears ownership. The caller must release its own references and rendering resources; this session does not create or remove GPU objects. No persistent cache, Worker, directional prediction, frame-budget scheduler or physical-world integration is introduced here.

onChange receives a state snapshot; callbacks should not throw. Consumers must not mutate decoded tile objects. The existing map loader and consumer products remain unchanged until migration. Synthetic tests are independent of the existing World camera test suite.
