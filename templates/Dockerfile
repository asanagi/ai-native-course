# Class 4 · Lesson 4.4 — multi-stage Dockerfile for the Go user-service (services/user/Dockerfile).
# Cloud Build runs this in the cloud via deploy-cloudrun `source: .` with `--dockerfile=services/user/Dockerfile`,
# giving the build access to shared `gen/` and root `go.mod` without local Docker Desktop. GOTOOLCHAIN=auto
# lets Go fetch the exact toolchain pinned in go.mod, so a version bump never breaks the cloud build.
FROM golang:1.24-alpine AS builder
ENV GOTOOLCHAIN=auto

WORKDIR /app
COPY go.mod ./
COPY gen/ ./gen/
COPY services/user/ ./services/user/

WORKDIR /app/services/user
RUN CGO_ENABLED=0 GOOS=linux go build -o /app/user-service .

FROM alpine:3.20
WORKDIR /app
COPY --from=builder /app/user-service /app/user-service
EXPOSE 8080
CMD ["/app/user-service"]
