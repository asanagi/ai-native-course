# Lesson 5.1 — Go Testing Fundamentals & Offline Fakes

Sample code demonstrating how to build fast, offline unit test suites for Go Connect-RPC microservices without remote network dependencies.

## Run the unit suite locally

```bash
cd course-samples/c5-l1-unit-tests/services/user
go test -v ./...
# Result: PASS (under 50ms)

# Check statement coverage
go test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
```

## What's included

- **Table-Driven Unit Tests:** Idiomatic Go table test cases in `services/user/main_test.go` covering profile retrieval, valid authorization headers, and status code assertions.
- **In-Memory `httptest.NewServer`:** Utilizing Go's built-in standard library `net/http/httptest` to boot a transient local HTTP server in under 5ms.
- **Offline Auth Interceptor Fake:** `fakeAuthInterceptor` reading mock Authorization headers locally and injecting claims into `context.Context` without hitting Google Auth servers.
- **In-Memory Profile Store:** `FakeProfileStore` implementing the `ProfileStore` interface in-memory, replacing Firestore database roundtrips.
