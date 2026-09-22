# Multi-stage Dockerfile for user-service (services/user/Dockerfile)
# Built from repo root context: source: . with flags: '--dockerfile=services/user/Dockerfile'
FROM golang:1.24-alpine AS builder
ENV GOTOOLCHAIN=auto

WORKDIR /app
COPY go.mod ./
COPY gen/ ./gen/
COPY services/user/ ./services/user/

WORKDIR /app/services/user
RUN CGO_ENABLED=0 GOOS=linux go build -o /app/user-service .

FROM alpine:3.20
RUN apk --no-cache add ca-certificates tzdata

WORKDIR /app
COPY --from=builder /app/user-service /app/user-service
EXPOSE 8080
CMD ["/app/user-service"]
