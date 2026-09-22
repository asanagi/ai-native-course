# Lesson 5.2 — AI-Assisted Test Expansion & Boundary Stressing

Sample code demonstrating how to use agentic loops to stress handler boundaries, uncover parser edge cases, and systematically expand test suites without bloating maintenance overhead.

## Run the test suite locally

```bash
cd course-samples/c5-l2-ai-tests/services/user
go test -v ./...
# Result: PASS across all boundary cases

# Check statement coverage
go test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
```

## What's included

- **Adversarial Edge Test Cases:** Curated table cases in `services/user/main_test.go` checking malformed auth headers (missing Bearer prefix), whitespace-only bearer tokens, and non-existent user records.
- **Parser Hardening:** Demonstrates how adversarial test generation exposed case sensitivity and missing whitespace trimming in the authorization header parser.
- **Curation Over Vanity Coverage:** Lifts core handler `ServeHTTP` statement coverage from ~73% to 87.0% by covering genuine branch conditions while rejecting low-value mock boilerplate.
