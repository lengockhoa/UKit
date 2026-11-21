---
name: backend-api
description: Backend API standards for endpoints, contracts, auth, and service logic. Use when adding or changing an HTTP/RPC endpoint, request/response contract, auth check, or service-layer logic.
enabledByDefault: false
---

# Backend API Skill Pack

Enabled: false

Use for API endpoints, request/response contracts, service logic, auth, and error handling.

## REST Standards
- Nouns for resources, verbs via HTTP methods. Plural names. Max 1 nesting level.
- Correct status codes: 200 GET/PUT, 201 POST, 204 DELETE, 400 bad input, 401 no auth, 403 forbidden, 404 not found, 422 invalid.
- Consistent error format: code + message + field details. Never expose internals.

## Key Rules
- Validate all inputs at API boundary. Reject unknown fields. Use schemas.
- Auth at middleware level. Verify authorization on every state change. Never log secrets.
- Paginate all list endpoints. Cache stable data. Connection pooling. Request timeouts.
- Typed errors with codes, not raw strings. Log server-side, safe messages to client.

## Anti-Patterns
- Business logic in route handlers. `200` with error payload. Unbounded queries.
- Catching errors without logging. Hardcoded config. Synchronous external calls.
