# Backend API Skill Pack

Enabled: {{stack.backendApi}}

Use for endpoint implementation, request/response contracts, service-layer logic, authentication, error handling, and API design.

## When to Activate

- Creating or modifying API endpoints
- Designing request/response contracts
- Implementing service-layer business logic
- Adding authentication, authorization, or middleware
- Debugging API errors, status codes, or response issues
- Reviewing API code for security and correctness

## API Design Standards

### REST Conventions
- Use nouns for resources, verbs via HTTP methods (`GET /users`, not `GET /getUsers`)
- Plural resource names (`/orders`, `/users`)
- Nest sub-resources max one level (`/users/:id/orders`, not `/users/:id/orders/:oid/items`)
- Use query params for filtering, sorting, pagination (`?status=active&sort=-created_at`)
- Return appropriate HTTP status codes — not `200` for everything

### Status Code Usage
| Code | Use For |
|------|---------|
| `200` | Successful GET, PUT, PATCH |
| `201` | Successful POST (resource created) |
| `204` | Successful DELETE (no content) |
| `400` | Malformed request, validation failure |
| `401` | Missing or invalid authentication |
| `403` | Authenticated but not authorized |
| `404` | Resource not found |
| `409` | Conflict (duplicate, version mismatch) |
| `422` | Semantically invalid request |
| `500` | Unhandled server error |

### Response Format
- Consistent envelope structure across all endpoints
- Include request ID in responses for traceability
- Error responses must include: error code, human-readable message, and field-level details for validation errors
- Never expose internal error details (stack traces, SQL errors) in production responses

## Input Validation

### Rules
- Validate all inputs at the API boundary — never trust client data
- Reject unknown fields (don't silently ignore extra properties)
- Validate types, ranges, lengths, and formats before processing
- Sanitize string inputs to prevent injection (SQL, XSS, command injection)
- Use allowlists over denylists for accepted values

### Patterns
- Validate request body against a schema (JSON Schema, Zod, Joi, etc.)
- Validate path parameters (format, existence)
- Validate query parameters (type coercion, bounds)
- Return all validation errors at once, not one at a time

## Authentication & Authorization

- Authenticate at the middleware/guard level, not inside handlers
- Verify authorization for every state-changing operation
- Use scoped tokens/permissions — not binary admin/user roles
- Never log tokens, passwords, or secrets
- Token validation must check expiry, issuer, and audience
- Rate-limit authentication endpoints

## Error Handling

### Service Layer
- Use typed/structured errors with error codes, not raw strings
- Catch and wrap external service failures with context
- Never swallow errors — log and propagate or handle explicitly
- Use transaction rollback on partial failures

### API Layer
- Map internal errors to appropriate HTTP status codes
- Log full error details server-side, return safe messages to client
- Include correlation/request ID in error responses
- Handle and respond to timeout scenarios

## Middleware & Middleware Order

Typical middleware stack (order matters):
1. Request ID / correlation ID
2. Logging (request start)
3. Rate limiting
4. Authentication
5. Authorization
6. Input validation / body parsing
7. Route handler
8. Error handler (catch-all)
9. Logging (request end)

## Performance Patterns

- Paginate all list endpoints — never return unbounded collections
- Use keyset/cursor pagination over offset for large datasets
- Cache stable, frequently-read data (config, reference data)
- Set appropriate `Cache-Control` headers for GET responses
- Use database connection pooling
- Implement request timeouts and circuit breakers for external calls

## Security Checklist

- [ ] All inputs validated and sanitized at API boundary
- [ ] Authentication required on all non-public endpoints
- [ ] Authorization checked for resource ownership/access
- [ ] No secrets in logs, responses, or error messages
- [ ] Rate limiting on authentication and write endpoints
- [ ] CORS configured to allow only expected origins
- [ ] SQL queries use parameterized statements
- [ ] File uploads validated for type, size, and content
- [ ] Sensitive headers stripped from proxied requests

## Anti-Patterns to Reject

- Business logic in route handlers (belongs in service layer)
- Catching errors without logging or re-throwing
- Returning `200` with error payload instead of proper status code
- Mixing authentication logic into business logic
- Hardcoded configuration values (use environment variables)
- Unbounded queries without pagination
- Synchronous blocking calls to external services in request path

## Review Checklist

Before approving API changes, verify:
- [ ] Endpoint uses correct HTTP method and status codes
- [ ] Request validation covers all inputs
- [ ] Error responses follow consistent format
- [ ] Authentication and authorization enforced
- [ ] No sensitive data in logs or responses
- [ ] Pagination implemented for list endpoints
- [ ] Tests cover success, validation failure, auth failure, and not-found cases
