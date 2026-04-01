# TypeScript Best Practices

Guidelines for writing TypeScript code.

## Types

- Prefer explicit return types on exported functions
- Use `interface` for object shapes
- Use `type` for unions and complex types

## Error Handling

```typescript
// Prefer Result types over throwing
type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };

// Or use try-catch with typed errors
try {
  const result = riskyOperation();
} catch (e) {
  if (e instanceof SpecificError) {
    // handle
  }
  throw e;
}
```

## Async

- Use `async/await` over raw promises
- Always handle errors in async functions
